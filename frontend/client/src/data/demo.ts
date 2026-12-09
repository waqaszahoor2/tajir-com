/**
 * DEMO / SEED DATA — ported from FYP-polished-v18.html (`PROD`, `CT_CATS`,
 * dashboard KPI cards, `ndHandleVoiceCommand` answers).
 *
 * Everything in this file is DEMO data for the offline prototype. It is NOT
 * live backend data and must never be presented as such. When the real API
 * is reachable (see src/services/api.ts `isApiAvailable`), screens should
 * prefer API data and fall back to this only in demo mode.
 */
import type {
  BackupRow,
  Category,
  CustomerWithHistory,
  DashboardAggregates,
  Expense,
  Product,
  StockStatus,
  WeeklyReportDataset,
} from '../types';

/** The 15 products from v18 `PROD` (exact name/sku/cat/barcode/unit/price/stock/min/status/weekly). */
export const DEMO_PRODUCTS: Product[] = [
  { key: 'surf', name: 'Surf Excel 1 kg', sku: 'HH-2001', cat: 'Household', barcode: '896400002001', unit: 'pack', price: 478, stock: 6, min: 10, status: 'Active', weekly: [2, 3, 2, 4, 3, 2, 2] },
  { key: 'tea', name: 'Tapal Tea 250g', sku: 'GR-1006', cat: 'Groceries', barcode: '896400001006', unit: 'box', price: 318, stock: 42, min: 12, status: 'Active', weekly: [3, 4, 3, 5, 4, 3, 3] },
  { key: 'milk', name: 'Milk 1 L', sku: 'DB-3001', cat: 'Dairy & Eggs', barcode: '896400003001', unit: 'pack', price: 262, stock: 18, min: 24, status: 'Active', weekly: [4, 5, 4, 6, 5, 4, 4] },
  { key: 'sella', name: 'Sella Rice 1 kg', sku: 'GR-1005', cat: 'Groceries', barcode: '896400001005', unit: 'packet', price: 292, stock: 9, min: 15, status: 'Active', weekly: [1, 2, 1, 2, 1, 1, 1] },
  { key: 'lifebuoy', name: 'Lifebuoy Soap', sku: 'PC-4001', cat: 'Personal Care', barcode: '896400004001', unit: 'bar', price: 95, stock: 64, min: 20, status: 'Active', weekly: [2, 3, 3, 4, 3, 2, 3] },
  { key: 'oil', name: 'Cooking Oil 1 L', sku: 'GR-1001', cat: 'Groceries', barcode: '896400001001', unit: 'bottle', price: 540, stock: 34, min: 10, status: 'Active', weekly: [3, 4, 3, 5, 4, 3, 4] },
  { key: 'atta', name: 'Atta 10 kg', sku: 'GR-1002', cat: 'Groceries', barcode: '896400001002', unit: 'bag', price: 1450, stock: 22, min: 8, status: 'Active', weekly: [1, 1, 2, 1, 2, 1, 1] },
  { key: 'sugar', name: 'Sugar 1 kg', sku: 'GR-1003', cat: 'Groceries', barcode: '896400001003', unit: 'packet', price: 165, stock: 5, min: 10, status: 'Active', weekly: [2, 3, 2, 3, 2, 2, 3] },
  { key: 'basmati', name: 'Basmati Rice 5 kg', sku: 'GR-1004', cat: 'Groceries', barcode: '896400001004', unit: 'bag', price: 1850, stock: 12, min: 6, status: 'Active', weekly: [1, 1, 1, 2, 1, 1, 1] },
  { key: 'eggs', name: 'Eggs 12 pcs', sku: 'DB-3002', cat: 'Dairy & Eggs', barcode: '896400003002', unit: 'tray', price: 340, stock: 0, min: 12, status: 'Active', weekly: [5, 6, 5, 7, 6, 5, 5] },
  { key: 'butter', name: 'Butter 250g', sku: 'DB-3003', cat: 'Dairy & Eggs', barcode: '896400003003', unit: 'pack', price: 420, stock: 7, min: 10, status: 'Active', weekly: [2, 2, 3, 2, 2, 3, 2] },
  { key: 'shampoo', name: 'Shampoo 400 ml', sku: 'PC-4002', cat: 'Personal Care', barcode: '896400004002', unit: 'bottle', price: 650, stock: 19, min: 8, status: 'Active', weekly: [1, 2, 1, 2, 1, 2, 1] },
  { key: 'detergent', name: 'Detergent Powder 3 kg', sku: 'HH-2002', cat: 'Household', barcode: '896400002002', unit: 'pack', price: 980, stock: 15, min: 6, status: 'Active', weekly: [2, 1, 2, 1, 2, 1, 2] },
  { key: 'biscuits', name: 'Biscuits 200g', sku: 'GR-1007', cat: 'Groceries', barcode: '896400001007', unit: 'pack', price: 120, stock: 5, min: 12, status: 'Active', weekly: [4, 5, 4, 5, 4, 5, 4] },
  { key: 'juice', name: 'Mango Juice 1 L', sku: 'GR-1008', cat: 'Groceries', barcode: '896400001008', unit: 'bottle', price: 210, stock: 26, min: 10, status: 'Active', weekly: [3, 3, 4, 3, 3, 4, 3] },
];

