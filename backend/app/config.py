"""Application configuration backed by environment variables."""

from functools import lru_cache
from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Runtime settings for the Gesture Lines FastAPI service."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "Gesture Lines API"
    app_version: str = "0.1.0"

    # list[str]: allowed browser origins for CORS (Vite dev server defaults)
    cors_origins: list[str] = Field(
        default_factory=lambda: ["http://localhost:5173", "http://127.0.0.1:5173"]
    )

    # SQLAlchemy/SQLModel connection string
    database_url: str = "sqlite:///./data/gesture_lines.db"

    # filesystem path: directory where uploaded recordings are stored
    storage_dir: Path = Path("./data/recordings")

    # megabytes: maximum allowed upload file size
    max_upload_mb: int = 50

    # boolean flag (OPTIONAL): enable server-side audio transcription (ENV: ENABLE_TRANSCRIPTION)
    enable_transcription: bool = False


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return cached application settings loaded from environment."""
    return Settings()
