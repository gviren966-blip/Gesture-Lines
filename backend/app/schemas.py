"""Pydantic v2 response and request schemas."""

from typing import Literal

from pydantic import BaseModel


class HealthResponse(BaseModel):
    """Health check payload returned by GET /api/health."""

    status: Literal["ok"]
    version: str
