import logging
import os
import shutil
import subprocess
import tempfile
import uuid
from contextlib import contextmanager
from typing import Iterator, Optional, Tuple

from fastapi import HTTPException, UploadFile

from app.config import get_settings

logger = logging.getLogger("assessment.temp_audio")

ALLOWED_AUDIO_MIME_PREFIXES = (
    "audio/webm",
    "audio/ogg",
    "audio/wav",
    "audio/x-wav",
    "audio/mpeg",
    "audio/mp4",
    "audio/aac",
    "video/webm",  # Chrome MediaRecorder sometimes reports video/webm for audio-only or mixed streams
    "application/octet-stream",
)


def get_ffmpeg_executable() -> Optional[str]:
    system_ffmpeg = shutil.which("ffmpeg")
    if system_ffmpeg:
        return system_ffmpeg
    try:
        import imageio_ffmpeg

        exe = imageio_ffmpeg.get_ffmpeg_exe()
        if exe and os.path.exists(exe):
            return exe
    except Exception:
        pass
    return None


def is_ffmpeg_available() -> bool:
    return get_ffmpeg_executable() is not None


def validate_upload_metadata(upload: UploadFile, content_length_bytes: int) -> None:
    settings = get_settings()
    if content_length_bytes <= 0:
        raise HTTPException(status_code=400, detail="Uploaded audio file is empty.")
    if content_length_bytes > settings.max_audio_bytes:
        raise HTTPException(
            status_code=413,
            detail=f"Audio file exceeds maximum size of {settings.max_audio_upload_mb} MB.",
        )
    content_type = (upload.content_type or "").lower().split(";")[0].strip()
    if content_type and not any(content_type.startswith(prefix) for prefix in ALLOWED_AUDIO_MIME_PREFIXES):
        raise HTTPException(
            status_code=415,
            detail=f"Unsupported audio MIME type: {content_type}",
        )


def _restrict_file_permissions(path: str) -> None:
    try:
        os.chmod(path, 0o600)
    except OSError:
        # On Windows some POSIX permission bits are ignored; best-effort only.
        pass


def _secure_delete(path: str) -> None:
    if not path:
        return
    if os.path.exists(path):
        try:
            os.remove(path)
        except OSError as exc:
            logger.error("Failed to remove temporary audio file (%s): %s", type(exc).__name__, exc)
            return
    if os.path.exists(path):
        logger.error("Verification failed: temporary audio file still exists after deletion attempt.")


@contextmanager
def temporary_wav_audio(upload: UploadFile) -> Iterator[Tuple[str, int]]:
    """
    Saves an uploaded browser audio stream to a unique temporary file, converts it
    to 16kHz mono 16-bit PCM WAV via ffmpeg, yields (wav_path, raw_byte_size),
    and guarantees verified deletion of all temporary files on exit or error.
    """
    settings = get_settings()
    base_dir = settings.temp_audio_dir.strip() or tempfile.gettempdir()
    os.makedirs(base_dir, exist_ok=True)

    uid = uuid.uuid4().hex
    raw_path = os.path.join(base_dir, f"engsim_raw_{uid}.bin")
    wav_path = os.path.join(base_dir, f"engsim_pcm_{uid}.wav")

    try:
        raw_bytes = upload.file.read()
        validate_upload_metadata(upload, len(raw_bytes))

        with open(raw_path, "wb") as f:
            f.write(raw_bytes)
        _restrict_file_permissions(raw_path)

        ffmpeg_bin = get_ffmpeg_executable()
        if not ffmpeg_bin:
            raise HTTPException(
                status_code=503,
                detail="Audio transcoding tool (ffmpeg) is unavailable on the server.",
            )

        proc = subprocess.run(
            [
                ffmpeg_bin,
                "-y",
                "-i",
                raw_path,
                "-vn",
                "-acodec",
                "pcm_s16le",
                "-ar",
                "16000",
                "-ac",
                "1",
                wav_path,
            ],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            timeout=45,
            check=False,
        )
        if proc.returncode != 0 or not os.path.exists(wav_path) or os.path.getsize(wav_path) < 64:
            raise HTTPException(
                status_code=422,
                detail="Uploaded audio could not be decoded. Please ensure your microphone captured valid audio.",
            )
        _restrict_file_permissions(wav_path)
        yield wav_path, len(raw_bytes)
    finally:
        _secure_delete(raw_path)
        _secure_delete(wav_path)
