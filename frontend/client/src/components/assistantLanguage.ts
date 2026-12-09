/**
 * Assistant language preference — the Settings select (#stLangSel).
 *
 * The voice service (`src/services/voice.ts` `languageHint`) reads this
 * value for its Whisper language hint: 'Ur' for Urdu, 'en' for English,
 * '' (auto) for Roman Urdu. It is persisted in localStorage so the mic
 * (owned by MainLayout) can read it even though the select lives on the
 * Settings screen. MainLayout wiring: pass
 * `languageHint: languageHint(readAssistantLanguage())` to `useVoice`.
 */
import { languageHint } from '../services/voice';

export type AssistantLanguage = 'English' | 'Urdu' | 'Roman Urdu';

export const ASSISTANT_LANGUAGE_STORAGE_KEY = 'smartTajirLang';

/** v18 default: Roman Urdu selected. */
export const DEFAULT_ASSISTANT_LANGUAGE: AssistantLanguage = 'Roman Urdu';

const VALID: AssistantLanguage[] = ['English', 'Urdu', 'Roman Urdu'];

export function readAssistantLanguage(): AssistantLanguage {
  try {
    const raw = localStorage.getItem(ASSISTANT_LANGUAGE_STORAGE_KEY);
    if (raw && (VALID as string[]).includes(raw)) return raw as AssistantLanguage;
  } catch {
    // Storage unavailable — fall through to the default.
  }
  return DEFAULT_ASSISTANT_LANGUAGE;
}

export function saveAssistantLanguage(language: AssistantLanguage): void {
  try {
    localStorage.setItem(ASSISTANT_LANGUAGE_STORAGE_KEY, language);
  } catch {
    // Storage unavailable — the preference simply won't persist.
  }
}

/** Whisper language hint for the stored preference ('ur' | 'en' | ''). */
export function readAssistantLanguageHint(): string {
  return languageHint(readAssistantLanguage());
}
