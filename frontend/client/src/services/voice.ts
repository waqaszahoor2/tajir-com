// Voice service — matches the HTML EXACTLY (tajir-assistant, §5.7).
//
// STT: Web Speech API ONLY — window.SpeechRecognition ||
// window.webkitSpeechRecognition, lang 'en-PK', interimResults false,
// maxAlternatives 1, continuous false. There is NO Groq, NO Whisper, NO API
// key, NO audio upload, NO fetch anywhere in this design.
//
// TTS / spoken replies: NONE. The assistant never speaks; replies are text
// only, rendered in the conversation panel. Do not add TTS here — that would
// be new work (the v18 Groq TTS approach is NOT in this HTML).
//
// Voice input is Chrome-only in practice: SpeechRecognition is absent or
// fragile in Firefox/Safari. isSupported() lets the UI show the fallback
// message ("Voice input is unavailable in this browser. Type your question
// below.") and focus the chat input instead.
//
// The local keyword reply() mirrors the HTML's reply() branches (§5.8) over
// the demo data. askAssistant() tries POST /api/v1/nlp/command first when the
// backend is reachable and falls back to the local reply — including when the
// NLP router 404s (it is absent on Vercel).

import { DEMO_DATA_SETS } from '../data/demo';
import type { ChatMessage, ShopState } from '../types';
import { dateAgo, money, num } from '../utils/format';
import { ApiError, nlpApi } from './api';

// ------------------------------------------------------- Web Speech API types
// (Not in TS's DOM lib — declare the minimal surface the HTML uses.)
interface SpeechRecognitionResult {
  transcript: string;
}
interface SpeechRecognitionEventLike {
  results: { [index: number]: SpeechRecognitionResult[] } & { length: number };
  error?: string;
}
interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous: boolean;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}
type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

declare global {
  interface Window {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  }
}

export function isSupported(): boolean {
  return Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
}

export type VoiceStatus = (message: string) => void;

let recognition: SpeechRecognitionLike | null = null;

export function stopListening(): void {
  if (recognition) {
    try {
      recognition.abort();
    } catch {
      /* already stopped */
    }
    recognition = null;
  }
}

export function isListening(): boolean {
  return recognition !== null;
}

export interface ListenOptions {
  /** Called with status text (mirrors the HTML's #speech-status updates). */
  onStatus: VoiceStatus;
  /** Called with the transcript when recognition returns a result. */
  onResult: (transcript: string) => void;
}

/**
 * Start/stop listening, mirroring startListening() in the HTML.
 * If already listening, calling again stops it. If the API is absent,
 * reports the HTML's exact unavailable message. Errors map to the HTML's
 * exact strings (not-allowed vs generic). onend with no result reports
 * "No speech detected…".
 */
export function startListening({ onStatus, onResult }: ListenOptions): void {
  if (recognition) {
    stopListening();
    onStatus('');
    return;
  }
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Recognition) {
    onStatus('Voice input is unavailable in this browser. Type your question below.');
    return;
  }
  try {
    const r: SpeechRecognitionLike = new Recognition();
    recognition = r;
    r.lang = 'en-PK';
    r.interimResults = false;
    r.maxAlternatives = 1;
    r.continuous = false;
    onStatus('Listening… Tap the microphone to stop.');
    r.onresult = (e) => {
      if (recognition !== r) return;
      recognition = null;
      onResult(e.results[0][0].transcript);
    };
    r.onerror = (e) => {
      if (recognition !== r) return;
      onStatus(
        e.error === 'not-allowed'
          ? 'Microphone access is off. Allow it in the browser or type below.'
          : "I didn't catch that. Try the microphone again or type below.",
      );
    };
    r.onend = () => {
      if (recognition !== r) return;
      recognition = null;
      onStatus('No speech detected. Try again or type below.');
    };
    r.start();
  } catch {
    recognition = null;
    onStatus('Voice input is unavailable. Type your question below.');
  }
}

// ------------------------------------------------------------- local reply()
// Rule-based keyword matcher over the lowercased question; the FIRST matching
// branch wins — exactly the HTML's reply() decision table (HTML_SPEC §5.8).
// `day` = 30 when the text contains 'month' or '30 days', else 7.
// Returns the same {answer, action, label, val} shape the HTML stored on
// each history entry ({q, a, action, label, val, method}).