export const DEMO_PRODUCTS_BY_KEY: Record<string, Product> = Object.fromEntries(
  DEMO_PRODUCTS.map((p) => [p.key, p]),
);

/**
 * Product stock status — the scaffold contract from the brief:
 * stock <= 0 → 'out', stock < min → 'low', else 'instock'.
 *
 * NOTE: v18's own `prodStatusKey` splits "low" further into "low" vs
 * "critical" (stock <= min/4 → critical). `getProductStatusDetail` below
 * preserves that split for screens that need it; the simple three-way
 * helper is the one voice commands and status pills should use by default.
 */
export function getProductStatus(product: Product, stockOverride?: number): StockStatus {
  const s = stockOverride ?? product.stock;
  if (s <= 0) return 'out';
  if (s < product.min) return 'low';
  return 'instock';
}

export function getProductStatusDetail(product: Product, stockOverride?: number): StockStatus | 'critical' {
  const s = stockOverride ?? product.stock;
  if (s <= 0) return 'critical';
  if (s < product.min) {
    return s <= Math.max(1, Math.floor(product.min / 4)) ? 'critical' : 'low';
  }
  return 'instock';
}

export function getProductBadge(product: Product, stockOverride?: number): { label: string; cls: 'ok' | 'low' | 'crit' } {
  // v18: Surf Excel always shows the spec'd "Active" badge.
  if (product.key === 'surf') return { label: 'Active', cls: 'ok' };
  const k = getProductStatusDetail(product, stockOverride);
  if (k === 'low') return { label: 'Low Stock', cls: 'low' };
  if (k === 'critical') return { label: 'Critical', cls: 'crit' };
  return { label: 'Active', cls: 'ok' };
}

