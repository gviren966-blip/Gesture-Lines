"""Tests for Recording upload/download/Range/delete and Transcription endpoints."""

from pathlib import Path

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from app.config import Settings
from app.services import storage, transcription
from tests.conftest import build_test_app


async def test_upload_accepts_valid_mimes_and_ignores_client_filename(
    client: AsyncClient,
    test_app: FastAPI,
) -> None:
    """Valid MIME uploads stream safely to server-generated filenames inside storage_dir."""
    payload = b"0123456789abcdef"
    resp = await client.post(
        "/api/recordings",
        files={"file": ("../../evil/path.exe", payload, "video/webm;codecs=vp9")},
        data={"duration_s": "1.5"},
    )
    assert resp.status_code == 201
    rec = resp.json()
    assert rec["mime"] == "video/webm"
    assert rec["size_bytes"] == len(payload)
    assert rec["duration_s"] == 1.5
    assert rec["transcript_status"] == "none"
    assert rec["filename"] == f"{rec['id']}.webm"

    storage_dir: Path = test_app.state.settings.storage_dir
    saved_path = storage_dir / rec["filename"]
    assert saved_path.is_file()
    assert saved_path.read_bytes() == payload

    listed = await client.get("/api/recordings")
    assert listed.status_code == 200
    assert len(listed.json()) == 1


async def test_upload_rejects_bad_mime_and_oversize(
    client: AsyncClient,
    test_app: FastAPI,
) -> None:
    """Unsupported MIME types (415) and oversized files (413) are rejected with no orphan file."""
    storage_dir: Path = test_app.state.settings.storage_dir

    bad_mime = await client.post(
        "/api/recordings",
        files={"file": ("photo.png", b"png-bytes", "image/png")},
    )
    assert bad_mime.status_code == 415
    assert bad_mime.json()["code"] == "unsupported_media_type"
    assert list(storage_dir.iterdir()) == []

    oversize_bytes = b"x" * (Settings(max_upload_mb=1).max_upload_bytes + 128)
    oversize = await client.post(
        "/api/recordings",
        files={"file": ("huge.mp4", oversize_bytes, "video/mp4")},
    )
    assert oversize.status_code == 413
    assert oversize.json()["code"] == "file_too_large"
    assert list(storage_dir.iterdir()) == []


async def test_recording_range_download_and_delete(
    client: AsyncClient,
    test_app: FastAPI,
) -> None:
    """File endpoint serves HTTP 206 byte ranges and DELETE cleans up DB and disk."""
    content = b"ABCDEFGHIJKLMNOP"
    upload = await client.post(
        "/api/recordings",
        files={"file": ("audio.webm", content, "audio/webm")},
    )
    assert upload.status_code == 201
    rec_id = upload.json()["id"]
    filename = upload.json()["filename"]

    full_resp = await client.get(f"/api/recordings/{rec_id}/file")
    assert full_resp.status_code == 200
    assert full_resp.content == content

    range_resp = await client.get(
        f"/api/recordings/{rec_id}/file",
        headers={"Range": "bytes=2-6"},
    )
    assert range_resp.status_code == 206
    assert range_resp.headers["content-range"] == f"bytes 2-6/{len(content)}"
    assert range_resp.content == b"CDEFG"

    delete_resp = await client.delete(f"/api/recordings/{rec_id}")
    assert delete_resp.status_code == 204

    storage_dir: Path = test_app.state.settings.storage_dir
    assert not (storage_dir / filename).exists()
    assert (await client.get(f"/api/recordings/{rec_id}")).status_code == 404


async def test_transcribe_returns_501_when_disabled(client: AsyncClient) -> None:
    """POST /recordings/{id}/transcribe returns 501 when ENABLE_TRANSCRIPTION is false."""
    upload = await client.post(
        "/api/recordings",
        files={"file": ("voice.webm", b"audio-data", "audio/webm")},
    )
    rec_id = upload.json()["id"]

    resp = await client.post(f"/api/recordings/{rec_id}/transcribe")
    assert resp.status_code == 501
    err = resp.json()
    assert err["code"] == "transcription_disabled"
    assert "ENABLE_TRANSCRIPTION" in err["detail"]


