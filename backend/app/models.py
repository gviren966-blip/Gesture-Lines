"""SQLModel database table definitions."""

from datetime import UTC, datetime
from uuid import UUID, uuid4

from sqlmodel import Field, Relationship, SQLModel


def utc_now() -> datetime:
    """Return the current UTC timestamp."""
    return datetime.now(UTC)


class Session(SQLModel, table=True):
    """Saved drawing session grouping normalized lines and optional recordings."""

    id: UUID = Field(default_factory=uuid4, primary_key=True)
    name: str = Field(max_length=120)
    created_at: datetime = Field(default_factory=utc_now)
    updated_at: datetime = Field(default_factory=utc_now)

    lines: list["Line"] = Relationship(
        back_populates="session",
        sa_relationship_kwargs={"cascade": "all, delete-orphan", "passive_deletes": True},
    )
    recordings: list["Recording"] = Relationship(
        back_populates="session",
        sa_relationship_kwargs={"passive_deletes": True},
    )


class Line(SQLModel, table=True):
    """Normalized ruler line belonging to a session (coordinates in [0, 1])."""

    id: UUID = Field(default_factory=uuid4, primary_key=True)
    session_id: UUID = Field(foreign_key="session.id", ondelete="CASCADE", index=True)
    ax: float
    ay: float
    bx: float
    by: float
    hue_index: int
    created_at: datetime = Field(default_factory=utc_now)

    session: Session | None = Relationship(back_populates="lines")


class Recording(SQLModel, table=True):
    """Uploaded audio or video recording and its optional transcription state."""

    id: UUID = Field(default_factory=uuid4, primary_key=True)
    session_id: UUID | None = Field(
        default=None,
        foreign_key="session.id",
        ondelete="SET NULL",
        index=True,
    )
    filename: str
    mime: str
    size_bytes: int
    duration_s: float | None = None
    created_at: datetime = Field(default_factory=utc_now)
    transcript_text: str | None = None
    transcript_status: str = Field(default="none")

    session: Session | None = Relationship(back_populates="recordings")
