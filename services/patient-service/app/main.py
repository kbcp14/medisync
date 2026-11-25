import random
import time
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from . import models, schemas
from .config import settings
from .database import Base, engine, get_db

SERVICE = "patient-service"
STARTED_AT = time.time()


@asynccontextmanager
async def lifespan(app: FastAPI):
    Base.metadata.create_all(bind=engine)  # creates the table if it does not exist
    yield


app = FastAPI(title="MediSync Patient Service", version=settings.app_version, lifespan=lifespan)


@app.middleware("http")
async def inject_failures(request: Request, call_next):
    """Demo switch: FAIL_RATE=0.3 makes about 30% of business requests return HTTP 500."""
    exempt = ("/health", "/ready", "/version")
    if settings.fail_rate > 0 and request.url.path not in exempt:
        if random.random() < settings.fail_rate:
            return JSONResponse({"detail": "injected failure"}, status_code=500)
    return await call_next(request)


@app.get("/health")
def health():
    """Liveness: the process is alive."""
    return {"status": "ok", "service": SERVICE}


@app.get("/ready")
def ready(db: Session = Depends(get_db)):
    """Readiness: warmed up AND database reachable."""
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


@app.post("/patients", response_model=schemas.PatientOut, status_code=201)
def create_patient(body: schemas.PatientCreate, db: Session = Depends(get_db)):
    existing = db.scalar(select(models.Patient).where(models.Patient.email == body.email))
    if existing:
        raise HTTPException(status_code=409, detail="A patient with this email already exists")
    patient = models.Patient(**body.model_dump())
    db.add(patient)
    db.commit()
    db.refresh(patient)
    return patient


@app.get("/patients", response_model=list[schemas.PatientOut])
def list_patients(db: Session = Depends(get_db)):
    return db.scalars(select(models.Patient).order_by(models.Patient.id)).all()


@app.get("/patients/{patient_id}", response_model=schemas.PatientOut)
def get_patient(patient_id: int, db: Session = Depends(get_db)):
    patient = db.get(models.Patient, patient_id)
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")
    return patient