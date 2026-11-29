from datetime import datetime

from pydantic import BaseModel


class InvoiceCreate(BaseModel):
    appointment_id: int


class PayRequest(BaseModel):
    method: str = "UPI"
    simulate_failure: bool = False  # demo switch: pretend the payment gateway declined the card


class InvoiceOut(BaseModel):
    id: int
    appointment_id: int
    patient_id: int
    doctor_id: int
    amount_inr: int
    status: str
    payment_method: str | None
    created_at: datetime
    model_config = {"from_attributes": True}