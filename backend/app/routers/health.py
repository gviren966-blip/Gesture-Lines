"""Health check endpoint."""

from typing import Annotated

from fastapi import APIRouter, Depends

from app.config import Settings, get_settings
from app.schemas import CapabilitiesResponse, HealthResponse

router = APIRouter(tags=["health"])


@router.get("/health", response_model=HealthResponse)
def read_health(settings: Annotated[Settings, Depends(get_settings)]) -> HealthResponse:
    """Return service health status and API version."""
    return HealthResponse(status="ok", version=settings.app_version)


@router.get("/capabilities", response_model=CapabilitiesResponse)
def read_capabilities(
    settings: Annotated[Settings, Depends(get_settings)],
) -> CapabilitiesResponse:
    """Return enabled backend capabilities and upload limits."""
    return CapabilitiesResponse(
        transcription=settings.enable_transcription,
        maxUploadMb=settings.max_upload_mb,
    )
