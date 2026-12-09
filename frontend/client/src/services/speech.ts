// Speech-to-text service — Groq Whisper (whisper-large-v3-turbo) via the
// backend endpoint POST /api/v1/voice/transcribe (services/api.ts voiceApi).
//
// The Groq API key lives ONLY on the server (GROQ_API_KEY env var); there
// is NO key, NO audio upload to Groq, and NO fetch to api.groq.com anywhere
// in this file. The browser records audio with MediaRecorder (or the user
// picks an audio file) and posts it to the same-origin backend, which
// forwards it to Groq and returns the transcript in the spoken language.
//
// Language: the backend gets an ISO-639-1 hint from groqLanguage() — 'ur'
// when the Settings language is Urdu, 'en' when it is English, undefined
// (auto-detect) when the setting cannot be read. Roman Urdu has no ISO code;
// 'ur' is the closest match, the same choice voice.ts makes with 'ur-PK'
// for Web Speech.
//
// Recording is capped at 120 seconds (well under the 25 MB free-tier cap
// for Opus audio) and stops automatically at the cap. Web Speech
// (services/voice.ts) remains the fallback when the server route is
// unavailable — AssistantPage decides that, not this module.

import { ApiError, voiceApi } from './api';

/** 25 MB — Groq free-tier cap (docs: "Max File Size: 25 MB (free tier)"). */
export const MAX_AUDIO_BYTES = 25 * 1024 * 1024;
/** 120 seconds — a single recording stops automatically at this cap. */
export const MAX_RECORDING_MS = 120_000;

export const SUPPORTED_AUDIO_EXTENSIONS = [
  '.flac',
  '.mp3',
  '.mp4',
  '.mpeg',
  '.mpga',
  '.m4a',
  '.ogg',
  '.wav',
  '.webm',
] as const;

/** MIME types Groq accepts, by extension (docs list). */
const MIME_BY_EXTENSION: Record<string, string[]> = {
  '.flac': ['audio/flac', 'audio/x-flac'],
  '.mp3': ['audio/mpeg', 'audio/mp3'],
  '.mp4': ['audio/mp4', 'video/mp4'],
  '.mpeg': ['audio/mpeg'],
  '.mpga': ['audio/mpeg'],
  '.m4a': ['audio/mp4', 'audio/x-m4a'],
  '.ogg': ['audio/ogg', 'application/ogg', 'video/ogg'],
  '.wav': ['audio/wav', 'audio/x-wav', 'audio/vnd.wave', 'audio/wave'],
  '.webm': ['audio/webm', 'video/webm'],
};

const ALL_SUPPORTED_MIME = new Set(Object.values(MIME_BY_EXTENSION).flat());

export interface TranscriptionResult {
  text: string;
  language: string | null;
  model: string;
  note?: string;
}

/**
 * ISO-639-1 hint for Groq from the user's Settings language
 * (localStorage 'smart-tajir.prefs.v1'): 'ur' when the setting is Urdu,
 * 'en' when it is English, undefined (auto-detect) when the setting cannot
 * be read. Mirrors the language choice voice.ts makes for Web Speech.
 */
export function groqLanguage(): string | undefined {
  try {
    const raw = localStorage.getItem('smart-tajir.prefs.v1');
    if (raw) {
      const prefs = JSON.parse(raw) as { language?: string };
      if (prefs.language === 'Urdu') return 'ur';
      if (prefs.language === 'English') return 'en';
    }
  } catch {
    /* fall through to auto-detect */
  }
  return undefined;
}

// ------------------------------------------------------------ MediaRecorder

export type RecordingErrorCode = 'mic-denied' | 'no-mic' | 'unsupported' | 'failed';

export interface RecordingError {
  code: RecordingErrorCode;
  message: string;
}

export interface RecordCallbacks {
  /** Called with status text (mirrors the #speech-status updates). */
  onStatus: (message: string) => void;
  /** Called with the recorded audio when recording stops. */
  onResult: (blob: Blob) => void;
  /** Called when recording cannot start (permission, no mic, no support). */
  onError: (err: RecordingError) => void;
}

let recorder: MediaRecorder | null = null;
let recordStream: MediaStream | null = null;
let recordStarting = false;
let elapsedTimer: number | undefined;
let capTimer: number | undefined;

export function isRecording(): boolean {
  return recorder !== null || recordStarting;
}

function clearRecordTimers(): void {
  if (elapsedTimer !== undefined) {
    window.clearInterval(elapsedTimer);
    elapsedTimer = undefined;
  }
  if (capTimer !== undefined) {
    window.clearTimeout(capTimer);
    capTimer = undefined;
  }
}

function stopRecordTracks(): void {
  if (recordStream) {
    recordStream.getTracks().forEach((t) => t.stop());
    recordStream = null;
  }
}

/** Preferred recording container: webm/Opus, which Groq accepts. */
function pickMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  for (const t of [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ]) {
    try {
      if (MediaRecorder.isTypeSupported(t)) return t;
    } catch {
      /* try the next one */
    }
  }
  return '';
}

/**
 * Start recording. onResult fires with the audio Blob when recording stops
 * (stopRecording(), or automatically at the 120-second cap). While
 * recording, onStatus is updated once a second with the elapsed time.
 * If already recording (or starting), this is a no-op.
 */
