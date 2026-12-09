/**
 * Voice service — Groq Whisper STT + Groq Orpheus TTS, ported from
 * FYP-polished-v18.html (script 2, `ndTranscribe` / `ndSpeak` /
 * `ndHandleVoiceCommand` / `ndFindProd`).
 *
 * The Groq API key comes ONLY from localStorage key 'ndVoiceKey' — it is
 * never hardcoded, never in code, and never sent anywhere except api.groq.com.
 * The user enters it in the app's Voice API key box (Settings / mic modal);
 * v18 validates it starts with 'gsk_' before saving.
 *
 * Spoken replies are English. Whisper handles Urdu / Roman Urdu input; the
 * language hint comes from the Settings language ('ur' for Urdu, 'en' for
 * English, '' = auto).
 */
import { DEMO_DASHBOARD, DEMO_PRODUCTS, findProductByWords } from '../data/demo';
import type { Product } from '../types';

export const VOICE_KEY_STORAGE_KEY = 'ndVoiceKey';
export const GROQ_STT_URL = 'https://api.groq.com/openai/v1/audio/transcriptions';
export const GROQ_TTS_URL = 'https://api.groq.com/openai/v1/audio/speech';
export const GROQ_STT_MODEL = 'whisper-large-v3-turbo';
export const GROQ_TTS_MODEL = 'canopylabs/orpheus-v1-english';
export const GROQ_TTS_VOICE = 'autumn';

export type VoiceErrorKind = 'no-key' | 'unauthorized' | 'network' | 'empty' | 'unsupported' | 'blocked' | 'failed';

export class VoiceError extends Error {
  kind: VoiceErrorKind;

  constructor(kind: VoiceErrorKind, message: string) {
    super(message);
    this.name = 'VoiceError';
    this.kind = kind;
  }
}

export type VoiceResult<T> = { ok: true; value: T } | { ok: false; error: VoiceError };

/* ---------------- API key (localStorage only) ---------------- */

export function getVoiceKey(): string {
  try {
    return (localStorage.getItem(VOICE_KEY_STORAGE_KEY) ?? '').trim();
  } catch {
    return '';
  }
}

export function hasVoiceKey(): boolean {
  return getVoiceKey().length > 0;
}

/** v18 validation: a Groq key must start with 'gsk_'. Returns an error string or null. */
export function validateVoiceKey(key: string): string | null {
  const v = key.trim();
  if (!v || !v.startsWith('gsk_')) return 'Enter a key starting with “gsk_”.';
  return null;
}

export function setVoiceKey(key: string): void {
  try {
    if (key.trim()) localStorage.setItem(VOICE_KEY_STORAGE_KEY, key.trim());
    else localStorage.removeItem(VOICE_KEY_STORAGE_KEY);
  } catch {
    // Storage unavailable (private mode) — key simply won't persist.
  }
}

export function clearVoiceKey(): void {
  try {
    localStorage.removeItem(VOICE_KEY_STORAGE_KEY);
  } catch {
    // Ignore.
  }
}

/** Language hint for Whisper, from the Settings language. */
export function languageHint(language: 'English' | 'Urdu' | string): string {
  if (language === 'Urdu') return 'ur';
  if (language === 'English') return 'en';
  return '';
}

/* ---------------- STT (Groq Whisper) ---------------- */

