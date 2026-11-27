import random
import time
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse
from sqlalchemy import func, select, text, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from . import models, schemas
from .config import settings
from .database import Base, engine, get_db

SERVICE = "doctor-service"
STARTED_AT = time.time()


@asynccontextmanager
async def lifespan(app: FastAPI):
    Base.metadata.create_all(bind=engine)
    yield


app = FastAPI(title="MediSync Doctor Service", version=settings.app_version, lifespan=lifespan)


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


@app.post("/doctors", response_model=schemas.DoctorOut, status_code=201)
def create_doctor(body: schemas.DoctorCreate, db: Session = Depends(get_db)):
    doctor = models.Doctor(**body.model_dump())
    db.add(doctor)
    db.commit()
    db.refresh(doctor)
    return doctor


@app.get("/doctors", response_model=list[schemas.DoctorOut])
def list_doctors(specialty: str | None = None, db: Session = Depends(get_db)):
    query = select(models.Doctor).order_by(models.Doctor.id)
    if specialty:
        query = query.where(func.lower(models.Doctor.specialty) == specialty.lower())
    return db.scalars(query).all()


@app.get("/doctors/{doctor_id}", response_model=schemas.DoctorOut)
def get_doctor(doctor_id: int, db: Session = Depends(get_db)):
    doctor = db.get(models.Doctor, doctor_id)
    if not doctor:
        raise HTTPException(status_code=404, detail="Doctor not found")
    return doctor


@app.post("/doctors/{doctor_id}/slots", response_model=schemas.SlotOut, status_code=201)
def create_slot(doctor_id: int, body: schemas.SlotCreate, db: Session = Depends(get_db)):
    if not db.get(models.Doctor, doctor_id):
        raise HTTPException(status_code=404, detail="Doctor not found")
    slot = models.Slot(doctor_id=doctor_id, start_time=body.start_time)
    db.add(slot)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="This slot already exists for the doctor")
    db.refresh(slot)
    return slot


@app.get("/doctors/{doctor_id}/slots", response_model=list[schemas.SlotOut])
def list_slots(doctor_id: int, available_only: bool = False, db: Session = Depends(get_db)):
    query = select(models.Slot).where(models.Slot.doctor_id == doctor_id).order_by(models.Slot.start_time)
    if available_only:
        query = query.where(models.Slot.is_booked.is_(False))
    return db.scalars(query).all()


@app.post("/slots/{slot_id}/reserve", response_model=schemas.SlotOut)
def reserve_slot(slot_id: int, db: Session = Depends(get_db)):
    """Atomic: only one caller can flip is_booked from false to true."""
    result = db.execute(
        update(models.Slot)
        .where(models.Slot.id == slot_id, models.Slot.is_booked.is_(False))
        .values(is_booked=True)
    )
    db.commit()
    if result.rowcount == 0:
        if not db.get(models.Slot, slot_id):
            raise HTTPException(status_code=404, detail="Slot not found")
        raise HTTPException(status_code=409, detail="Slot already booked")
    return db.get(models.Slot, slot_id)


@app.post("/slots/{slot_id}/release", response_model=schemas.SlotOut)
def release_slot(slot_id: int, db: Session = Depends(get_db)):
    """Compensating action for the booking saga: frees a reserved slot."""
    slot = db.get(models.Slot, slot_id)
    if not slot:
        raise HTTPException(status_code=404, detail="Slot not found")
    slot.is_booked = False
    db.commit()
    db.refresh(slot)
    return slot