import os


class Settings:
    database_url = os.getenv(
        "DATABASE_URL",
        "postgresql+psycopg://postgres:medisync@localhost:5433/patient_db",
    )
    app_version = os.getenv("APP_VERSION", "1.0.0")
    startup_delay = int(os.getenv("STARTUP_DELAY", "0"))  # seconds before /ready says yes
    fail_rate = float(os.getenv("FAIL_RATE", "0"))        # 0.0 to 1.0, share of requests that fail


settings = Settings()