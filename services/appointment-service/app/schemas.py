from datetime import datetime

from pydantic import BaseModel


class AppointmentCreate(BaseModel):
    patient_id: int
    doctor_id: int
    slot_id: int


class AppointmentOut(AppointmentCreate):
    id: int
    status: str
    created_at: datetime
    model_config = {"from_attributes": True}


class EventOut(BaseModel):
    id: int
    appointment_id: int
    event_type: str
    created_at: datetime
    model_config = {"from_attributes": True}