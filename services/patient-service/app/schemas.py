from datetime import date, datetime

from pydantic import BaseModel


class PatientCreate(BaseModel):
    full_name: str
    email: str
    phone: str | None = None
    date_of_birth: date | None = None


class PatientOut(PatientCreate):
    id: int
    created_at: datetime

    model_config = {"from_attributes": True}