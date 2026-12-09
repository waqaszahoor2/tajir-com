"""Tests for POST /api/v1/voice/transcribe (Groq Whisper STT).

All Groq calls are mocked — no real network, no real API key. The tests
exercise the router's own behaviour: validation, the missing-key 503,
bounded retry on Groq 429, and the error mapping to the repo's
``{error: {code, message, details}}`` envelope.

Conventions follow backend/tests/test_catalog.py: each test builds its own
Settings + TestClient, creates the owner with POST /auth/setup-owner, and
sends the CSRF token in the X-CSRF-Token header (the TestClient keeps the
session cookie set by setup-owner).
"""

from unittest.mock import AsyncMock

import pytest
from fastapi.testclient import TestClient

from app.api.v1 import voice
from app.api.v1.voice import GroqAuthError, GroqRateLimited, GroqUpstreamError
from app.core.config import Settings
from app.db.database import Database
from app.main import create_app
from app.models import Base

WAV = ("command.wav", b"fake-audio-bytes", "audio/wav")


def prepare_settings(tmp_path, name: str, groq_api_key: str | None = "gsk_test") -> Settings:
    settings = Settings(
        app_env="test",
        test_database_path=tmp_path / name,
        groq_api_key=groq_api_key,
    )
    database = Database(settings)
    database.initialize()
    Base.metadata.create_all(database.engine)
    database.dispose()
    return settings


def setup_owner(client: TestClient) -> str:
    response = client.post(
        "/api/v1/auth/setup-owner",
        json={"username": "owner", "password": "strong-owner-password"},
    )
    assert response.status_code == 200
    return response.json()["csrf_token"]


def post_audio(client: TestClient, csrf: str, files=None, data=None):
    return client.post(
        "/api/v1/voice/transcribe",
        files=files if files is not None else {"file": WAV},
        data=data,
        headers={"X-CSRF-Token": csrf},
    )


def test_transcribe_success(tmp_path, monkeypatch) -> None:
    settings = prepare_settings(tmp_path, "voice_ok.db")
    fake = AsyncMock(return_value={"text": "aaj ki sale batao", "language": "ur"})
    monkeypatch.setattr(voice, "_groq_transcribe_once", fake)
    with TestClient(create_app(settings)) as client:
        csrf = setup_owner(client)
        response = post_audio(client, csrf, data={"language": "ur"})
    assert response.status_code == 200
    body = response.json()
    assert body["text"] == "aaj ki sale batao"
    assert body["language"] == "ur"
    assert body["model"] == "whisper-large-v3-turbo"
    assert "note" not in body
    assert fake.await_count == 1
    # The requested language is forwarded to Groq.
    assert fake.await_args.args[4] == "ur"


def test_transcribe_empty_text_returns_note_not_error(tmp_path, monkeypatch) -> None:
    settings = prepare_settings(tmp_path, "voice_empty.db")
    monkeypatch.setattr(
        voice, "_groq_transcribe_once", AsyncMock(return_value={"text": "", "language": "en"})
    )
    with TestClient(create_app(settings)) as client:
        csrf = setup_owner(client)
        response = post_audio(client, csrf)
    assert response.status_code == 200
    body = response.json()
    assert body["text"] == ""
    assert body["note"] == "No speech was detected in the audio."


def test_missing_key_returns_503(tmp_path) -> None:
    settings = prepare_settings(tmp_path, "voice_nokey.db", groq_api_key=None)
    with TestClient(create_app(settings)) as client:
        csrf = setup_owner(client)
        response = post_audio(client, csrf)
    assert response.status_code == 503
    assert response.json()["error"]["code"] == "VOICE_NOT_CONFIGURED"


def test_unsupported_format_returns_415(tmp_path) -> None:
    settings = prepare_settings(tmp_path, "voice_fmt.db")
    with TestClient(create_app(settings)) as client:
        csrf = setup_owner(client)
        response = post_audio(
            client, csrf, files={"file": ("notes.txt", b"hello", "text/plain")}
        )
    assert response.status_code == 415
    assert response.json()["error"]["code"] == "UNSUPPORTED_AUDIO_FORMAT"


