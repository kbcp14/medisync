from datetime import datetime

from pydantic import BaseModel, Field


class DoctorCreate(BaseModel):
    full_name: str
    specialty: str
    consultation_fee_inr: int = Field(ge=0)


class DoctorOut(DoctorCreate):
    id: int
    model_config = {"from_attributes": True}


class SlotCreate(BaseModel):
    start_time: datetime


class SlotOut(BaseModel):
    id: int
    doctor_id: int
    start_time: datetime
    is_booked: bool
    model_config = {"from_attributes": True}