/** The 5 categories from v18 `CT_CATS` (exact counts/values — demo aggregates). */
export const DEMO_CATEGORIES: Category[] = [
  {
    name: 'Groceries', count: 134, badge: '#FEF3C7', icon: 'wheat', stockValue: 'Rs. 214,300', lowStock: 5, updated: 'Today',
    products: [
      { name: 'Basmati Rice 5kg', sku: 'GR-1001', stock: '42 bags', price: 'Rs. 1,850', status: 'In Stock', cls: 'ok' },
      { name: 'Cooking Oil 1L', sku: 'GR-1002', stock: '8 bottles', price: 'Rs. 620', status: 'Low Stock', cls: 'low' },
      { name: 'Sugar 1kg', sku: 'GR-1003', stock: '5 packs', price: 'Rs. 147', status: 'Critical', cls: 'crit' },
      { name: 'Wheat Flour 10kg', sku: 'GR-1004', stock: '26 bags', price: 'Rs. 980', status: 'In Stock', cls: 'ok' },
    ],
  },
  {
    name: 'Household', count: 52, badge: '#D1FAE5', icon: 'spray', stockValue: 'Rs. 84,500', lowStock: 3, updated: 'Today',
    products: [
      { name: 'Surf Excel 1 kg', sku: 'HH-2001', stock: '6 packs', price: 'Rs. 540', status: 'Low Stock', cls: 'low' },
      { name: 'Harpic Cleaner 500ml', sku: 'HH-2004', stock: '24 bottles', price: 'Rs. 320', status: 'In Stock', cls: 'ok' },
      { name: 'Vim Liquid 250ml', sku: 'HH-2009', stock: '3 bottles', price: 'Rs. 280', status: 'Critical', cls: 'crit' },
      { name: 'Dettol Spray', sku: 'HH-2012', stock: '18 bottles', price: 'Rs. 450', status: 'In Stock', cls: 'ok' },
    ],
  },
  {
    name: 'Dairy & Eggs', count: 34, badge: '#DBEAFE', icon: 'milk', stockValue: 'Rs. 32,750', lowStock: 2, updated: 'Today',
    products: [
      { name: 'Fresh Milk 1L', sku: 'DB-3001', stock: '30 packs', price: 'Rs. 262', status: 'In Stock', cls: 'ok' },
      { name: 'Eggs Dozen', sku: 'DB-3002', stock: '4 dozen', price: 'Rs. 340', status: 'Low Stock', cls: 'low' },
      { name: 'Yogurt 500g', sku: 'DB-3003', stock: '18 cups', price: 'Rs. 120', status: 'In Stock', cls: 'ok' },
      { name: 'Butter 100g', sku: 'DB-3004', stock: '12 packs', price: 'Rs. 210', status: 'In Stock', cls: 'ok' },
    ],
  },
  {
    name: 'Personal Care', count: 28, badge: '#FCE7F3', icon: 'pump', stockValue: 'Rs. 41,200', lowStock: 2, updated: 'Yesterday',
    products: [
      { name: 'Shampoo 340ml', sku: 'PC-4001', stock: '15 bottles', price: 'Rs. 480', status: 'In Stock', cls: 'ok' },
      { name: 'Soap Bar', sku: 'PC-4002', stock: '40 bars', price: 'Rs. 95', status: 'In Stock', cls: 'ok' },
      { name: 'Toothpaste 150g', sku: 'PC-4003', stock: '6 tubes', price: 'Rs. 260', status: 'Low Stock', cls: 'low' },
      { name: 'Hand Wash', sku: 'PC-4004', stock: '11 bottles', price: 'Rs. 310', status: 'In Stock', cls: 'ok' },
    ],
  },
  {
    name: 'Seasonal', count: 0, badge: '#F3F0E6', icon: 'cal', stockValue: 'Rs. 0', lowStock: 0, updated: '—',
    products: [],
  },
];

/**
 * Canned dashboard aggregates from the v18 dashboard KPI cards.
 * DEMO ONLY — these do NOT sum from DEMO_PRODUCTS (v18 shows 1,250 total
 * products while the demo product list has 15). Screen workers: show these
 * only in demo mode and label them as demo figures.
 */
export const DEMO_DASHBOARD: DashboardAggregates = {
  todaysSales: 45800,
  todaysSalesDeltaPct: 12,
  totalRevenue: 325600,
  totalRevenueDeltaPct: 18,
  totalProducts: 1250,
  lowStockAlerts: 8,
  pendingPurchases: 3,
  netProfit: 11450,
  lowStockCount: 12,
  outOfStockCount: 4,
  cookingOilWeeklySold: 42,
};

/**
 * Whole-word product matcher used by voice commands (v18 `ndFindProd`).
 * Splits both the query and each product name into words; a product matches
 * when any of its name words (>= 3 letters) appears as a whole word in the
 * query. Whole-word matching matters: "price of sugar" must NOT match
 * "rice" (v16 fix).
 */
export function findProductByWords(text: string, products: Product[] = DEMO_PRODUCTS): Product | null {
  const queryWords = text.toLowerCase().split(/[^a-z]+/);
  for (const product of products) {
    const nameWords = product.name.toLowerCase().split(/[^a-z]+/);
    for (const word of nameWords) {
      if (word.length >= 3 && queryWords.includes(word)) return product;
    }
  }
  return null;
}

/** Demo store identity from v18 `STORE`. */
export const DEMO_STORE = {
  name: 'Al-Noor General Store',
  city: 'Multan',
  address: '',
};

/* ---------------- Customers (v18 `CUST` / `CU_ORDER` / `CU_AVATARS`) ---------------- */

