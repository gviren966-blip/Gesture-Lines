"""Recording upload, metadata, streaming download, and delete endpoints."""

import math
from typing import Annotated
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, File, Form, Query, Response, UploadFile, status
from fastapi.responses import FileResponse
from sqlmodel import Session as DbSession
from sqlmodel import col, select

from app.config import Settings, get_settings
from app.db import get_db_session
from app.models import Recording
from app.models import Session as SessionModel
from app.schemas import ApiError, RecordingRead
from app.services import storage

router = APIRouter(prefix="/recordings", tags=["recordings"])


def _get_recording_or_404(db: DbSession, recording_id: UUID) -> Recording:
    """Return a Recording row or raise a 404 ApiError."""
    recording = db.get(Recording, recording_id)
    if recording is None:
        raise ApiError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="recording_not_found",
            detail=f"Recording '{recording_id}' was not found.",
        )
    return recording


@router.post("", status_code=status.HTTP_201_CREATED, response_model=RecordingRead)
async def upload_recording(
    db: Annotated[DbSession, Depends(get_db_session)],
    settings: Annotated[Settings, Depends(get_settings)],
    file: Annotated[UploadFile, File()],
    session_id: Annotated[UUID | None, Form()] = None,
    duration_s: Annotated[float | None, Form()] = None,
) -> RecordingRead:
    """Stream an uploaded recording to disk and persist its metadata."""
    if duration_s is not None and (not math.isfinite(duration_s) or duration_s < 0):
        raise ApiError(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            code="invalid_duration",
            detail="duration_s must be a non-negative finite number.",
        )

    if session_id is not None and db.get(SessionModel, session_id) is None:
        raise ApiError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="session_not_found",
            detail=f"Session '{session_id}' was not found.",
        )

    mime = storage.validate_recording_mime(file.content_type, settings.allowed_recording_mimes)
    recording_id = uuid4()
    filename = storage.generate_server_filename(recording_id, mime)
    dest_path = storage.resolve_safe_path(settings.storage_dir, filename)

    size_bytes = await storage.save_upload_stream(
        file=file,
        dest_path=dest_path,
        max_bytes=settings.max_upload_bytes,
        chunk_size=settings.upload_chunk_bytes,
    )

    row = Recording(
        id=recording_id,
        session_id=session_id,
        filename=filename,
        mime=mime,
        size_bytes=size_bytes,
        duration_s=duration_s,
    )
    try:
        db.add(row)
        db.commit()
        db.refresh(row)
    except Exception:
        storage.delete_stored_file(dest_path)
        raise

    return RecordingRead.model_validate(row)


@router.get("", response_model=list[RecordingRead])
def list_recordings(
    db: Annotated[DbSession, Depends(get_db_session)],
    session_id: Annotated[UUID | None, Query()] = None,
) -> list[RecordingRead]:
    """List recordings ordered newest first, optionally filtered by session_id."""
    stmt = select(Recording)
    if session_id is not None:
        stmt = stmt.where(Recording.session_id == session_id)
    stmt = stmt.order_by(col(Recording.created_at).desc())
    return [RecordingRead.model_validate(item) for item in db.exec(stmt).all()]


@router.get("/{recording_id}", response_model=RecordingRead)
def get_recording(
    recording_id: UUID,
    db: Annotated[DbSession, Depends(get_db_session)],
) -> RecordingRead:
    """Return metadata for a single recording."""
    recording = _get_recording_or_404(db, recording_id)
    return RecordingRead.model_validate(recording)


@router.get(
    "/{recording_id}/file",
    response_class=FileResponse,
    responses={
        status.HTTP_200_OK: {"content": {"application/octet-stream": {}}},
        status.HTTP_206_PARTIAL_CONTENT: {"description": "Partial content range response"},
    },
)
def download_recording_file(
    recording_id: UUID,
    db: Annotated[DbSession, Depends(get_db_session)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> FileResponse:
    """Serve the stored recording media file with HTTP Range support."""
    recording = _get_recording_or_404(db, recording_id)
    file_path = storage.resolve_safe_path(settings.storage_dir, recording.filename)
    if not file_path.is_file():
        raise ApiError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="recording_file_not_found",
            detail=f"Media file for recording '{recording_id}' is missing on disk.",
        )
    return FileResponse(path=file_path, media_type=recording.mime, filename=recording.filename)


@router.delete("/{recording_id}", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
def delete_recording(
    recording_id: UUID,
    db: Annotated[DbSession, Depends(get_db_session)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> Response:
    """Delete a recording's database record and its stored media file."""
    recording = _get_recording_or_404(db, recording_id)
    file_path = storage.resolve_safe_path(settings.storage_dir, recording.filename)
    db.delete(recording)
    db.commit()
    storage.delete_stored_file(file_path)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
