"""Smoke tests for the FastAPI health endpoint and settings."""

from fastapi.testclient import TestClient

from app.config import Settings
from app.main import app


def test_health_endpoint_returns_ok_and_version() -> None:
    """GET /api/health returns 200 with status 'ok' and version."""
    client = TestClient(app)
    response = client.get("/api/health")

    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] == "ok"
    assert isinstance(payload["version"], str)
    assert payload["version"] == Settings().app_version


def test_health_endpoint_allows_vite_cors_origin() -> None:
    """CORS middleware allows requests from the Vite dev server origin."""
    client = TestClient(app)
    response = client.get("/api/health", headers={"Origin": "http://localhost:5173"})

    assert response.status_code == 200
    assert response.headers.get("access-control-allow-origin") == "http://localhost:5173"


def test_settings_defaults_transcription_disabled() -> None:
    """Default configuration keeps ENABLE_TRANSCRIPTION disabled."""
    settings = Settings()
    assert settings.enable_transcription is False
    assert settings.max_upload_mb == 50
