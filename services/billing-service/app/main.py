import random
import time
from contextlib import asynccontextmanager

import httpx
from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse
from sqlalchemy import select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from . import models, schemas
from .config import settings
from .database import Base, engine, get_db

SERVICE = "billing-service"
STARTED_AT = time.time()
http = httpx.Client(timeout=3.0)


@asynccontextmanager
async def lifespan(app: FastAPI):
    Base.metadata.create_all(bind=engine)
    yield


app = FastAPI(title="MediSync Billing Service", version=settings.app_version, lifespan=lifespan)


@app.middleware("http")
async def inject_failures(request: Request, call_next):
    exempt = ("/health", "/ready", "/version")
    if settings.fail_rate > 0 and request.url.path not in exempt:
        if random.random() < settings.fail_rate:
            return JSONResponse({"detail": "injected failure"}, status_code=500)
    return await call_next(request)


@app.get("/health")
def health():
    return {"status": "ok", "service": SERVICE}


@app.get("/ready")
def ready(db: Session = Depends(get_db)):
    if time.time() - STARTED_AT < settings.startup_delay:
        raise HTTPException(status_code=503, detail="warming up")
    try:
        db.execute(text("SELECT 1"))
    except Exception:
        raise HTTPException(status_code=503, detail="database unavailable")
    return {"status": "ready", "service": SERVICE}


@app.get("/version")
def version():
    return {"service": SERVICE, "version": settings.app_version}


def call(method: str, url: str) -> httpx.Response:
    """Call another service; turn network errors into a clean 503."""
    try:
        return http.request(method, url)
    except httpx.HTTPError:
        raise HTTPException(status_code=503, detail=f"Cannot reach {url.split('/')[2]}")


def safe_call(method: str, url: str):
    """Best-effort call used for cleanup: returns None instead of raising."""
    try:
        return http.request(method, url)
    except httpx.HTTPError:
        return None


@app.post("/invoices", response_model=schemas.InvoiceOut, status_code=201)
def create_invoice(body: schemas.InvoiceCreate, db: Session = Depends(get_db)):
    r = call("GET", f"{settings.appointment_service_url}/appointments/{body.appointment_id}")
    if r.status_code == 404:
        raise HTTPException(status_code=404, detail="Appointment not found")
    if r.status_code != 200:
        raise HTTPException(status_code=502, detail="appointment-service returned an error")
    appointment = r.json()
    if appointment["status"] != "PENDING_PAYMENT":
        raise HTTPException(status_code=409, detail="Appointment is not awaiting payment")
    if db.scalar(select(models.Invoice).where(models.Invoice.appointment_id == body.appointment_id)):
        raise HTTPException(status_code=409, detail="An invoice already exists for this appointment")

    r = call("GET", f"{settings.doctor_service_url}/doctors/{appointment['doctor_id']}")
    if r.status_code != 200:
        raise HTTPException(status_code=502, detail="doctor-service returned an error")

    invoice = models.Invoice(
        appointment_id=body.appointment_id,
        patient_id=appointment["patient_id"],
        doctor_id=appointment["doctor_id"],
        amount_inr=r.json()["consultation_fee_inr"],
        status="PENDING",
    )
    db.add(invoice)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="An invoice already exists for this appointment")
    db.refresh(invoice)
    return invoice


@app.get("/invoices", response_model=list[schemas.InvoiceOut])
def list_invoices(db: Session = Depends(get_db)):
    return db.scalars(select(models.Invoice).order_by(models.Invoice.id)).all()


@app.get("/invoices/{invoice_id}", response_model=schemas.InvoiceOut)
def get_invoice(invoice_id: int, db: Session = Depends(get_db)):
    invoice = db.get(models.Invoice, invoice_id)
    if not invoice:
        raise HTTPException(status_code=404, detail="Invoice not found")
    return invoice


@app.post("/invoices/{invoice_id}/pay", response_model=schemas.InvoiceOut)
def pay(invoice_id: int, body: schemas.PayRequest, db: Session = Depends(get_db)):
    invoice = db.get(models.Invoice, invoice_id)
    if not invoice:
        raise HTTPException(status_code=404, detail="Invoice not found")
    if invoice.status != "PENDING":
        raise HTTPException(status_code=409, detail=f"Invoice is already {invoice.status}")
    base = f"{settings.appointment_service_url}/appointments/{invoice.appointment_id}"

    if body.simulate_failure:
        invoice.status = "FAILED"
        db.commit()
        r = safe_call("POST", f"{base}/cancel")  # compensation chain: appointment -> doctor slot
        if r is not None and r.status_code in (200, 409):
            note = "appointment cancelled and slot released"
        else:
            note = "appointment cancel is still pending (appointment-service unavailable)"
        raise HTTPException(status_code=402, detail=f"Payment failed: {note}")

    # Confirm the appointment first; if that fails the invoice stays PENDING and the user can retry.
    r = call("POST", f"{base}/confirm")
    if r.status_code not in (200, 409):  # 409 = already confirmed, so a retry is safe
        raise HTTPException(status_code=502, detail="appointment-service returned an error")
    invoice.status = "PAID"
    invoice.payment_method = body.method
    db.commit()
    db.refresh(invoice)
    return invoice