"""Pydantic v2 request, response, and error schemas."""

import math
from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

TranscriptStatus = Literal["none", "pending", "done", "failed"]


class ErrorResponse(BaseModel):
    """Consistent error payload returned by all API error responses."""

    detail: str
    code: str


class ApiError(Exception):
    """Domain/HTTP error rendered as a consistent `{detail, code}` JSON response."""

    def __init__(self, status_code: int, code: str, detail: str) -> None:
        super().__init__(detail)
        self.status_code = status_code
        self.code = code
        self.detail = detail


class HealthResponse(BaseModel):
    """Health check payload returned by GET /api/health."""

    status: Literal["ok"]
    version: str


class CapabilitiesResponse(BaseModel):
    """Server capability flags exposed to the frontend UI."""

    transcription: bool
    maxUploadMb: int


class LineInput(BaseModel):
    """Single normalized line input used when replacing a session's line set."""

    ax: float = Field(ge=0.0, le=1.0)
    ay: float = Field(ge=0.0, le=1.0)
    bx: float = Field(ge=0.0, le=1.0)
    by: float = Field(ge=0.0, le=1.0)
    hue_index: int = Field(ge=0)

    @field_validator("ax", "ay", "bx", "by")
    @classmethod
    def check_finite(cls, value: float) -> float:
        """Reject NaN or infinite coordinate values."""
        if not math.isfinite(value):
            raise ValueError("Line coordinate must be a finite number.")
        return value


class LineRead(BaseModel):
    """Serialized normalized line returned by the API."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    session_id: UUID
    ax: float
    ay: float
    bx: float
    by: float
    hue_index: int
    created_at: datetime


class SessionCreate(BaseModel):
    """Payload to create a new drawing session."""

    name: str = Field(min_length=1, max_length=120)

    @field_validator("name")
    @classmethod
    def strip_non_empty(cls, value: str) -> str:
        """Trim surrounding whitespace and reject blank session names."""
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Session name must not be empty.")
        return cleaned


class SessionUpdate(BaseModel):
    """Payload to update an existing drawing session."""

    name: str | None = Field(default=None, min_length=1, max_length=120)

    @field_validator("name")
    @classmethod
    def strip_optional_name(cls, value: str | None) -> str | None:
        """Trim surrounding whitespace and reject blank session names when supplied."""
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Session name must not be empty.")
        return cleaned


class SessionRead(BaseModel):
    """Serialized session metadata returned by the API."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    created_at: datetime
    updated_at: datetime


class SessionDetail(SessionRead):
    """Session metadata along with its ordered lines."""

    lines: list[LineRead] = Field(default_factory=list)


class RecordingRead(BaseModel):
    """Serialized recording metadata returned by the API."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    session_id: UUID | None
    filename: str
    mime: str
    size_bytes: int
    duration_s: float | None
    created_at: datetime
    transcript_text: str | None
    transcript_status: TranscriptStatus
