"""SQLite / SQLModel engine setup and FastAPI session dependency."""

from collections.abc import Iterator
from pathlib import Path
from typing import Any

from fastapi import Request
from sqlalchemy import Engine, event
from sqlmodel import Session, SQLModel, create_engine

# Ensure models are imported before metadata creation.
from app import models as _models  # noqa: F401


def _ensure_sqlite_parent_dir(engine: Engine) -> None:
    """Create the parent folder for file-backed SQLite databases if missing."""
    if engine.url.drivername != "sqlite":
        return
    db_path = engine.url.database
    if not db_path or db_path == ":memory:":
        return
    Path(db_path).parent.mkdir(parents=True, exist_ok=True)


def _on_sqlite_connect(dbapi_connection: Any, _connection_record: Any) -> None:
    """Enable SQLite foreign key enforcement so CASCADE and SET NULL take effect."""
    cursor = dbapi_connection.cursor()
    cursor.execute("PRAGMA foreign_keys=ON")
    cursor.close()


def create_db_engine(database_url: str) -> Engine:
    """Build a SQLAlchemy engine configured for SQLModel and SQLite."""
    is_sqlite = database_url.startswith("sqlite")
    connect_args = {"check_same_thread": False} if is_sqlite else {}
    engine = create_engine(database_url, connect_args=connect_args)
    if is_sqlite:
        event.listen(engine, "connect", _on_sqlite_connect)
    return engine


def init_db(engine: Engine) -> None:
    """Create all SQLModel tables that do not yet exist."""
    _ensure_sqlite_parent_dir(engine)
    SQLModel.metadata.create_all(engine)


def get_db_session(request: Request) -> Iterator[Session]:
    """Yield a request-scoped SQLModel session backed by app.state.engine."""
    engine: Engine = request.app.state.engine
    with Session(engine) as session:
        yield session