def test_oversized_returns_413(tmp_path, monkeypatch) -> None:
    settings = prepare_settings(tmp_path, "voice_big.db")
    monkeypatch.setattr(voice, "MAX_AUDIO_BYTES", 10)
    with TestClient(create_app(settings)) as client:
        csrf = setup_owner(client)
        response = post_audio(
            client, csrf, files={"file": ("a.wav", b"0123456789A", "audio/wav")}
        )
    assert response.status_code == 413
    assert response.json()["error"]["code"] == "FILE_TOO_LARGE"


def test_invalid_language_returns_400(tmp_path) -> None:
    settings = prepare_settings(tmp_path, "voice_lang.db")
    with TestClient(create_app(settings)) as client:
        csrf = setup_owner(client)
        response = post_audio(client, csrf, data={"language": "eng"})
    assert response.status_code == 400
    assert response.json()["error"]["code"] == "INVALID_LANGUAGE"


def test_missing_file_returns_422(tmp_path) -> None:
    settings = prepare_settings(tmp_path, "voice_nofile.db")
    with TestClient(create_app(settings)) as client:
        csrf = setup_owner(client)
        response = client.post(
            "/api/v1/voice/transcribe", headers={"X-CSRF-Token": csrf}
        )
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"


def test_groq_rate_limit_retries_then_429(tmp_path, monkeypatch) -> None:
    settings = prepare_settings(tmp_path, "voice_429.db")
    fake = AsyncMock(side_effect=[GroqRateLimited(0)] * 3)
    monkeypatch.setattr(voice, "_groq_transcribe_once", fake)
    with TestClient(create_app(settings)) as client:
        csrf = setup_owner(client)
        response = post_audio(client, csrf)
    assert response.status_code == 429
    assert response.json()["error"]["code"] == "RATE_LIMITED"
    # Initial attempt + 2 bounded retries, then give up.
    assert fake.await_count == 3


def test_groq_rate_limit_retry_then_success(tmp_path, monkeypatch) -> None:
    settings = prepare_settings(tmp_path, "voice_retry.db")
    fake = AsyncMock(
        side_effect=[
            GroqRateLimited(0),
            {"text": "low stock", "language": "en"},
        ]
    )
    monkeypatch.setattr(voice, "_groq_transcribe_once", fake)
    with TestClient(create_app(settings)) as client:
        csrf = setup_owner(client)
        response = post_audio(client, csrf)
    assert response.status_code == 200
    assert response.json()["text"] == "low stock"
    assert fake.await_count == 2


def test_groq_server_error_returns_502(tmp_path, monkeypatch) -> None:
    settings = prepare_settings(tmp_path, "voice_500.db")
    monkeypatch.setattr(
        voice, "_groq_transcribe_once", AsyncMock(side_effect=GroqUpstreamError(500))
    )
    with TestClient(create_app(settings)) as client:
        csrf = setup_owner(client)
        response = post_audio(client, csrf)
    assert response.status_code == 502
    assert response.json()["error"]["code"] == "TRANSCRIPTION_FAILED"


def test_groq_auth_error_returns_502_without_leaking_key(tmp_path, monkeypatch) -> None:
    settings = prepare_settings(tmp_path, "voice_badkey.db")
    monkeypatch.setattr(
        voice, "_groq_transcribe_once", AsyncMock(side_effect=GroqAuthError())
    )
    with TestClient(create_app(settings)) as client:
        csrf = setup_owner(client)
        response = post_audio(client, csrf)
    assert response.status_code == 502
    body = response.json()
    assert body["error"]["code"] == "VOICE_CONFIG_ERROR"
    assert "gsk_test" not in response.text


def test_unauthenticated_returns_403(tmp_path) -> None:
    # Unauthenticated POSTs are rejected by the CSRF check (403
    # CSRF_VALIDATION_FAILED) before auth runs — the same as the existing
    # NLP command endpoint. The endpoint is still closed to anonymous users.
    settings = prepare_settings(tmp_path, "voice_anon.db")
    with TestClient(create_app(settings)) as client:
        response = client.post("/api/v1/voice/transcribe", files={"file": WAV})
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "CSRF_VALIDATION_FAILED"


def test_max_audio_bytes_is_the_free_tier_cap() -> None:
    assert voice.MAX_AUDIO_BYTES == 25 * 1024 * 1024
