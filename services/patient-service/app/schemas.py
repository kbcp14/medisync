from datetime import date, datetime

from pydantic import BaseModel, Field


class PatientCreate(BaseModel):
    full_name: str = Field(min_length=1)
    email: str = Field(min_length=3)
    phone: str = Field(min_length=7)
    date_of_birth: date


class PatientOut(BaseModel):
    id: int
    full_name: str
    email: str
    phone: str | None = None
    date_of_birth: date | None = None
    created_at: datetime

    model_config = {"from_attributes": True}
