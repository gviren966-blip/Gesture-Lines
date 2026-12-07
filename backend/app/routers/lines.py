"""Session line endpoints."""

from datetime import timedelta
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, status
from sqlalchemy import delete
from sqlmodel import Session as DbSession
from sqlmodel import col, select

from app.config import Settings, get_settings
from app.db import get_db_session
from app.models import Line, utc_now
from app.models import Session as SessionModel
from app.schemas import ApiError, LineInput, LineRead

router = APIRouter(prefix="/sessions/{session_id}/lines", tags=["lines"])


def _require_session(db: DbSession, session_id: UUID) -> SessionModel:
    """Fetch a session or raise a 404 ApiError."""
    session = db.get(SessionModel, session_id)
    if session is None:
        raise ApiError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="session_not_found",
            detail=f"Session '{session_id}' was not found.",
        )
    return session


def _validate_line_bounds(items: list[LineInput], settings: Settings) -> None:
    """Validate line count and normalized coordinate bounds against Settings."""
    if len(items) > settings.max_lines_per_session:
        raise ApiError(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            code="too_many_lines",
            detail=f"At most {settings.max_lines_per_session} lines are allowed per session.",
        )
    min_c = settings.norm_coord_min
    max_c = settings.norm_coord_max
    for item in items:
        coords = (item.ax, item.ay, item.bx, item.by)
        if any(coord < min_c or coord > max_c for coord in coords):
            raise ApiError(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                code="coordinates_out_of_range",
                detail=f"Line coordinates must lie within [{min_c}, {max_c}].",
            )


@router.get("", response_model=list[LineRead])
def get_session_lines(
    session_id: UUID,
    db: Annotated[DbSession, Depends(get_db_session)],
) -> list[LineRead]:
    """Return all lines belonging to a session in creation order."""
    _require_session(db, session_id)
    stmt = select(Line).where(Line.session_id == session_id).order_by(col(Line.created_at).asc())
    return [LineRead.model_validate(item) for item in db.exec(stmt).all()]


@router.put("", response_model=list[LineRead])
def replace_session_lines(
    session_id: UUID,
    payload: list[LineInput],
    db: Annotated[DbSession, Depends(get_db_session)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> list[LineRead]:
    """Atomically replace all lines in a session."""
    session = _require_session(db, session_id)
    _validate_line_bounds(payload, settings)

    base_ts = utc_now()
    new_rows = [
        Line(
            session_id=session_id,
            ax=item.ax,
            ay=item.ay,
            bx=item.bx,
            by=item.by,
            hue_index=item.hue_index,
            # Increment microseconds so list order stays deterministic when sorted by created_at.
            created_at=base_ts + timedelta(microseconds=idx),
        )
        for idx, item in enumerate(payload)
    ]

    db.exec(delete(Line).where(col(Line.session_id) == session_id))
    db.add_all(new_rows)
    session.updated_at = base_ts
    db.add(session)
    db.commit()

    return [LineRead.model_validate(row) for row in new_rows]
