import os


class Settings:
    database_url = os.getenv(
        "DATABASE_URL",
        "postgresql+psycopg://postgres:medisync@localhost:5433/appointment_db",
    )
    patient_service_url = os.getenv("PATIENT_SERVICE_URL", "http://localhost:8001")
    doctor_service_url = os.getenv("DOCTOR_SERVICE_URL", "http://localhost:8002")
    app_version = os.getenv("APP_VERSION", "1.0.0")
    startup_delay = int(os.getenv("STARTUP_DELAY", "0"))
    fail_rate = float(os.getenv("FAIL_RATE", "0"))


settings = Settings()