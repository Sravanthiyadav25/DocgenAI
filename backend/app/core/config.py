from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

_BACKEND_DIR = Path(__file__).resolve().parents[2]
_PROJECT_ROOT = _BACKEND_DIR.parent
_ENV_CANDIDATES = [
    Path.cwd() / ".env",
    _PROJECT_ROOT / ".env",
    _BACKEND_DIR / ".env",
]
_ENV_FILE = next((p for p in _ENV_CANDIDATES if p.is_file()), None)


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=_ENV_FILE if _ENV_FILE else ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    DATABASE_URL: str
    JWT_SECRET: str
    JWT_ALGORITHM: str = "HS256"
    JWT_ACCESS_TOKEN_EXPIRE_MINUTES: int = 15
    JWT_REFRESH_TOKEN_EXPIRE_DAYS: int = 7

    GROQ_API_KEY: str = ""
    GROQ_MODEL: str = "llama-3.3-70b-versatile"

    FRONTEND_URL: str = "http://localhost:5173"
    STORAGE_PATH: str = "./storage"

    ADMIN_EMAIL: str = "admin@documind.ai"
    ADMIN_PASSWORD: str = "admin123"
    ADMIN_NAME: str = "DocuMind Admin"


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