export function startRecording({ onStatus, onResult, onError }: RecordCallbacks): void {
  if (recorder || recordStarting) return;
  if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    onError({
      code: 'unsupported',
      message: 'Voice recording is unavailable in this browser. Type your question below.',
    });
    return;
  }
  recordStarting = true;
  navigator.mediaDevices
    .getUserMedia({ audio: true })
    .then((stream) => {
      recordStarting = false;
      const mimeType = pickMimeType();
      const rec = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      const chunks: Blob[] = [];
      const startedAt = Date.now();
      recordStream = stream;
      recorder = rec;
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      rec.onstop = () => {
        clearRecordTimers();
        stopRecordTracks();
        recorder = null;
        onResult(new Blob(chunks, { type: rec.mimeType || 'audio/webm' }));
      };
      rec.onerror = () => {
        clearRecordTimers();
        stopRecordTracks();
        recorder = null;
        onError({ code: 'failed', message: 'Recording failed. Try again or type below.' });
      };
      rec.start(250);
      onStatus('Recording… Tap the microphone to stop.');
      elapsedTimer = window.setInterval(() => {
        const s = Math.floor((Date.now() - startedAt) / 1000);
        onStatus(
          `Recording… ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} — tap the microphone to stop.`,
        );
      }, 1000);
      capTimer = window.setTimeout(() => {
        if (recorder === rec) {
          onStatus('Recording stopped at the 2-minute limit — transcribing…');
          rec.stop();
        }
      }, MAX_RECORDING_MS);
    })
    .catch((err: unknown) => {
      recordStarting = false;
      const name = (err as { name?: string } | null)?.name;
      if (name === 'NotAllowedError' || name === 'SecurityError') {
        onError({
          code: 'mic-denied',
          message: 'Microphone access is off. Allow it in the browser or type below.',
        });
      } else if (name === 'NotFoundError' || name === 'OverconstrainedError') {
        onError({
          code: 'no-mic',
          message: 'No microphone was found. Type your question below.',
        });
      } else {
        onError({
          code: 'failed',
          message: 'Voice recording is unavailable. Type your question below.',
        });
      }
    });
}

/** Stop the current recording; onResult fires with the audio Blob. */
export function stopRecording(): void {
  if (recorder && recorder.state !== 'inactive') recorder.stop();
}

/**
 * Cancel the current recording without producing a result (page unmount,
 * new chat). The microphone tracks are released.
 */
export function cancelRecording(): void {
  clearRecordTimers();
  if (recorder) {
    const rec = recorder;
    recorder = null;
    try {
      rec.onstop = null;
      if (rec.state !== 'inactive') rec.stop();
    } catch {
      /* already stopped */
    }
  }
  stopRecordTracks();
  recordStarting = false;
}

// -------------------------------------------------------------- transcription

function extensionOf(filename: string): string {
  const dot = filename.lastIndexOf('.');
  return dot >= 0 ? filename.slice(dot).toLowerCase() : '';
}

function defaultFilename(mimeType: string): string {
  const base = (mimeType || '').split(';')[0].trim().toLowerCase();
  if (base === 'audio/mp4') return 'recording.m4a';
  if (base === 'audio/ogg' || base === 'video/ogg') return 'recording.ogg';
  if (base === 'audio/wav' || base === 'audio/x-wav') return 'recording.wav';
  return 'recording.webm';
}

/**
 * Transcribe a recorded audio Blob (or any Blob) via the backend. The
 * filename is derived from the blob's MIME type so the server can validate
 * the format. Throws ApiError on validation / server / network failure —
 * the caller maps the code to a status message.
 */
export async function transcribeAudio(
  blob: Blob,
  language?: string,
  filename?: string,
): Promise<TranscriptionResult> {
  if (blob.size === 0) {
    throw new ApiError(
      400,
      'EMPTY_AUDIO',
      'The recording is empty. Try again or type below.',
    );
  }
  if (blob.size > MAX_AUDIO_BYTES) {
    throw new ApiError(
      413,
      'FILE_TOO_LARGE',
      'That recording is over the 25 MB limit. Record a shorter clip or upload a smaller file.',
    );
  }
  const name = filename ?? defaultFilename(blob.type);
  const form = new FormData();
  form.append('file', blob, name);
  if (language) form.append('language', language);
  return voiceApi.transcribe(form);
}

/**
 * Transcribe a user-chosen audio file. Validates the extension, MIME type
 * and size client-side first (the server re-validates); then transcribes
 * exactly like a recording.
 */
export async function transcribeFile(
  file: File,
  language?: string,
): Promise<TranscriptionResult> {
  const ext = extensionOf(file.name);
  if (!(SUPPORTED_AUDIO_EXTENSIONS as readonly string[]).includes(ext)) {
    throw new ApiError(
      415,
      'UNSUPPORTED_AUDIO_FORMAT',
      `".${ext.replace(/^\./, '')}" audio is not supported. Use flac, mp3, mp4, mpeg, mpga, m4a, ogg, wav or webm.`,
    );
  }
  const baseType = (file.type || '').split(';')[0].trim().toLowerCase();
  if (
    baseType &&
    baseType !== 'application/octet-stream' &&
    !ALL_SUPPORTED_MIME.has(baseType)
  ) {
    throw new ApiError(
      415,
      'UNSUPPORTED_AUDIO_FORMAT',
      'That file does not look like supported audio. Use flac, mp3, mp4, mpeg, mpga, m4a, ogg, wav or webm.',
    );
  }
  return transcribeAudio(file, language, file.name);
}