/** Avatar background/foreground pairs, cycled by customer index (v18 `CU_AVATARS`). */
export const CU_AVATARS: [string, string][] = [
  ['#EDE9FE', '#6D28D9'],
  ['#DBEAFE', '#1D4ED8'],
  ['#DCFCE7', '#15803D'],
  ['#FCE7F3', '#BE185D'],
  ['#FEF3C7', '#B45309'],
  ['#E0F2FE', '#0369A1'],
];

/** Initials from a name, e.g. "Ayesha K." → "AK" (v18 `cuInitials`). */
export function customerInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return (((parts[0] ?? '').charAt(0) + (parts.length > 1 ? parts[parts.length - 1].charAt(0) : '')).toUpperCase() || '?');
}

/** The 5 customers from v18 `CUST`, with purchase history (demo data). */
export const DEMO_CUSTOMERS: CustomerWithHistory[] = [
  {
    key: 'ayesha', name: 'Ayesha K.', ref: 'C-0184', phone: '•••• ••• 1842', orders: 14, spent: 18450, last: '05 Dec 2026',
    history: [
      { id: '#1042', date: '05 Dec 2026', month: 'dec', items: 3, pay: 'Cash', total: 884, lines: [['Milk 1 L × 2', 524], ['Tapal Tea 250g × 1', 318]] },
      { id: '#1018', date: '29 Nov 2026', month: 'nov', items: 5, pay: 'Card', total: 2140, lines: [['Atta 10 kg × 1', 1450], ['Cooking Oil 1 L × 1', 540], ['Salt 1 kg × 1', null]] },
      { id: '#0994', date: '18 Nov 2026', month: 'nov', items: 2, pay: 'Cash', total: 620, lines: [['Cooking Oil 1 L × 1', 540], ['Salt 1 kg × 1', null]] },
    ],
  },
  {
    key: 'bilal', name: 'Bilal A.', ref: 'C-0217', phone: '•••• ••• 2217', orders: 9, spent: 12300, last: '03 Dec 2026',
    history: [
      { id: '#1039', date: '03 Dec 2026', month: 'dec', items: 4, pay: 'Card', total: 1520, lines: [['Cooking Oil 1 L × 2', 1080], ['Tapal Tea 250g × 1', 318], ['Salt 1 kg × 1', null]] },
      { id: '#1007', date: '21 Nov 2026', month: 'nov', items: 2, pay: 'Cash', total: 740, lines: [['Sella Rice 1 kg × 1', 292], ['Tapal Tea 250g × 1', 318], ['Lifebuoy Soap × 1', null]] },
      { id: '#0988', date: '12 Nov 2026', month: 'nov', items: 6, pay: 'Card', total: 3105, lines: [['Atta 10 kg × 1', 1450], ['Cooking Oil 1 L × 2', 1080], ['Washing Powder 1 kg × 1', null]] },
    ],
  },
  {
    key: 'usman', name: 'Usman T.', ref: 'C-0301', phone: '•••• ••• 3301', orders: 6, spent: 7860, last: '28 Nov 2026',
    history: [
      { id: '#1015', date: '28 Nov 2026', month: 'nov', items: 3, pay: 'Cash', total: 965, lines: [['Surf Excel 1 kg × 1', 478], ['Sella Rice 1 kg × 1', 292], ['Sugar 1 kg × 1', null]] },
      { id: '#0990', date: '15 Nov 2026', month: 'nov', items: 4, pay: 'Digital', total: 1430, lines: [['Surf Excel 1 kg × 1', 478], ['Cooking Oil 1 L × 1', 540], ['Basmati Rice 1 kg × 1', null]] },
      { id: '#0961', date: '02 Nov 2026', month: 'nov', items: 2, pay: 'Cash', total: 540, lines: [['Milk 1 L × 1', 262], ['Lifebuoy Soap × 1', 95], ['Sugar 1 kg × 1', null]] },
    ],
  },
  {
    key: 'sana', name: 'Sana K.', ref: 'C-0345', phone: '•••• ••• 3345', orders: 11, spent: 15275, last: '04 Dec 2026',
    history: [
      { id: '#1040', date: '04 Dec 2026', month: 'dec', items: 5, pay: 'Digital', total: 3750, lines: [['Atta 10 kg × 2', 2900], ['Cooking Oil 1 L × 1', 540], ['Lifebuoy Soap × 1', 95], ['Salt 1 kg × 1', null]] },
      { id: '#1011', date: '25 Nov 2026', month: 'nov', items: 3, pay: 'Cash', total: 1120, lines: [['Cooking Oil 1 L × 1', 540], ['Tapal Tea 250g × 1', 318], ['Fresh Vegetables', null]] },
      { id: '#0980', date: '09 Nov 2026', month: 'nov', items: 4, pay: 'Card', total: 1860, lines: [['Atta 10 kg × 1', 1450], ['Milk 1 L × 1', 262], ['Salt & Spices', null]] },
    ],
  },
  {
    key: 'zain', name: 'Zain A.', ref: 'C-0412', phone: '•••• ••• 4412', orders: 4, spent: 4930, last: '19 Nov 2026',
    history: [
      { id: '#0996', date: '19 Nov 2026', month: 'nov', items: 2, pay: 'Cash', total: 680, lines: [['Tapal Tea 250g × 1', 318], ['Milk 1 L × 1', 262], ['Fresh Vegetables', null]] },
      { id: '#0972', date: '06 Nov 2026', month: 'nov', items: 3, pay: 'Card', total: 1050, lines: [['Cooking Oil 1 L × 1', 540], ['Tapal Tea 250g × 1', 318], ['Sugar 1 kg × 1', null]] },
    ],
  },
];

