/**
 * Shared TypeScript types for SMART TAJIR.
 *
 * Field names follow the v18 HTML (`PROD`, `CT_CATS`, `CUST`, `SL_SALES`,
 * `EXLIST`, `BK_ROWS`, …) and the real FastAPI client's /api/v1 contract
 * where it exists. Demo-only fields are marked as such.
 */

export type ProductStatus = 'Active' | 'Inactive';
/** Derived stock state — see `getProductStatus` in src/data/demo.ts. */
export type StockStatus = 'instock' | 'low' | 'critical' | 'out';

export interface Product {
  /** Stable key used across the app, e.g. "surf", "sugar". */
  key: string;
  name: string;
  sku: string;
  cat: string;
  barcode: string;
  unit: string;
  /** Selling price in PKR. */
  price: number;
  stock: number;
  /** Reorder minimum. */
  min: number;
  status: ProductStatus;
  /** Units sold per day, Mon–Sun (demo data from v18). */
  weekly: number[];
}

export interface CategoryProduct {
  name: string;
  sku: string;
  /** Display stock, e.g. "6 packs" (v18 CT_CATS keeps this as text). */
  stock: string;
  price: string;
  status: string;
  cls: 'ok' | 'low' | 'crit';
}

export interface Category {
  name: string;
  /** Product count shown in v18 (demo aggregate — does not sum from demo products). */
  count: number;
  badge: string;
  icon: string;
  stockValue: string;
  lowStock: number;
  updated: string;
  products: CategoryProduct[];
}

export interface Customer {
  key: string;
  name: string;
  ref: string;
  phone: string;
  orders: number;
  spent: number;
  last: string;
}

/** One receipt in a customer's purchase history (v18 `CUST[key].history`). */
export interface CustomerHistoryEntry {
  id: string;
  date: string;
  /** 'dec' | 'nov' — the v18 month filter value. */
  month: string;
  items: number;
  pay: string;
  total: number;
  /** [line label, amount] — a null amount takes the balancing remainder (v18 receipt logic). */
  lines: [string, number | null][];
}

/** A customer with their purchase history (demo data only — no history endpoint exists). */
export interface CustomerWithHistory extends Customer {
  history: CustomerHistoryEntry[];
}

export interface SaleItem {
  productKey?: string;
  name: string;
  qty: number;
  price: number | null;
}

export interface Sale {
  id: string;
  date: string;
  items: number;
  pay: 'Cash' | 'Card' | 'Digital' | 'UPI' | string;
  total: number;
  lines: SaleItem[];
  customerKey?: string;
}

export interface Expense {
  id: string;
  /** Display date, e.g. "06 Dec 2026" (v18 `EXLIST.date`). */
  date: string;
  /** ISO date used by the form's date input (v18 `EXLIST.iso`). */
  iso?: string;
  category: string;
  note: string;
  amount: number;
  by?: string;
}

export interface InventoryItem {
  key: string;
  name: string;
  sku: string;
  unit: string;
  min: number;
  onHand: number;
}

export interface InventoryMovement {
  date: string;
  productKey: string;
  productName: string;
  type: 'sale' | 'receiving' | 'correction' | 'adjustment';
  qty: number;
  unit: string;
  reason: string;
  by: string;
}

export interface Supplier {
  key: string;
  name: string;
  ref: string;
  contact: string;
  status: 'Active' | 'Inactive';
}

export interface PurchaseOrderLine {
  key: string;
  name: string;
  qty: number;
  rate: number;
}

export interface Purchase {
  id: string;
  date: string;
  supplierKey: string;
  supplierName: string;
  status: 'pending' | 'approved' | 'received' | 'rejected';
  lines: PurchaseOrderLine[];
  total: number;
}

export type UserRole = 'owner' | 'manager' | 'cashier';

export interface User {
  id?: string | number;
  username: string;
  name?: string;
  role?: UserRole;
  email?: string;
}

export interface Settings {
  storeName: string;
  storeCity: string;
  storeAddress: string;
  /** 'English' | 'Urdu' — drives the Whisper language hint. */
  language: 'English' | 'Urdu';
  currency: string;
  lowStockAlerts: boolean;
  [key: string]: unknown;
}

export type VoiceState =
  | 'Idle'
  | 'Listening'
  | 'Processing'
  | 'Recognized'
  | 'Clarification'
  | 'Confirmation'
  | 'Executing'
  | 'Completed'
  | 'Failed';

export interface Toast {
  id: number;
  message: string;
}

export interface DashboardAggregates {
  /** DEMO aggregates from v18 — they do NOT sum from the demo products. */
  todaysSales: number;
  todaysSalesDeltaPct: number;
  totalRevenue: number;
  totalRevenueDeltaPct: number;
  totalProducts: number;
  lowStockAlerts: number;
  pendingPurchases: number;
  netProfit: number;
  /** Voice answers (v18 ndHandleVoiceCommand). */
  lowStockCount: number;
  outOfStockCount: number;
  cookingOilWeeklySold: number;
}

export interface BackupRow {
  id: string;
  /** Display timestamp, e.g. "06 Dec 2026 · 11:15" (v18 `BK_ROWS.ts`). */
  date: string;
  size: string;
  type: string;
  status: string;
  /** v18 `BK_ROWS` fields (demo data / live rows that carry them). */
  local?: string;
  drive?: string;
  hash?: string;
  /** Short "06 Dec, 11:15" form used by the Last Backup KPI. */
  kpi?: string;
}

/** One week of daily figures driving the Reports screen (v18 `RP_DATA`). */
export interface WeeklyReportDataset {
  dates: string[];
  rev: number[];
  cogs: number[];
  exp: number[];
}
