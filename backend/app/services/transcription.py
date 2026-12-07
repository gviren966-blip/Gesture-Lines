"""Optional audio extraction and Whisper transcription background service."""

import logging
import subprocess
import tempfile
from collections.abc import Iterable
from pathlib import Path
from typing import Protocol
from uuid import UUID

from sqlalchemy import Engine
from sqlmodel import Session

from app.config import Settings
from app.models import Recording

logger = logging.getLogger(__name__)


class _WhisperSegment(Protocol):
    text: str


class _WhisperModel(Protocol):
    def transcribe(self, audio: str) -> tuple[Iterable[_WhisperSegment], object]: ...


def extract_wav_with_ffmpeg(
    input_path: Path,
    wav_path: Path,
    sample_rate_hz: int,
    channels: int,
) -> None:
    """Extract a mono 16 kHz PCM WAV file from a media recording via ffmpeg."""
    command = [
        "ffmpeg",
        "-y",
        "-i",
        str(input_path),
        "-ar",
        str(sample_rate_hz),
        "-ac",
        str(channels),
        "-vn",
        "-f",
        "wav",
        str(wav_path),
    ]
    subprocess.run(command, check=True, capture_output=True, text=True)


def transcribe_wav_file(
    wav_path: Path,
    model_size: str,
    device: str,
    compute_type: str,
) -> str:
    """Transcribe a WAV file using the optional faster-whisper package imported lazily."""
    # Lazy import keeps faster-whisper strictly optional when transcription is disabled.
    from faster_whisper import WhisperModel  # type: ignore[import-not-found]

    model: _WhisperModel = WhisperModel(model_size, device=device, compute_type=compute_type)
    segments, _info = model.transcribe(str(wav_path))
    parts: list[str] = []
    for segment in segments:
        text = str(segment.text).strip()
        if text:
            parts.append(text)
    return " ".join(parts)


def transcribe_recording_task(
    recording_id: UUID,
    media_path: Path,
    engine: Engine,
    settings: Settings,
) -> None:
    """Run ffmpeg extraction and transcription, persisting final status on the Recording."""
    try:
        with tempfile.TemporaryDirectory() as tmp_dir:
            wav_path = Path(tmp_dir) / f"{recording_id}.wav"
            extract_wav_with_ffmpeg(
                input_path=media_path,
                wav_path=wav_path,
                sample_rate_hz=settings.transcription_sample_rate_hz,
                channels=settings.transcription_channels,
            )
            transcript = transcribe_wav_file(
                wav_path=wav_path,
                model_size=settings.transcription_model_size,
                device=settings.transcription_device,
                compute_type=settings.transcription_compute_type,
            )
    except Exception:
        logger.exception("Transcription failed for recording %s", recording_id)
        _update_recording_transcript(
            engine=engine,
            recording_id=recording_id,
            status="failed",
            text=None,
        )
        return

    _update_recording_transcript(
        engine=engine,
        recording_id=recording_id,
        status="done",
        text=transcript,
    )


def _update_recording_transcript(
    engine: Engine,
    recording_id: UUID,
    status: str,
    text: str | None,
) -> None:
    """Persist updated transcription text and status if the recording still exists."""
    with Session(engine) as db:
        recording = db.get(Recording, recording_id)
        if recording is None:
            return
        recording.transcript_status = status
        recording.transcript_text = text
        db.add(recording)
        db.commit()
