"""Shared pytest fixtures providing isolated temp SQLite DB and storage dir."""

from collections.abc import AsyncIterator
from pathlib import Path

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from app.config import Settings
from app.db import init_db
from app.main import create_app


def build_test_app(
    tmp_path: Path,
    *,
    enable_transcription: bool = False,
    max_upload_mb: int = 1,
) -> FastAPI:
    """Create an isolated FastAPI app backed by a temporary DB and storage folder."""
    storage_dir = tmp_path / "recordings"
    storage_dir.mkdir(parents=True, exist_ok=True)
    db_path = tmp_path / "test.db"
    settings = Settings(
        database_url=f"sqlite:///{db_path}",
        storage_dir=storage_dir,
        max_upload_mb=max_upload_mb,
        enable_transcription=enable_transcription,
    )
    application = create_app(settings)
    init_db(application.state.engine)
    return application


@pytest.fixture
async def test_app(tmp_path: Path) -> AsyncIterator[FastAPI]:
    """Yield a fresh FastAPI application instance and dispose its DB engine on teardown."""
    application = build_test_app(tmp_path)
    try:
        yield application
    finally:
        application.state.engine.dispose()


@pytest.fixture
async def client(test_app: FastAPI) -> AsyncIterator[AsyncClient]:
    """Yield an httpx AsyncClient wired directly to the isolated test ASGI app."""
    transport = ASGITransport(app=test_app)
    async with AsyncClient(transport=transport, base_url="http://test") as async_client:
        yield async_client
