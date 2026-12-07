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

    # bytes/MiB: multiplier to convert megabytes into bytes
    bytes_per_mib: int = 1048576

    # bytes: chunk size when streaming uploaded media to disk (64 KiB)
    upload_chunk_bytes: int = 65536

    # MIME types: accepted container/audio formats for uploaded recordings
    allowed_recording_mimes: tuple[str, ...] = ("video/webm", "video/mp4", "audio/webm")

    # count: maximum lines stored in a single session
    max_lines_per_session: int = 100

    # characters: maximum length of a session name
    session_name_max_length: int = 120

    # normalized [0, 1]: minimum coordinate value for resolution-independent lines
    norm_coord_min: float = 0.0

    # normalized [0, 1]: maximum coordinate value for resolution-independent lines
    norm_coord_max: float = 1.0

    # boolean flag (OPTIONAL): enable server-side audio transcription (ENV: ENABLE_TRANSCRIPTION)
    enable_transcription: bool = False

    # Hz: target audio sample rate extracted by ffmpeg for transcription
    transcription_sample_rate_hz: int = 16000

    # count: mono audio channel count extracted by ffmpeg for transcription
    transcription_channels: int = 1

    # model identifier: faster-whisper model size
    transcription_model_size: str = "base"

    # compute device: faster-whisper target device
    transcription_device: str = "cpu"

    # quantization type: faster-whisper inference precision
    transcription_compute_type: str = "int8"

    @property
    def max_upload_bytes(self) -> int:
        """Maximum allowed upload size in bytes."""
        return self.max_upload_mb * self.bytes_per_mib


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return cached application settings loaded from environment."""
    return Settings()
