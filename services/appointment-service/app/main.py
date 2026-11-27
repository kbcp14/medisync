import random
import time
from contextlib import asynccontextmanager

import httpx
from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from . import models, schemas
from .config import settings
from .database import Base, engine, get_db

SERVICE = "appointment-service"
STARTED_AT = time.time()
http = httpx.Client(timeout=3.0)  # never wait forever for another service


@asynccontextmanager
async def lifespan(app: FastAPI):
    Base.metadata.create_all(bind=engine)
    yield


app = FastAPI(title="MediSync Appointment Service", version=settings.app_version, lifespan=lifespan)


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
    # Readiness checks OUR OWN database only, not other services (see test A10).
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
    try:
        return http.request(method, url)
    except httpx.HTTPError:
        raise HTTPException(status_code=503, detail=f"Cannot reach {url.split('/')[2]}")


def release_slot(slot_id: int):
    return call("POST", f"{settings.doctor_service_url}/slots/{slot_id}/release")


def log_event(db: Session, appointment_id: int, event_type: str):
    db.add(models.AppointmentEvent(appointment_id=appointment_id, event_type=event_type))


@app.post("/appointments", response_model=schemas.AppointmentOut, status_code=201)
def book(body: schemas.AppointmentCreate, db: Session = Depends(get_db)):
    # Step 1: the patient must exist
    r = call("GET", f"{settings.patient_service_url}/patients/{body.patient_id}")
    if r.status_code == 404:
        raise HTTPException(status_code=404, detail="Patient not found")
    if r.status_code != 200:
        raise HTTPException(status_code=502, detail="patient-service returned an error")

    # Step 2: reserve the slot (atomic inside doctor-service)
    r = call("POST", f"{settings.doctor_service_url}/slots/{body.slot_id}/reserve")
    if r.status_code in (404, 409):
        raise HTTPException(status_code=r.status_code, detail=r.json().get("detail", "Slot unavailable"))
    if r.status_code != 200:
        raise HTTPException(status_code=502, detail="doctor-service returned an error")
    if r.json()["doctor_id"] != body.doctor_id:
        release_slot(body.slot_id)  # compensation: undo step 2
        raise HTTPException(status_code=400, detail="Slot does not belong to this doctor")

    # Step 3: save the appointment and its first event together
    try:
        appointment = models.Appointment(**body.model_dump(), status="PENDING_PAYMENT")
        db.add(appointment)
        db.flush()
        log_event(db, appointment.id, "APPOINTMENT_REQUESTED")
        db.commit()
    except Exception:
        db.rollback()
        release_slot(body.slot_id)  # compensation: undo step 2
        raise HTTPException(status_code=500, detail="Could not save the appointment; slot released")
    db.refresh(appointment)
    return appointment


@app.get("/appointments", response_model=list[schemas.AppointmentOut])
def list_appointments(db: Session = Depends(get_db)):
    return db.scalars(select(models.Appointment).order_by(models.Appointment.id)).all()


@app.get("/appointments/{appointment_id}", response_model=schemas.AppointmentOut)
def get_appointment(appointment_id: int, db: Session = Depends(get_db)):
    appointment = db.get(models.Appointment, appointment_id)
    if not appointment:
        raise HTTPException(status_code=404, detail="Appointment not found")
    return appointment


@app.get("/appointments/{appointment_id}/events", response_model=list[schemas.EventOut])
def appointment_events(appointment_id: int, db: Session = Depends(get_db)):
    if not db.get(models.Appointment, appointment_id):
        raise HTTPException(status_code=404, detail="Appointment not found")
    query = select(models.AppointmentEvent).where(models.AppointmentEvent.appointment_id == appointment_id)
    return db.scalars(query.order_by(models.AppointmentEvent.id)).all()


def change_status(db: Session, appointment_id: int, allowed_from: tuple, new_status: str, event: str):
    appointment = db.get(models.Appointment, appointment_id)
    if not appointment:
        raise HTTPException(status_code=404, detail="Appointment not found")
    if appointment.status not in allowed_from:
        raise HTTPException(status_code=409, detail=f"Cannot go from {appointment.status} to {new_status}")
    appointment.status = new_status
    log_event(db, appointment.id, event)
    db.commit()
    db.refresh(appointment)
    return appointment


@app.post("/appointments/{appointment_id}/confirm", response_model=schemas.AppointmentOut)
def confirm(appointment_id: int, db: Session = Depends(get_db)):
    return change_status(db, appointment_id, ("PENDING_PAYMENT",), "CONFIRMED", "APPOINTMENT_CONFIRMED")


@app.post("/appointments/{appointment_id}/cancel", response_model=schemas.AppointmentOut)
def cancel(appointment_id: int, db: Session = Depends(get_db)):
    appointment = change_status(
        db, appointment_id, ("PENDING_PAYMENT", "CONFIRMED"), "CANCELLED", "APPOINTMENT_CANCELLED"
    )
    release_slot(appointment.slot_id)  # free the doctor's slot again
    return appointment