export interface LocalReply {
  answer: string;
  action: string;
  label: string;
  val: string | number;
}

export function reply(question: string, shop: ShopState): LocalReply {
  const q = question.trim().toLowerCase();
  const currency = shop.store.currency;
  const day = q.includes('month') || q.includes('30 days') ? 30 : 7;
  const set = DEMO_DATA_SETS[day as 7 | 30 | 90];
  const rev = set.revenue.reduce((a, b) => a + b, 0);
  const net = set.profit.reduce((a, b) => a + b, 0);
  const low = shop.products.filter((p) => p.qty <= p.min);
  const openOrders = shop.orders.filter((o) => o.status !== 'Received');
  const pending = shop.sales.filter((s) => s.status === 'Pending');

  // 1 — Product name / SKU match (or first-two-words prefix longer than 5 chars).
  const words = q.split(/\s+/).filter(Boolean);
  const twoWord = words.slice(0, 2).join(' ');
  const product = shop.products.find(
    (p) =>
      q.includes(p.sku.toLowerCase()) ||
      q.includes(p.name.toLowerCase()) ||
      (twoWord.length > 5 && p.name.toLowerCase().includes(twoWord)),
  );
  if (product) {
    return {
      answer: `${product.name} has ${product.qty} units at the main branch and ${product.back} in reserve. Retail price is ${money(product.price, currency)}.`,
      action: 'stock-adjust',
      label: 'Adjust stock',
      val: product.id,
    };
  }

  // 2 — Reorder / restock / low stock.
  if (/reorder|restock|stock|inventory|refill|running low/.test(q)) {
    if (low.length === 0) {
      return {
        answer: 'All products are above their reorder levels.',
        action: 'go',
        label: 'Open inventory',
        val: 'inventory',
      };
    }
    const lowest = [...low].sort((a, b) => a.qty - b.qty)[0];
    const list = low.map((p) => `${p.name} (${p.qty} left)`).join(', ');
    return {
      answer: `${low.length} products need attention at the main branch. ${list}.`,
      action: 'order-new',
      label: 'Draft a reorder',
      val: lowest.id,
    };
  }

  // 3 — Purchases / deliveries / suppliers.
  if (/purchase|deliver|supplier|incoming|vendor/.test(q)) {
    const worth = openOrders.reduce((a, o) => a + o.qty * o.unit, 0);
    const next = [...openOrders].sort((a, b) => a.due - b.due)[0];
    return {
      answer: next
        ? `${openOrders.length} supplier orders are open, worth ${money(worth, currency)}. The next delivery is due ${dateAgo(-next.due)}.`
        : `${openOrders.length} supplier orders are open, worth ${money(worth, currency)}.`,
      action: 'go',
      label: 'View purchases',
      val: 'purchases',
    };
  }

  // 4 — Unpaid / credit / invoices.
  if (/unpaid|credit|invoice|overdue|owed|balance|dues/.test(q)) {
    const total = pending.reduce((a, s) => a + s.total, 0);
    const detail = pending
      .map((s) => {
        const c = shop.contacts.find((x) => x.id === s.customer);
        return `#INV-${s.id} for ${c ? c.name : 'Walk-in customer'} · ${money(s.total, currency)}`;
      })
      .join('. ');
    return {
      answer: `${pending.length} recent invoices are pending, totaling ${money(total, currency)}. ${detail}.`,
      action: 'unpaid',
      label: 'Review invoices',
      val: '',
    };
  }

  // 5 — Customers / loyalty.
  if (/customer|contact|loyal/.test(q)) {
    const top = [...shop.contacts]
      .filter((c) => c.kind === 'Customer')
      .sort((a, b) => b.points - a.points)[0];
    return {
      answer: `${top.name} leads the customer directory with ${num(top.points)} loyalty points and ${money(top.spent, currency)} in lifetime sales.`,
      action: 'contact-view',
      label: 'Open customer ledger',
      val: top.id,
    };
  }

  // 6 — New sale / POS.
  if (/new sale|open pos|checkout|start sale/.test(q)) {
    return {
      answer: 'The register is ready for your next sale.',
      action: 'go',
      label: 'Open Point of Sale',
      val: 'pos',
    };
  }

  // 7 — Today / yesterday (from the demo dataSets, like summary()).
  if (/today|yesterday/.test(q)) {
    const j = q.includes('yesterday') ? 5 : 6;
    const label = q.includes('yesterday') ? 'Yesterday' : 'Today';
    return {
      answer: `${label} revenue was ${money(set.revenue[j], currency)}, with ${money(set.profit[j], currency)} in net profit.`,
      action: 'go',
      label: 'Sales history',
      val: 'sales',
    };
  }

  // 8 — Sales / profit / revenue / report.
  if (/sales?|profit|revenue|turnover|report|earn|week|growth|orders|loss|expenses|cost/.test(q)) {
    const margin = rev ? ((net / rev) * 100).toFixed(1) : '0';
    return {
      answer: `Over the last ${day} days, revenue reached ${money(rev, currency)} across ${num(set.orders)} orders. Net profit was ${money(net, currency)}, a ${margin}% margin. Sales grew ${set.change[0]}% from the previous period.`,
      action: 'report-ai',
      label: 'View report',
      val: day,
    };
  }

  // 9 — Fallback.
  return {
    answer:
      'I can look up products, summarize sales and profit, or check on deliveries and unpaid invoices. Try "Low stock"',
    action: 'ask',
    label: 'Check low stock',
    val: 'Low stock',
  };
}