async def test_transcribe_runs_background_task_when_enabled(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """When enabled, transcribe queues background work and stores final transcript text."""
    enabled_app = build_test_app(tmp_path, enable_transcription=True)

    def fake_extract(input_path: Path, wav_path: Path, sample_rate_hz: int, channels: int) -> None:
        assert input_path.is_file()
        assert sample_rate_hz == 16000
        assert channels == 1
        wav_path.write_bytes(b"RIFFfake")

    def fake_whisper(wav_path: Path, model_size: str, device: str, compute_type: str) -> str:
        assert wav_path.is_file()
        assert (model_size, device, compute_type) == ("base", "cpu", "int8")
        return "hello gesture lines"

    monkeypatch.setattr(transcription, "extract_wav_with_ffmpeg", fake_extract)
    monkeypatch.setattr(transcription, "transcribe_wav_file", fake_whisper)

    try:
        transport = ASGITransport(app=enabled_app)
        async with AsyncClient(transport=transport, base_url="http://test") as async_client:
            upload = await async_client.post(
                "/api/recordings",
                files={"file": ("clip.webm", b"media-bytes", "video/webm")},
            )
            rec_id = upload.json()["id"]

            queued = await async_client.post(f"/api/recordings/{rec_id}/transcribe")
            assert queued.status_code == 202
            assert queued.json()["transcript_status"] == "pending"

            fetched = await async_client.get(f"/api/recordings/{rec_id}")
            assert fetched.status_code == 200
            assert fetched.json()["transcript_status"] == "done"
            assert fetched.json()["transcript_text"] == "hello gesture lines"
    finally:
        enabled_app.state.engine.dispose()


async def test_save_upload_stream_reads_bounded_chunks(tmp_path: Path) -> None:
    """save_upload_stream reads bounded chunks rather than buffering the full file."""

    class FakeChunkedUpload:
        def __init__(self, payload: bytes) -> None:
            self._payload = payload
            self._offset = 0
            self.read_sizes: list[int] = []

        async def read(self, size: int = -1) -> bytes:
            self.read_sizes.append(size)
            assert size > 0
            chunk = self._payload[self._offset : self._offset + size]
            self._offset += len(chunk)
            return chunk

    fake = FakeChunkedUpload(b"abcdefghij")
    dest = tmp_path / "out.webm"
    written = await storage.save_upload_stream(
        file=fake,
        dest_path=dest,
        max_bytes=100,
        chunk_size=4,
    )
    assert written == 10
    assert fake.read_sizes == [4, 4, 4, 4]
    assert dest.read_bytes() == b"abcdefghij"


async def test_transcribe_marks_failed_when_worker_raises(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """When mocked extraction fails, transcript_status updates cleanly to failed."""
    enabled_app = build_test_app(tmp_path, enable_transcription=True)

    def failing_extract(
        input_path: Path,
        wav_path: Path,
        sample_rate_hz: int,
        channels: int,
    ) -> None:
        raise RuntimeError("ffmpeg exited with code 1")

    monkeypatch.setattr(transcription, "extract_wav_with_ffmpeg", failing_extract)

    try:
        transport = ASGITransport(app=enabled_app)
        async with AsyncClient(transport=transport, base_url="http://test") as async_client:
            upload = await async_client.post(
                "/api/recordings",
                files={"file": ("bad.webm", b"media-bytes", "video/webm")},
            )
            rec_id = upload.json()["id"]

            queued = await async_client.post(f"/api/recordings/{rec_id}/transcribe")
            assert queued.status_code == 202

            fetched = await async_client.get(f"/api/recordings/{rec_id}")
            assert fetched.status_code == 200
            assert fetched.json()["transcript_status"] == "failed"
    finally:
        enabled_app.state.engine.dispose()
