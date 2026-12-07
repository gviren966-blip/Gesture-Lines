"""Session CRUD endpoints."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Response, status
from sqlalchemy import update
from sqlmodel import Session as DbSession
from sqlmodel import col, select

from app.config import Settings, get_settings
from app.db import get_db_session
from app.models import Line, Recording, utc_now
from app.models import Session as SessionModel
from app.schemas import (
    ApiError,
    LineRead,
    SessionCreate,
    SessionDetail,
    SessionRead,
    SessionUpdate,
)

router = APIRouter(prefix="/sessions", tags=["sessions"])


def _get_session_or_404(db: DbSession, session_id: UUID) -> SessionModel:
    """Return a Session row or raise a 404 ApiError."""
    session = db.get(SessionModel, session_id)
    if session is None:
        raise ApiError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="session_not_found",
            detail=f"Session '{session_id}' was not found.",
        )
    return session


@router.get("", response_model=list[SessionRead])
def list_sessions(db: Annotated[DbSession, Depends(get_db_session)]) -> list[SessionRead]:
    """List all saved sessions ordered by most recently updated."""
    statement = select(SessionModel).order_by(col(SessionModel.updated_at).desc())
    rows = db.exec(statement).all()
    return [SessionRead.model_validate(row) for row in rows]


@router.post("", status_code=status.HTTP_201_CREATED, response_model=SessionRead)
def create_session(
    payload: SessionCreate,
    db: Annotated[DbSession, Depends(get_db_session)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> SessionRead:
    """Create a new drawing session."""
    if len(payload.name) > settings.session_name_max_length:
        raise ApiError(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            code="session_name_too_long",
            detail=f"Session name must be at most {settings.session_name_max_length} characters.",
        )
    row = SessionModel(name=payload.name)
    db.add(row)
    db.commit()
    db.refresh(row)
    return SessionRead.model_validate(row)


@router.get("/{session_id}", response_model=SessionDetail)
def get_session(
    session_id: UUID,
    db: Annotated[DbSession, Depends(get_db_session)],
) -> SessionDetail:
    """Fetch a single session together with its ordered lines."""
    session = _get_session_or_404(db, session_id)
    line_stmt = (
        select(Line).where(Line.session_id == session_id).order_by(col(Line.created_at).asc())
    )
    lines = [LineRead.model_validate(item) for item in db.exec(line_stmt).all()]
    base = SessionRead.model_validate(session)
    return SessionDetail(**base.model_dump(), lines=lines)


@router.patch("/{session_id}", response_model=SessionRead)
def update_session(
    session_id: UUID,
    payload: SessionUpdate,
    db: Annotated[DbSession, Depends(get_db_session)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> SessionRead:
    """Update session metadata such as its name."""
    session = _get_session_or_404(db, session_id)
    if payload.name is not None:
        if len(payload.name) > settings.session_name_max_length:
            raise ApiError(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                code="session_name_too_long",
                detail=(
                    f"Session name must be at most {settings.session_name_max_length} characters."
                ),
            )
        session.name = payload.name
        session.updated_at = utc_now()
    db.add(session)
    db.commit()
    db.refresh(session)
    return SessionRead.model_validate(session)


@router.delete("/{session_id}", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
def delete_session(
    session_id: UUID,
    db: Annotated[DbSession, Depends(get_db_session)],
) -> Response:
    """Delete a session, cascading its lines and detaching any recordings."""
    session = _get_session_or_404(db, session_id)
    # Detach recordings explicitly before deleting so nullable FK stays valid across drivers.
    db.exec(
        update(Recording).where(col(Recording.session_id) == session_id).values(session_id=None)
    )
    db.delete(session)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