export async function transcribeAudio(
  blob: Blob,
  languageHintValue = '',
): Promise<VoiceResult<string>> {
  const key = getVoiceKey();
  if (!key) {
    return { ok: false, error: new VoiceError('no-key', 'Add your Groq API key to use the voice assistant.') };
  }
  const form = new FormData();
  form.append('file', blob, 'voice.webm');
  form.append('model', GROQ_STT_MODEL);
  if (languageHintValue) form.append('language', languageHintValue);

  let res: Response;
  try {
    res = await fetch(GROQ_STT_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}` },
      body: form,
    });
  } catch {
    return { ok: false, error: new VoiceError('network', 'Could not reach the voice service. Check your connection and try again.') };
  }
  if (res.status === 401) {
    return { ok: false, error: new VoiceError('unauthorized', 'That API key was rejected. Check the key and save it again.') };
  }
  if (!res.ok) {
    return { ok: false, error: new VoiceError('failed', `Could not hear that (${res.status}).`) };
  }
  const data = (await res.json()) as { text?: string };
  const text = (data.text ?? '').trim();
  if (!text) {
    return { ok: false, error: new VoiceError('empty', 'I could not make out any words. Please try again.') };
  }
  return { ok: true, value: text };
}

/* ---------------- TTS (Groq Orpheus) ---------------- */

/**
 * Speak English text via Orpheus TTS and play it. Returns a stop function.
 * The caller owns the returned audio element's lifecycle; call stop() to
 * interrupt (v18 `ndStopSpeak`).
 */
export async function speakText(text: string): Promise<VoiceResult<{ stop: () => void }>> {
  const key = getVoiceKey();
  if (!key) {
    return { ok: false, error: new VoiceError('no-key', 'Add your Groq API key to use the voice assistant.') };
  }
  let res: Response;
  try {
    res = await fetch(GROQ_TTS_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: GROQ_TTS_MODEL,
        input: text,
        voice: GROQ_TTS_VOICE,
        response_format: 'wav',
      }),
    });
  } catch {
    return { ok: false, error: new VoiceError('network', 'Could not reach the voice service.') };
  }
  if (res.status === 401) {
    return { ok: false, error: new VoiceError('unauthorized', 'That API key was rejected. Check the key and save it again.') };
  }
  if (!res.ok) {
    return { ok: false, error: new VoiceError('failed', `Voice reply failed (${res.status}).`) };
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const audio = new Audio(url);
  audio.addEventListener('ended', () => URL.revokeObjectURL(url), { once: true });
  await audio.play();
  return {
    ok: true,
    value: {
      stop: () => {
        audio.pause();
        URL.revokeObjectURL(url);
      },
    },
  };
}

/* ---------------- Command answers (ported from v18 ndHandleVoiceCommand) ---------------- */

export function productReply(product: Product, stockOverride?: number): string {
  const stock = stockOverride ?? product.stock;
  const state = stock <= 0 ? 'out of stock' : stock < product.min ? 'low stock' : 'in stock';
  return `${product.name} costs Rs. ${product.price.toLocaleString('en-IN')} and ${stock} left in stock — ${state}.`;
}

export interface VoiceCommandOutcome {
  reply: string;
  /** Screen the app should navigate to, if the command implies one. */
  navigateTo?: string;
  /** Whether the low-stock card should be flashed (dashboard only). */
  flashLowStock?: boolean;
}

export function answerVoiceCommand(
  text: string,
  products: Product[] = DEMO_PRODUCTS,
): VoiceCommandOutcome {
  const t = (text ?? '').toLowerCase();
  const product = findProductByWords(t, products);

  if (t.includes('sale')) {
    return {
      reply: `Today's sales are Rs. ${DEMO_DASHBOARD.todaysSales.toLocaleString('en-IN')}, up ${DEMO_DASHBOARD.todaysSalesDeltaPct} percent on yesterday.`,
      navigateTo: '/sales',
    };
  }
  if (t.includes('low') && t.includes('stock')) {
    return {
      reply: `${DEMO_DASHBOARD.lowStockCount} low-stock items and ${DEMO_DASHBOARD.outOfStockCount} out of stock. Surf Excel and Sella Rice are the lowest.`,
      flashLowStock: true,
    };
  }
  const asksPriceOrStock =
    t.includes('price') || t.includes('rate') || t.includes('cost') ||
    t.includes('stock') || t.includes('left') || t.includes('much') ||
    t.includes('many') || t.includes('how');
  if (product && asksPriceOrStock) return { reply: productReply(product) };
  if (t.includes('oil')) {
    const oil = products.find((p) => p.key === 'oil');
    const left = oil ? oil.stock : 34;
    return {
      reply: `Cooking Oil 1 L: ${DEMO_DASHBOARD.cookingOilWeeklySold} sold this week, ${left} left in stock — selling fast.`,
    };
  }
  if (product) return { reply: productReply(product) };
  return {
    reply: "Sorry, I did not catch that. Try 'show today's sales', 'find low stock', or ask the price of a product.",
  };
}
