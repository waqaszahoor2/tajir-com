/**
 * Session-local shop state — the single source of truth that ties the POS,
 * Sales and Inventory screens together within one browser session.
 *
 * v18 was a single HTML page, so its `cart`, `SL_SALES`, `surfStock` /
 * `STOCKQ` and movement log were globals shared by every view. In the React
 * conversion each screen is its own route, so this module holds that same
 * shared state: live product stock (seeded from the demo data), sales
 * completed through the POS, inventory movements, and the bill / invoice
 * sequences. State is kept in module scope and persisted to sessionStorage,
 * so navigating between /pos, /sales, /inventory and /purchases keeps one
 * consistent picture for the session, and a page reload keeps it too.
 * Nothing here is backend data: sales recorded here are labelled demo/local
 * unless the POS call to POST /api/v1/pos/sales actually succeeded.
 */
import { useMemo, useSyncExternalStore } from 'react';
import { DEMO_PRODUCTS } from '../data/demo';
import type { InventoryMovement, Product, SaleItem } from '../types';

/** One row of the Sales "Recent Sales" table (v18 `SL_SALES` shape). */
export interface SalesRow {
  inv: string;
  time: string;
  customer: string;
  items: number;
  payment: string;
  total: number;
  status: string;
  /** Line detail — present for sales completed through this POS. */
  lines?: SaleItem[];
}

/** A sale completed through the POS in this session. */
export interface SessionSale extends SalesRow {
  /** True only when POST /api/v1/pos/sales actually succeeded. */
  savedToBackend: boolean;
}

/** v18 money formatting (en-IN grouping, e.g. "Rs. 2,450"). */
export function rs0(n: number): string {
  return `Rs. ${Math.round(n).toLocaleString('en-IN')}`;
}