export interface AskResult {
  entry: ChatMessage;
  /** True when the answer came from the backend NLP endpoint. */
  fromBackend: boolean;
}

/**
 * Ask the assistant. Tries POST /api/v1/nlp/command first; on any failure —
 * including a 404 (the NLP router is absent on Vercel) — falls back to the
 * local keyword reply() over the demo data. An NLP envelope with ok: false
 * (HTTP 200 by design) also falls back to the local reply.
 *
 * NOTE: the HTML's reply() only ever answered from local demo data; the
 * backend NLP path is the integration seam for Teammate 3's offline
 * rule-based engine. Confirmation/clarification statuses are surfaced as
 * text, not executed — writes need the dedicated forms / confirmed endpoints.
 */
export async function askAssistant(
  question: string,
  shop: ShopState,
  method: 'text' | 'voice' = 'text',
): Promise<AskResult> {
  const local = reply(question, shop);
  const localEntry: ChatMessage = {
    q: question.trim(),
    a: local.answer,
    action: local.action,
    label: local.label,
    val: local.val,
    method,
  };
  try {
    const res = await nlpApi.command(question.trim());
    if (res.ok && res.data) {
      const data = res.data as Record<string, unknown>;
      const status = data.status as string | undefined;
      const result = (data.result ?? {}) as Record<string, unknown>;
      let answer: string;
      if (status === 'accepted' && result.items) {
        const items = result.items as { name: string; sku: string }[];
        answer =
          items.length > 0
            ? `${items.length} products are low on stock: ${items.map((i) => i.name).join(', ')}.`
            : 'No products are low on stock right now.';
      } else if (status === 'accepted' && typeof result.revenue !== 'undefined') {
        answer = `Revenue was ${result.revenue}, with an estimated net profit of ${result.estimated_net_profit} across ${result.sale_count} sales.`;
      } else if (status === 'clarification_required' || status === 'confirmation_required') {
        answer = String(data.message ?? local.answer);
      } else {
        answer = String(data.message ?? local.answer);
      }
      return {
        entry: { ...localEntry, a: answer, action: 'go', label: 'Open assistant', val: 'assistant' },
        fromBackend: true,
      };
    }
    return { entry: localEntry, fromBackend: false };
  } catch (err) {
    // 404 = NLP router not deployed (Vercel); 401 = session expired; 0 =
    // network error. All fall back to the local reply — the assistant must
    // never hard-fail the app because NLP is unavailable.
    if (err instanceof ApiError) {
      return { entry: localEntry, fromBackend: false };
    }
    return { entry: localEntry, fromBackend: false };
  }
}
