"""Voice transcription (Groq Whisper) — POST /api/v1/voice/transcribe.

Server-side speech-to-text for the AI Assistant: the frontend records audio
with MediaRecorder (or uploads an audio file) and posts it here as
multipart/form-data; this router forwards it to Groq's OpenAI-compatible
transcription endpoint with model ``whisper-large-v3-turbo`` and returns the
transcript in the spoken language.

The Groq API key lives ONLY in the ``GROQ_API_KEY`` server-side environment
variable (``Settings.groq_api_key``). It is never sent to the browser, never
logged, and never written to version control. Without it the endpoint answers
503 VOICE_NOT_CONFIGURED and the frontend falls back to browser Web Speech
input.

Auth follows the same pattern as the other routers (and the NLP command
endpoint, which this is the voice equivalent of): session cookie + CSRF
token on this non-GET request, any signed-in user (``get_principal`` — no
new permission code, so no RBAC matrix change is needed).

Groq limits (free tier, docs: console.groq.com/docs/speech-to-text and
/docs/rate-limits — the docs table lists Developer-plan BASE limits; the
exact limits for an organisation are on its Groq Limits page):
- max file 25 MB (this router enforces the free-tier cap);
- whisper-large-v3-turbo: 20 RPM, 2,000 RPD, 7,200 audio-seconds/hour,
  28,800 audio-seconds/day.
On a Groq 429 this router retries at most twice, honouring the
``Retry-After`` header (capped at 60s), then returns 429 RATE_LIMITED.
"""

import asyncio
import logging
import re
from pathlib import Path

import httpx
from fastapi import APIRouter, Depends, File, Form, Request, UploadFile
from sqlalchemy.orm import Session

from app.api.v1.auth import get_settings, validate_csrf, validate_mutation_origin
from app.core.errors import AppError
from app.core.rbac import get_principal
from app.db.dependencies import get_db_session

router = APIRouter(prefix="/voice", tags=["voice"])

logger = logging.getLogger(__name__)

GROQ_TRANSCRIPTIONS_URL = "https://api.groq.com/openai/v1/audio/transcriptions"
GROQ_MODEL = "whisper-large-v3-turbo"
# 25 MB — Groq free-tier cap (docs: "Max File Size: 25 MB (free tier)").
MAX_AUDIO_BYTES = 25 * 1024 * 1024
# A 25 MB file can take a while to transcribe; do not use a short timeout.
GROQ_TIMEOUT_SECONDS = 60.0
MAX_RETRIES = 2
MAX_RETRY_AFTER_SECONDS = 60
LANGUAGE_RE = re.compile(r"^[a-z]{2}$")

# Extension -> MIME types Groq accepts for that container (docs list:
# flac, mp3, mp4, mpeg, mpga, m4a, ogg, wav, webm).
SUPPORTED_AUDIO = {
    ".flac": {"audio/flac", "audio/x-flac"},
    ".mp3": {"audio/mpeg", "audio/mp3"},
    ".mp4": {"audio/mp4", "video/mp4"},
    ".mpeg": {"audio/mpeg"},
    ".mpga": {"audio/mpeg"},
    ".m4a": {"audio/mp4", "audio/x-m4a"},
    ".ogg": {"audio/ogg", "application/ogg", "video/ogg"},
    ".wav": {"audio/wav", "audio/x-wav", "audio/vnd.wave", "audio/wave"},
    ".webm": {"audio/webm", "video/webm"},
}


class GroqRateLimited(Exception):
    """Groq answered 429. ``retry_after`` is seconds (0 when unknown)."""

    def __init__(self, retry_after: int = 0) -> None:
        super().__init__("Groq rate limit")
        self.retry_after = retry_after


class GroqAuthError(Exception):
    """Groq answered 401/403 — the server-side key is wrong or revoked."""


class GroqUpstreamError(Exception):
    """Groq answered another non-2xx status."""

    def __init__(self, status_code: int) -> None:
        super().__init__(f"Groq error {status_code}")
        self.status_code = status_code


def _parse_retry_after(value: str | None) -> int:
    try:
        seconds = int(value) if value is not None else 0
    except (TypeError, ValueError):
        return 0
    return max(0, min(seconds, MAX_RETRY_AFTER_SECONDS))


