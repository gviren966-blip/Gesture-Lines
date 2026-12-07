"""Safe file storage utilities for uploaded recordings."""

from collections.abc import Awaitable
from pathlib import Path
from typing import Protocol
from uuid import UUID

from app.schemas import ApiError


class ChunkedReader(Protocol):
    """Minimal async reader interface implemented by FastAPI UploadFile."""

    def read(self, size: int = -1) -> Awaitable[bytes]: ...


MIME_TO_EXTENSION: dict[str, str] = {
    "video/webm": ".webm",
    "video/mp4": ".mp4",
    "audio/webm": ".webm",
}


def normalize_mime(content_type: str | None) -> str:
    """Extract the lowercase base MIME type, stripping codec/charset parameters."""
    if not content_type:
        return ""
    return content_type.split(";", 1)[0].strip().lower()


def validate_recording_mime(content_type: str | None, allowed_mimes: tuple[str, ...]) -> str:
    """Validate an uploaded file's MIME type against the configured allowlist."""
    mime = normalize_mime(content_type)
    if mime not in allowed_mimes:
        allowed_list = ", ".join(allowed_mimes)
        raise ApiError(
            status_code=415,
            code="unsupported_media_type",
            detail=f"Unsupported media type '{mime or 'unknown'}'. Allowed types: {allowed_list}.",
        )
    return mime


def generate_server_filename(recording_id: UUID, mime: str) -> str:
    """Create a server-controlled filename, ignoring any client-supplied name."""
    extension = MIME_TO_EXTENSION.get(mime)
    if extension is None:
        raise ApiError(
            status_code=415,
            code="unsupported_media_type",
            detail=f"No file extension mapping for MIME type '{mime}'.",
        )
    return f"{recording_id}{extension}"


def resolve_safe_path(storage_dir: Path, filename: str) -> Path:
    """Resolve `filename` inside `storage_dir` while blocking path traversal."""
    if not filename or filename in {".", ".."} or Path(filename).name != filename:
        raise ApiError(status_code=400, code="invalid_path", detail="Invalid storage filename.")

    root = storage_dir.resolve()
    candidate = (root / filename).resolve()
    if candidate.parent != root:
        raise ApiError(status_code=400, code="invalid_path", detail="Path escapes storage root.")
    return candidate


def delete_stored_file(file_path: Path) -> None:
    """Remove a stored recording file from disk if it exists."""
    file_path.unlink(missing_ok=True)


async def save_upload_stream(
    file: ChunkedReader,
    dest_path: Path,
    max_bytes: int,
    chunk_size: int,
) -> int:
    """Stream an UploadFile to disk in chunks without loading the full payload into RAM."""
    dest_path.parent.mkdir(parents=True, exist_ok=True)
    total_bytes = 0
    oversized = False

    try:
        with dest_path.open("wb") as handle:
            while True:
                chunk = await file.read(chunk_size)
                if not chunk:
                    break
                total_bytes += len(chunk)
                if total_bytes > max_bytes:
                    oversized = True
                    break
                handle.write(chunk)
    except Exception:
        delete_stored_file(dest_path)
        raise

    if oversized:
        delete_stored_file(dest_path)
        raise ApiError(
            status_code=413,
            code="file_too_large",
            detail=f"Recording exceeds maximum upload size of {max_bytes} bytes.",
        )

    if total_bytes == 0:
        delete_stored_file(dest_path)
        raise ApiError(
            status_code=400,
            code="empty_file",
            detail="Uploaded recording file is empty.",
        )

    return total_bytes
