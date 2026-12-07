"""Optional background transcription endpoint."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, Request, status
from sqlalchemy import Engine
from sqlmodel import Session as DbSession

from app.config import Settings, get_settings
from app.db import get_db_session
from app.models import Recording
from app.schemas import ApiError, RecordingRead
from app.services import storage
from app.services.transcription import transcribe_recording_task

router = APIRouter(prefix="/recordings/{recording_id}/transcribe", tags=["transcripts"])


@router.post("", status_code=status.HTTP_202_ACCEPTED, response_model=RecordingRead)
def enqueue_transcription(
    recording_id: UUID,
    request: Request,
    background_tasks: BackgroundTasks,
    db: Annotated[DbSession, Depends(get_db_session)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> RecordingRead:
    """Queue server-side transcription when ENABLE_TRANSCRIPTION=true, else return 501."""
    if not settings.enable_transcription:
        raise ApiError(
            status_code=status.HTTP_501_NOT_IMPLEMENTED,
            code="transcription_disabled",
            detail=(
                "Server-side transcription is disabled. Set ENABLE_TRANSCRIPTION=true to enable it."
            ),
        )

    recording = db.get(Recording, recording_id)
    if recording is None:
        raise ApiError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="recording_not_found",
            detail=f"Recording '{recording_id}' was not found.",
        )

    file_path = storage.resolve_safe_path(settings.storage_dir, recording.filename)
    if not file_path.is_file():
        raise ApiError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="recording_file_not_found",
            detail=f"Media file for recording '{recording_id}' is missing on disk.",
        )

    recording.transcript_status = "pending"
    recording.transcript_text = None
    db.add(recording)
    db.commit()
    db.refresh(recording)

    engine: Engine = request.app.state.engine
    background_tasks.add_task(
        transcribe_recording_task,
        recording_id=recording.id,
        media_path=file_path,
        engine=engine,
        settings=settings,
    )
    return RecordingRead.model_validate(recording)