async def _groq_transcribe_once(
    api_key: str,
    audio: bytes,
    filename: str,
    content_type: str,
    language: str | None,
) -> dict:
    """One attempt at the Groq transcription API. Returns the parsed JSON
    body. Raises GroqRateLimited / GroqAuthError / GroqUpstreamError on a
    non-2xx response; httpx.HTTPError propagates on network failure."""
    data: dict[str, str] = {"model": GROQ_MODEL, "response_format": "json"}
    if language:
        data["language"] = language
    files = {"file": (filename, audio, content_type)}
    headers = {"Authorization": f"Bearer {api_key}"}
    async with httpx.AsyncClient(timeout=GROQ_TIMEOUT_SECONDS) as client:
        response = await client.post(
            GROQ_TRANSCRIBUTIONS_URL, headers=headers, data=data, files=files
        )
    if response.status_code == 429:
        raise GroqRateLimited(_parse_retry_after(response.headers.get("retry-after")))
    if response.status_code in (401, 403):
        raise GroqAuthError()
    if not response.is_success:
        raise GroqUpstreamError(response.status_code)
    payload = response.json()
    if not isinstance(payload, dict) or not isinstance(payload.get("text"), str):
        raise GroqUpstreamError(response.status_code)
    return payload


@router.post("/transcribe")
async def transcribe_voice(
    request: Request,
    file: UploadFile = File(...),
    language: str | None = Form(None),
    db: Session = Depends(get_db_session),
) -> dict:
    """Transcribe an audio upload with Groq Whisper.

    Multipart fields: ``file`` (required), ``language`` (optional ISO-639-1,
    e.g. ``ur`` / ``en`` — omit for auto-detection). Returns
    ``{text, language, model}``; an empty transcript returns ``text: ""``
    with a ``note`` instead of an error.
    """
    validate_mutation_origin(request, get_settings(request))
    validate_csrf(request, db)
    principal = get_principal(db, request)
    del principal

    filename = (file.filename or "").strip()
    if not filename:
        raise AppError(
            code="MISSING_AUDIO_FILE",
            message="No audio file was provided.",
            status_code=400,
        )
    extension = Path(filename).suffix.lower()
    if extension not in SUPPORTED_AUDIO:
        raise AppError(
            code="UNSUPPORTED_AUDIO_FORMAT",
            message=(
                f"Audio format '{extension or 'unknown'}' is not supported. "
                "Use flac, mp3, mp4, mpeg, mpga, m4a, ogg, wav or webm."
            ),
            status_code=415,
        )
    content_type = (file.content_type or "").split(";")[0].strip().lower()
    if (
        content_type
        and content_type != "application/octet-stream"
        and content_type not in SUPPORTED_AUDIO[extension]
    ):
        raise AppError(
            code="UNSUPPORTED_AUDIO_FORMAT",
            message=f"Audio content type '{content_type}' is not supported for '{extension}' files.",
            status_code=415,
        )
    if language is not None and not LANGUAGE_RE.match(language):
        raise AppError(
            code="INVALID_LANGUAGE",
            message="Language must be a 2-letter ISO-639-1 code, e.g. 'ur' or 'en'.",
            status_code=400,
        )

    audio = await file.read()
    if len(audio) > MAX_AUDIO_BYTES:
        raise AppError(
            code="FILE_TOO_LARGE",
            message="Audio file exceeds the 25 MB limit.",
            status_code=413,
        )
    if not audio:
        raise AppError(
            code="EMPTY_AUDIO_FILE",
            message="The audio file is empty.",
            status_code=400,
        )

    settings = get_settings(request)
    api_key = settings.groq_api_key
    if not api_key:
        raise AppError(
            code="VOICE_NOT_CONFIGURED",
            message="Groq API key is not configured on the server.",
            status_code=503,
        )

    # Bounded retry on Groq 429 only — honour Retry-After, then give up.
    payload: dict | None = None
    for attempt in range(MAX_RETRIES + 1):
        try:
            payload = await _groq_transcribe_once(
                api_key, audio, filename, content_type or "application/octet-stream", language
            )
            break
        except GroqRateLimited as exc:
            if attempt == MAX_RETRIES:
                logger.warning("Groq transcription rate-limited after %d retries", MAX_RETRIES)
                raise AppError(
                    code="RATE_LIMITED",
                    message="Voice transcription is busy right now (rate limit). Try again in a moment.",
                    status_code=429,
                ) from exc
            await asyncio.sleep(exc.retry_after)
        except GroqAuthError as exc:
            # Never log the key or Groq's raw body.
            logger.warning("Groq transcription rejected the server API key")
            raise AppError(
                code="VOICE_CONFIG_ERROR",
                message="Voice transcription is misconfigured on the server.",
                status_code=502,
            ) from exc
        except (GroqUpstreamError, httpx.HTTPError) as exc:
            status = exc.status_code if isinstance(exc, GroqUpstreamError) else "network"
            logger.warning("Groq transcription failed (%s)", status)
            raise AppError(
                code="TRANSCRIPTION_FAILED",
                message="Voice transcription failed. Try again.",
                status_code=502,
            ) from exc

    assert payload is not None  # the loop either sets it or raises
    text = payload.get("text", "")
    result: dict = {
        "text": text,
        "language": payload.get("language") or language,
        "model": GROQ_MODEL,
    }
    if not text.strip():
        result["note"] = "No speech was detected in the audio."
    return result