export function rs2(n: number): string {
  return `Rs. ${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** "packs" / "bottles" / "dozen" (v18 `unitWord`). */
export function unitWord(unit: string, n: number): string {
  if (unit === 'dozen') return `${n} dozen`;
  return `${n} ${unit}${n === 1 ? '' : 's'}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Today's date as an ISO day string, e.g. "2026-12-09". */
export function todayIso(d = new Date()): string {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

/** "2026-12-06" -> "06 Dec 2026" (the v18 movement-history display). */
export function formatMoveDate(iso: string): string {
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  const [y, m, d] = parts;
  const month = MONTHS[Number(m) - 1];
  return month ? `${d} ${month} ${y}` : iso;
}

/** Current time the way v18 formats it, e.g. "09:41 AM". */
export function formatSaleTime(d = new Date()): string {
  let hh = d.getHours();
  const mm = d.getMinutes();
  const ap = hh >= 12 ? 'PM' : 'AM';
  hh %= 12;
  if (hh === 0) hh = 12;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')} ${ap}`;
}

const STOCK_KEY = 'smarttajir.session.stock.v1';
const SALES_KEY = 'smarttajir.session.sales.v1';
const MOVES_KEY = 'smarttajir.session.movements.v1';
const SEQ_KEY = 'smarttajir.session.seq.v1';

function readJson<T>(key: string): T | null {
  try {
    const raw = sessionStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full / unavailable — session state still works in memory.
  }
}

function productByKey(key: string): Product | undefined {
  return DEMO_PRODUCTS.find((p) => p.key === key);
}

let stock: Record<string, number> = Object.fromEntries(
  DEMO_PRODUCTS.map((p) => [p.key, p.stock]),
);
const savedStock = readJson<Record<string, number>>(STOCK_KEY);
if (savedStock) {
  for (const p of DEMO_PRODUCTS) {
    if (typeof savedStock[p.key] === 'number') {
      stock[p.key] = Math.max(0, Math.floor(savedStock[p.key]));
    }
  }
}

let sales: SessionSale[] = readJson<SessionSale[]>(SALES_KEY) ?? [];
let movements: InventoryMovement[] = readJson<InventoryMovement[]>(MOVES_KEY) ?? [];
const savedSeq = readJson<{ billNo: number; invSeq: number }>(SEQ_KEY);
let billNo = savedSeq?.billNo ?? 1043;
let invSeq = savedSeq?.invSeq ?? 1046;

let version = 0;
const listeners = new Set<() => void>();

function emit(): void {
  version += 1;
  writeJson(STOCK_KEY, stock);
  writeJson(SALES_KEY, sales);
  writeJson(MOVES_KEY, movements);
  writeJson(SEQ_KEY, { billNo, invSeq });
  listeners.forEach((l) => l());
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export interface SessionSnapshot {
  version: number;
  products: Product[];
  sales: SessionSale[];
  movements: InventoryMovement[];
  billNo: number;
  invSeq: number;
}

/**
 * React hook over the shared session state. Re-renders the screen whenever
 * another screen changes stock, sales or movements.
 */
export function useSessionStore(): SessionSnapshot {
  const v = useSyncExternalStore(subscribe, () => version);
  return useMemo(
    () => ({
      version: v,
      products: getProducts(),
      sales: getSessionSales(),
      movements: getSessionMovements(),
      billNo,
      invSeq,
    }),
    [v],
  );
}

export function getProducts(): Product[] {
  return DEMO_PRODUCTS.map((p) => ({ ...p, stock: stock[p.key] ?? p.stock }));
}

export function getStock(key: string): number {
  const p = productByKey(key);
  return stock[key] ?? p?.stock ?? 0;
}

export function getSessionSales(): SessionSale[] {
  return [...sales];
}

export function getSessionMovements(): InventoryMovement[] {
  return [...movements];
}

export function getBillNo(): number {
  return billNo;
}

export function getInvSeq(): number {
  return invSeq;
}

export interface AdjustmentInput {
  type: InventoryMovement['type'];
  reason: string;
  by: string;
}

/**
 * Adjust one product's on-hand stock by `delta` (negative removes) and
 * record the movement. Stock never goes below zero. Returns the new balance.
 */
export function adjustStock(key: string, delta: number, movement: AdjustmentInput): number {
  const product = productByKey(key);
  if (!product) return 0;
  const next = Math.max(0, (stock[key] ?? product.stock) + delta);
  stock[key] = next;
  movements = [
    {
      date: todayIso(),
      productKey: key,
      productName: product.name,
      type: movement.type,
      qty: delta,
      unit: product.unit,
      reason: movement.reason,
      by: movement.by,
    },
    ...movements,
  ];
  emit();
  return next;
}

export interface RecordSaleInput {
  customer: string;
  payment: string;
  lines: SaleItem[];
  total: number;
  savedToBackend: boolean;
  by: string;
}

/**
 * Record a completed POS sale: assign the next invoice number, prepend it to
 * the session's sales, deduct each line from stock (clamped at zero) and
 * record a "sale" movement per line, then advance the bill number.
 * Returns the recorded sale (for the receipt).
 */
export function recordSale(input: RecordSaleInput): SessionSale {
  const inv = `INV-${invSeq}`;
  invSeq += 1;
  const sale: SessionSale = {
    inv,
    time: formatSaleTime(),
    customer: input.customer,
    items: input.lines.reduce((sum, l) => sum + l.qty, 0),
    payment: input.payment,
    total: Math.round(input.total),
    status: 'Paid',
    lines: input.lines,
    savedToBackend: input.savedToBackend,
  };
  sales = [sale, ...sales];
  for (const line of input.lines) {
    if (!line.productKey) continue;
    const product = productByKey(line.productKey);
    if (!product) continue;
    stock[line.productKey] = Math.max(0, (stock[line.productKey] ?? product.stock) - line.qty);
    movements = [
      {
        date: todayIso(),
        productKey: line.productKey,
        productName: product.name,
        type: 'sale',
        qty: -line.qty,
        unit: product.unit,
        reason: 'POS sale',
        by: input.by,
      },
      ...movements,
    ];
  }
  billNo += 1;
  emit();
  return sale;
}