/* ---------------- Expenses (v18 `EXLIST`) ---------------- */

export const DEMO_EXPENSES: Expense[] = [
  { id: 'delivery', date: '06 Dec 2026', iso: '2026-12-06', category: 'Delivery', note: 'Local transport', amount: 450 },
  { id: 'utilities', date: '03 Dec 2026', iso: '2026-12-03', category: 'Utilities', note: 'Electricity', amount: 3200 },
  { id: 'supplies', date: '30 Nov 2026', iso: '2026-11-30', category: 'Supplies', note: 'Receipt rolls', amount: 350 },
];

/* ---------------- Reports (v18 `RP_DATA`) ---------------- */

/**
 * Two weekly datasets drive the KPI cards, financial summary and data table
 * from one render, so every figure agrees: Revenue − COGS = Gross Profit,
 * Gross Profit − Expenses = Net Profit, per day and in total.
 */
export const DEMO_REPORTS: { cur: WeeklyReportDataset; prior: WeeklyReportDataset } = {
  cur: {
    dates: ['30 Nov 2026', '01 Dec 2026', '02 Dec 2026', '03 Dec 2026', '04 Dec 2026', '05 Dec 2026', '06 Dec 2026'],
    rev: [34000, 36500, 35000, 38000, 37500, 41000, 42000],
    cogs: [27000, 29200, 28000, 30300, 29800, 32700, 33000],
    exp: [0, 0, 350, 3200, 0, 0, 450],
  },
  prior: {
    dates: ['23 Nov 2026', '24 Nov 2026', '25 Nov 2026', '26 Nov 2026', '27 Nov 2026', '28 Nov 2026', '29 Nov 2026'],
    rev: [31300, 33600, 32200, 35000, 34500, 37700, 38600],
    cogs: [24800, 26900, 25800, 27900, 27400, 30100, 30400],
    exp: [0, 0, 300, 2900, 0, 0, 400],
  },
};

/** Low-stock products at day end, Mon–Sun (v18 reports chart). */
export const DEMO_LOW_STOCK_TREND = [5, 4, 6, 3, 4, 3, 2];

/* ---------------- Backups (v18 `BK_ROWS`) ---------------- */

export const DEMO_BACKUPS: BackupRow[] = [
  { id: 'a3f9c41d', date: '06 Dec 2026 · 11:15', kpi: '06 Dec, 11:15', size: '14.2 MB', type: 'Local', status: 'Verified', local: 'Verified', drive: 'Pending', hash: 'a3f9…c41d' },
  { id: '7be29a08', date: '05 Dec 2026 · 18:00', kpi: '05 Dec, 18:00', size: '14.0 MB', type: 'Local', status: 'Verified', local: 'Verified', drive: 'Uploaded', hash: '7be2…9a08' },
  { id: 'd51c77e3', date: '04 Dec 2026 · 18:00', kpi: '04 Dec, 18:00', size: '13.8 MB', type: 'Local', status: 'Failed', local: 'Failed', drive: 'Not Uploaded', hash: 'd51c…77e3' },
];
