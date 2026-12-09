/**
 * API service layer — talks to the real SMART TAJIR FastAPI backend.
 *
 * Base URL: `VITE_API_BASE_URL` (see .env.example). Empty means same-origin,
 * so the app can be served from the same host as the API. All paths are
 * under `/api/v1`, matching the real client (`frontend/client/src/api.ts`).
 *
 * Auth: session cookie + CSRF token, exactly like the real client —
 * requests use `credentials: 'include'` and non-GET requests send the
 * `X-CSRF-Token` header read from the readable CSRF cookie.
 *
 * ONLY the endpoints below exist — no invented endpoints. When the backend
 * is unreachable, screens fall back to demo data (see src/data/demo.ts)
 * and the UI shows demo mode; see `isApiAvailable`.
 */
import type {
  BackupRow,
  Category,
  Customer,
  Expense,
  InventoryItem,
  Product,
  Sale,
  Settings,
  User,
} from '../types';

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '');
const API_PREFIX = `${API_BASE}/api/v1`;

export class ApiError extends Error {
  status: number;
  kind: 'network' | 'unauthorized' | 'validation' | 'server' | 'unknown';

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.kind =
      status === 0
        ? 'network'
        : status === 401
          ? 'unauthorized'
          : status === 422
            ? 'validation'
            : status >= 500
              ? 'server'
              : 'unknown';
  }
}

/** Read a cookie by name (the CSRF cookie is readable, like the real client). */
function readCookie(name: string): string | null {
  const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}

/** CSRF token for non-GET requests. Tries the common cookie names. */
export function getCsrfToken(): string | null {
  return readCookie('csrf_token') ?? readCookie('csrftoken') ?? readCookie('XSRF-TOKEN');
}

interface RequestOptions {
  body?: unknown;
  signal?: AbortSignal;
}

async function request<T>(path: string, method: 'GET' | 'POST' | 'PUT' | 'DELETE', options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  let body: string | undefined;
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(options.body);
  }
  if (method !== 'GET') {
    const csrf = getCsrfToken();
    if (csrf) headers['X-CSRF-Token'] = csrf;
  }

  let res: Response;
  try {
    res = await fetch(`${API_PREFIX}${path}`, {
      method,
      headers,
      body,
      credentials: 'include',
      signal: options.signal,
    });
  } catch {
    throw new ApiError(0, 'Could not reach the server. Check your connection — demo data is shown instead.');
  }

  if (res.status === 401) {
    throw new ApiError(401, 'Your session has expired. Please sign in again.');
  }
  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      if (typeof data?.detail === 'string') detail = data.detail;
      else if (Array.isArray(data?.detail) && data.detail[0]?.msg) detail = data.detail[0].msg;
    } catch {
      // Keep the generic message.
    }
    throw new ApiError(res.status, detail);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const apiGet = <T,>(path: string, signal?: AbortSignal): Promise<T> =>
  request<T>(path, 'GET', { signal });
export const apiPost = <T,>(path: string, body?: unknown): Promise<T> =>
  request<T>(path, 'POST', { body });
export const apiPut = <T,>(path: string, body?: unknown): Promise<T> =>
  request<T>(path, 'PUT', { body });
export const apiDelete = <T,>(path: string): Promise<T> => request<T>(path, 'DELETE');

/* ---------------- Auth ---------------- */

export interface LoginPayload {
  username: string;
  password: string;
}

export const authApi = {
  login: (payload: LoginPayload): Promise<User> => apiPost<User>('/auth/login', payload),
  logout: (): Promise<void> => apiPost<void>('/auth/logout'),
  me: (): Promise<User> => apiGet<User>('/auth/me'),
  setupOwner: (payload: LoginPayload): Promise<User> =>
    apiPost<User>('/auth/setup-owner', payload),
};

/* ---------------- Catalog / inventory ---------------- */

export const catalogApi = {
  listProducts: (signal?: AbortSignal): Promise<Product[]> =>
    apiGet<Product[]>('/catalog/products', signal),
  listCategories: (signal?: AbortSignal): Promise<Category[]> =>
    apiGet<Category[]>('/catalog/categories', signal),
};

export const inventoryApi = {
  balances: (signal?: AbortSignal): Promise<InventoryItem[]> =>
    apiGet<InventoryItem[]>('/inventory/balances', signal),
};

/* ---------------- POS / sales / customers / expenses ---------------- */

export interface CreateSalePayload {
  items: { productKey?: string; name: string; qty: number; price: number }[];
  pay: string;
  customerKey?: string;
}

export const posApi = {
  createSale: (payload: CreateSalePayload): Promise<Sale> =>
    apiPost<Sale>('/pos/sales', payload),
  listSales: (signal?: AbortSignal): Promise<Sale[]> => apiGet<Sale[]>('/pos/sales', signal),
};

export const customersApi = {
  list: (signal?: AbortSignal): Promise<Customer[]> => apiGet<Customer[]>('/customers', signal),
};

export const expensesApi = {
  list: (signal?: AbortSignal): Promise<Expense[]> => apiGet<Expense[]>('/expenses', signal),
  create: (payload: Omit<Expense, 'id'>): Promise<Expense> =>
    apiPost<Expense>('/expenses', payload),
};

/* ---------------- Reports / settings / backups / NLP ---------------- */

export interface SalesReport {
  period: string;
  total: number;
  orders: number;
  [key: string]: unknown;
}

export const reportsApi = {
  sales: (period: string, signal?: AbortSignal): Promise<SalesReport> =>
    apiGet<SalesReport>(`/reports/sales/${encodeURIComponent(period)}`, signal),
};

export const settingsApi = {
  get: (signal?: AbortSignal): Promise<Settings> => apiGet<Settings>('/settings', signal),
  save: (payload: Partial<Settings>): Promise<Settings> =>
    apiPut<Settings>('/settings', payload),
};

export const backupsApi = {
  list: (signal?: AbortSignal): Promise<BackupRow[]> => apiGet<BackupRow[]>('/backups', signal),
};

export interface NlpCommandResult {
  reply: string;
  action?: string;
  [key: string]: unknown;
}

export const nlpApi = {
  command: (text: string): Promise<NlpCommandResult> =>
    apiPost<NlpCommandResult>('/nlp/command', { text }),
};

/**
 * Probe for backend availability. GET /api/v1/health; returns true only on
 * a 2xx response. Screens use this to decide whether to show live data or
 * demo mode. A failed probe is NOT an error — it just means demo mode.
 */
export async function isApiAvailable(timeoutMs = 3000): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${API_PREFIX}/health`, {
      credentials: 'include',
      signal: controller.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
