import os


class Settings:
    database_url = os.getenv(
        "DATABASE_URL",
        "postgresql+psycopg://postgres:medisync@localhost:5433/doctor_db",
    )
    app_version = os.getenv("APP_VERSION", "1.0.0")
    startup_delay = int(os.getenv("STARTUP_DELAY", "0"))
    fail_rate = float(os.getenv("FAIL_RATE", "0"))


settings = Settings()