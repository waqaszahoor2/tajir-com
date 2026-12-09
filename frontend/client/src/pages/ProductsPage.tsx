import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  DEMO_PRODUCTS,
  getProductBadge,
  getProductStatus,
  getProductStatusDetail,
} from '../data/demo';
import type { Product } from '../types';
import { catalogApi } from '../services/api';
import { useAuth } from '../hooks/useAuth';
import { useToast } from '../hooks/useToast';

/**
 * Products screen — ported from FYP-polished-v18.html (`#view-products`,
 * `PROD`, `prodMain` / `prodRows`, `prodForm`).
 *
 * - Table: fixed layout, column ratio 30/14/13/10/13/20 (`.pr-table`
 *   colgroup, v18 classes throughout), mobile min-width 700px via the
 *   ported CSS. Row click selects the product (highlight + inspector
 *   below the card, as v18's `selectProduct` populates `#prodDetail`).
 * - Filters: search (name / SKU / barcode), category, status. The status
 *   filter maps to the stock-vs-minimum state exactly like v18's
 *   `filterProdRows` ("Active" matches the inspector badge, "Low Stock" /
 *   "Critical" / "In Stock" match `prodStatusKey`).
 * - Footer: "Showing 1–{visible} of {248 + added}" with no filters, and
 *   "Showing 1–{visible} of {visible}" while any filter is active.
 * - Status pill: stock <= 0 → "Out of stock", stock < min → "Low stock",
 *   else "In stock" (v18 `prStatusPill`).
 * - Form: add mode unlocks every field (new products start at stock 0);
 *   edit mode allows ONLY Price and Stock — identity fields are read-only
 *   (inputs) / disabled (selects), exactly like v18's `setRO` locks.
 * - Data: tries the real GET /api/v1/catalog/products first (via
 *   `catalogApi.listProducts`); when the backend is unreachable it falls
 *   back to the 15 demo products and labels them "Demo data". The header
 *   also shows the "Demo mode" tag while `demoMode` is on.
 */

const CATEGORY_OPTIONS = ['Groceries', 'Household', 'Dairy & Eggs', 'Personal Care'];
const UNIT_OPTIONS = ['pack', 'packet', 'box', 'bottle', 'bag', 'dozen', 'bar', 'piece', 'kg', 'litre'];
/** Demo catalogue size from v18 — the 15 listed rows are a sample of it. */
const BASE_TOTAL = 248;

const PENCIL_SVG = (
  <svg
    width="14"
    height="14"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M17 3a2.8 2.8 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5z" />
  </svg>
);

const SEARCH_SVG = (
  <svg
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="#6B7280"
    strokeWidth="2"
    strokeLinecap="round"
    aria-hidden="true"
  >
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-3.8-3.8" />
  </svg>
);

const BACK_SVG = (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M19 12H5" />
    <path d="m12 19-7-7 7-7" />
  </svg>
);

function unitWord(unit: string, n: number): string {
  return `${n} ${unit}${n === 1 ? '' : 's'}`;
}

function formatRs(n: number): string {
  return `Rs. ${n.toLocaleString('en-IN')}`;
}

/** v18 `prStatusPill`: Out / Low / In, from stock vs minimum. */
function StatusPill({ product }: { product: Product }) {
  const s = getProductStatus(product);
  if (s === 'out') return <span className="pr-status out">Out of stock</span>;
  if (s === 'low') return <span className="pr-status low">Low stock</span>;
  return <span className="pr-status in">In stock</span>;
}

interface ProductFormState {
  name: string;
  cat: string;
  sku: string;
  barcode: string;
  unit: string;
  price: string;
  min: string;
  stock: string;
}

type FormErrors = Partial<Record<'name' | 'sku' | 'price' | 'min' | 'stock', string>>;

const EMPTY_FORM: ProductFormState = {
  name: '',
  cat: 'Groceries',
  sku: '',
  barcode: '',
  unit: 'pack',
  price: '',
  min: '',
  stock: '',
};

export default function ProductsPage() {
  const { demoMode } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();

  const [products, setProducts] = useState<Product[]>(DEMO_PRODUCTS);
  const [source, setSource] = useState<'demo' | 'live'>('demo');
  const [prodAdded, setProdAdded] = useState(0);
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('All Categories');
  const [statusFilter, setStatusFilter] = useState('All Statuses');
  const [selectedKey, setSelectedKey] = useState('surf');
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [formMode, setFormMode] = useState<'new' | 'edit' | null>(null);
  const [form, setForm] = useState<ProductFormState>(EMPTY_FORM);
  const [errors, setErrors] = useState<FormErrors>({});
  const [confirmKey, setConfirmKey] = useState<string | null>(null);
  const newKeySeq = useRef(0);

  /* Real backend first (GET /api/v1/catalog/products); demo fallback. */
  useEffect(() => {
    if (demoMode) return;
    let cancelled = false;
    catalogApi
      .listProducts()
      .then((list) => {
        if (cancelled) return;
        const normalized = list.map((p) => ({
          ...p,
          status: p.status ?? 'Active',
          min: p.min ?? 0,
          weekly: p.weekly ?? [0, 0, 0, 0, 0, 0, 0],
        }));
        setProducts(normalized);
        setSource('live');
      })
      .catch(() => {
        // Backend unreachable — keep the demo products and label them.
      });
    return () => {
      cancelled = true;
    };
  }, [demoMode]);

  /* Header search navigates here with location.state.query (v18 filled
     #prodSearch from the global search the same way). */
  useEffect(() => {
    const q = (location.state as { query?: string } | null)?.query;
    if (q) setSearch(q);
    // Re-run when the navigation entry changes (header search re-navigates).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.key]);

  const visible = useMemo(() => {
    const q = search.toLowerCase().trim();
    return products.filter((p) => {
      const hitQ =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        (p.barcode || '').includes(q);
      const hitCat = catFilter === 'All Categories' || p.cat === catFilter;
      const sk = getProductStatusDetail(p);
      const badge = getProductBadge(p);
      const hitSt =
        statusFilter === 'All Statuses' ||
        (statusFilter === 'Active' && badge.label === 'Active') ||
        (statusFilter === 'Low Stock' && sk === 'low') ||
        (statusFilter === 'Critical' && sk === 'critical') ||
        (statusFilter === 'In Stock' && sk === 'instock');
      return hitQ && hitCat && hitSt;
    });
  }, [products, search, catFilter, statusFilter]);

  const filtersActive =
    search.trim() !== '' || catFilter !== 'All Categories' || statusFilter !== 'All Statuses';

  const showing = filtersActive
    ? `Showing ${visible.length ? `1–${visible.length}` : '0'} of ${visible.length}`
    : `Showing 1–${visible.length} of ${BASE_TOTAL + prodAdded}`;

  const selected =
    products.find((p) => p.key === selectedKey) ?? visible[0] ?? products[0] ?? null;
  const confirmProduct = confirmKey
    ? (products.find((p) => p.key === confirmKey) ?? null)
    : null;

  function selectProduct(key: string) {
    setSelectedKey(key);
    setInspectorOpen(true);
  }

  function handleRowKeyDown(e: KeyboardEvent<HTMLTableRowElement>, key: string) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    selectProduct(key);
  }

  function openAddForm() {
    setForm(EMPTY_FORM);
    setErrors({});
    setFormMode('new');
    setInspectorOpen(false);
  }

  function openEditForm(key: string) {
    const p = products.find((x) => x.key === key);
    if (!p) return;
    setSelectedKey(key);
    setForm({
      name: p.name,
      cat: p.cat,
      sku: p.sku,
      barcode: p.barcode,
      unit: p.unit,
      price: String(p.price),
      min: String(p.min),
      stock: String(p.stock),
    });
    setErrors({});
    setFormMode('edit');
    setInspectorOpen(false);
  }

  function closeForm() {
    setFormMode(null);
    setErrors({});
  }

  function setField<K extends keyof ProductFormState>(field: K, value: string) {
    setForm((prev) => ({ ...prev, [field]: value }));
    setErrors((prev) => (prev[field as keyof FormErrors] ? { ...prev, [field]: undefined } : prev));
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const errs: FormErrors = {};
    const name = form.name.trim();
    const sku = form.sku.trim();
    if (!name) errs.name = 'Product name is required';
    if (
      sku &&
      products.some(
        (p) => p.sku === sku && !(formMode === 'edit' && p.key === selectedKey),
      )
    ) {
      errs.sku = 'This SKU is already in use';
    }
    const priceNum = form.price.trim() === '' ? NaN : Number(form.price);
    if (formMode === 'new' && form.price.trim() !== '' && (Number.isNaN(priceNum) || priceNum < 0)) {
      errs.price = 'Enter a valid price of Rs. 0 or more';
    }
    if (formMode === 'edit' && (Number.isNaN(priceNum) || priceNum <= 0)) {
      errs.price = 'Enter a valid price greater than Rs. 0';
    }
    const minNum = form.min.trim() === '' ? 0 : Number(form.min);
    if (Number.isNaN(minNum) || minNum < 0 || !Number.isInteger(minNum)) {
      errs.min = 'Minimum must be a whole number of 0 or more';
    }
    let stockNum = 0;
    if (formMode === 'edit') {
      stockNum = form.stock.trim() === '' ? NaN : Number(form.stock);
      if (Number.isNaN(stockNum) || stockNum < 0 || !Number.isInteger(stockNum)) {
        errs.stock = 'Stock must be a whole number of 0 or more';
      }
    }
    setErrors(errs);
    if (Object.keys(errs).length > 0) return;

    if (formMode === 'edit' && selected) {
      // Edit allows ONLY price and stock to change; identity fields are
      // read-only in the form, so they are written back unchanged.
      const updated: Product = {
        ...selected,
        name,
        cat: form.cat,
        sku,
        barcode: form.barcode.trim(),
        unit: form.unit,
        price: priceNum,
        min: minNum,
        stock: stockNum,
      };
      setProducts((prev) => prev.map((p) => (p.key === selected.key ? updated : p)));
      showToast(`Product updated — ${name}`);
      closeForm();
      return;
    }

    newKeySeq.current += 1;
    const nk = `new${newKeySeq.current}`;
    const created: Product = {
      key: nk,
      name,
      sku,
      cat: form.cat,
      barcode: form.barcode.trim(),
      unit: form.unit,
      price: Number.isNaN(priceNum) ? 0 : priceNum,
      stock: 0,
      min: minNum,
      status: 'Active',
      weekly: [0, 0, 0, 0, 0, 0, 0],
    };
    setProducts((prev) => [...prev, created]);
    setProdAdded((n) => n + 1);
    setSelectedKey(nk);
    setInspectorOpen(true);
    showToast(`Product saved — ${name}`);
    closeForm();
  }

  function handleConfirmRemove() {
    if (!confirmProduct) return;
    const removedKey = confirmProduct.key;
    const remaining = products.filter((p) => p.key !== removedKey);
    setProducts(remaining);
    setConfirmKey(null);
    if (selectedKey === removedKey) {
      setSelectedKey(remaining[0]?.key ?? '');
      setInspectorOpen(remaining.length > 0);
    }
    showToast(`Product removed — ${confirmProduct.name}`);
  }

  function clearFilters() {
    setSearch('');
    setCatFilter('All Categories');
    setStatusFilter('All Statuses');
  }

  /* Inspector sparkline (v18 selectProduct): 7 points across 300x64. */
  const weekly = selected?.weekly ?? [0, 0, 0, 0, 0, 0, 0];
  const weeklyMax = Math.max(...weekly, 1);
  const weeklyLine = weekly
    .map(
      (v, i) =>
        `${i ? 'L' : 'M'}${i * 50} ${Math.round((58 - (v / weeklyMax) * 48) * 10) / 10}`,
    )
    .join(' ');
  const weeklySold = weekly.reduce((a, b) => a + b, 0);
  const selectedBadge = selected ? getProductBadge(selected) : null;

  const isEdit = formMode === 'edit';

  return (
    <div className="viewbox">
      <div className="view active" id="view-products">
        <div className="pr-screen">
          <div className="pr-screen-head">
            <div>
              <h1>Products</h1>
              <p>Everything you sell, with prices and stock in one place.</p>
            </div>
            <button type="button" className="pr-add" id="prodAddBtn" onClick={openAddForm}>
              + Add product
            </button>
          </div>

          {formMode ? (
            <form className="form-panel open" id="prodForm" onSubmit={handleSubmit}>
              <button type="button" className="fp-back" onClick={closeForm}>
                {BACK_SVG}Back
              </button>
              <h4 style={{ marginBottom: 12 }} id="prodFormTitle">
                {isEdit && selected ? `Edit product — ${selected.name}` : 'New product'}
              </h4>
              {isEdit && (
                <p className="fp-edit-note" id="prodEditNote">
                  Only price and stock can be changed — the other details are shown as entered.
                </p>
              )}
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="npName">Name *</label>
                  <input
                    type="text"
                    id="npName"
                    placeholder="Product name"
                    value={form.name}
                    readOnly={isEdit}
                    onChange={(e) => setField('name', e.target.value)}
                  />
                  {errors.name && (
                    <p className="ferr show" id="npNameErr">
                      {errors.name}
                    </p>
                  )}
                </div>
                <div className="field">
                  <label htmlFor="npCat">Category</label>
                  <select
                    id="npCat"
                    value={form.cat}
                    disabled={isEdit}
                    onChange={(e) => setField('cat', e.target.value)}
                  >
                    {CATEGORY_OPTIONS.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="npSku">SKU</label>
                  <input
                    type="text"
                    id="npSku"
                    placeholder="e.g. HH-2001"
                    value={form.sku}
                    readOnly={isEdit}
                    onChange={(e) => setField('sku', e.target.value)}
                  />
                  {errors.sku && (
                    <p className="ferr show" id="npSkuErr">
                      {errors.sku}
                    </p>
                  )}
                </div>
                <div className="field">
                  <label htmlFor="npBarcode">Barcode</label>
                  <input
                    type="text"
                    id="npBarcode"
                    placeholder="8964…"
                    value={form.barcode}
                    readOnly={isEdit}
                    onChange={(e) => setField('barcode', e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="npUnit">Unit</label>
                  <select
                    id="npUnit"
                    value={form.unit}
                    disabled={isEdit}
                    onChange={(e) => setField('unit', e.target.value)}
                  >
                    {UNIT_OPTIONS.map((u) => (
                      <option key={u}>{u}</option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="npPrice">Price (PKR)</label>
                  <input
                    type="number"
                    id="npPrice"
                    min="1"
                    placeholder="478"
                    value={form.price}
                    onChange={(e) => setField('price', e.target.value)}
                  />
                  {errors.price && <p className="ferr show">{errors.price}</p>}
                </div>
                <div className="field">
                  <label htmlFor="npMin">Minimum</label>
                  <input
                    type="number"
                    id="npMin"
                    min="0"
                    placeholder="10"
                    value={form.min}
                    readOnly={isEdit}
                    onChange={(e) => setField('min', e.target.value)}
                  />
                  {errors.min && <p className="ferr show">{errors.min}</p>}
                </div>
                {isEdit && (
                  <div className="field" id="npStockField">
                    <label htmlFor="npStock">Stock on hand</label>
                    <input
                      type="number"
                      id="npStock"
                      min="0"
                      placeholder="0"
                      value={form.stock}
                      onChange={(e) => setField('stock', e.target.value)}
                    />
                    {errors.stock && <p className="ferr show">{errors.stock}</p>}
                  </div>
                )}
              </div>
              <div className="form-actions">
                <button type="submit" className="btn btn-primary">
                  Save product
                </button>
                <button type="button" className="btn" id="prodFormCancel" onClick={closeForm}>
                  Cancel
                </button>
              </div>
            </form>
          ) : (
            <>
              <div className="pr-card" id="prodMain">
                <div className="pr-toolbar">
                  <label className="pr-search">
                    {SEARCH_SVG}
                    <input
                      type="search"
                      id="prodSearch"
                      placeholder="Search products..."
                      aria-label="Search name, SKU, or barcode"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                    />
                  </label>
                  <select
                    className="pr-select cat"
                    id="prodCatFilter"
                    aria-label="Category filter"
                    value={catFilter}
                    onChange={(e) => setCatFilter(e.target.value)}
                  >
                    <option value="All Categories">All categories</option>
                    {CATEGORY_OPTIONS.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                  <select
                    className="pr-select status"
                    id="prodStatusFilter"
                    aria-label="Status filter"
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                  >
                    <option value="All Statuses">All statuses</option>
                    <option value="Active">Active</option>
                    <option value="Low Stock">Low stock</option>
                    <option value="Critical">Critical</option>
                    <option value="In Stock">In stock</option>
                  </select>
                  <span className="pr-count" id="prodCount">
                    {visible.length} product{visible.length === 1 ? '' : 's'}
                  </span>
                  {source === 'demo' && (
                    <span
                      className="tag amber"
                      title="The backend is unreachable — showing demo products, not live data"
                    >
                      Demo data
                    </span>
                  )}
                </div>
                <table className="pr-table">
                  <colgroup>
                    <col style={{ width: '30%' }} />
                    <col style={{ width: '14%' }} />
                    <col style={{ width: '13%' }} />
                    <col style={{ width: '10%' }} />
                    <col style={{ width: '13%' }} />
                    <col style={{ width: '20%' }} />
                  </colgroup>
                  <thead>
                    <tr>
                      <th>Product</th>
                      <th>Category</th>
                      <th>Price</th>
                      <th>Stock</th>
                      <th>Status</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody id="prodRows">
                    {visible.map((p) => (
                      <tr
                        key={p.key}
                        data-prow={p.key}
                        tabIndex={0}
                        className={selected?.key === p.key ? 'selected' : undefined}
                        onClick={() => selectProduct(p.key)}
                        onKeyDown={(e) => handleRowKeyDown(e, p.key)}
                      >
                        <td className="pr-pname">{p.name}</td>
                        <td>{p.cat}</td>
                        <td>{formatRs(p.price)}</td>
                        <td className="pr-stock">{p.stock}</td>
                        <td>
                          <StatusPill product={p} />
                        </td>
                        <td className="pr-act">
                          <button
                            type="button"
                            className="pr-row-edit"
                            onClick={(e) => {
                              e.stopPropagation();
                              openEditForm(p.key);
                            }}
                          >
                            {PENCIL_SVG}Edit
                          </button>
                          <button
                            type="button"
                            className="pr-row-remove"
                            onClick={(e) => {
                              e.stopPropagation();
                              setConfirmKey(p.key);
                            }}
                          >
                            Remove
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {visible.length === 0 && (
                  <p className="pr-nomatch" id="prodNoMatch">
                    No products match the current search and filters.{' '}
                    <button type="button" id="prodClearFilters" onClick={clearFilters}>
                      Clear search &amp; filters
                    </button>
                  </p>
                )}
                <div className="pr-foot">
                  <span className="pr-showing" id="prodShowing">
                    {showing}
                  </span>
                  <span className="pr-tip">Tip: use search to find items quickly.</span>
                </div>
              </div>

              {inspectorOpen && selected && selectedBadge && (
                <div className="pr-inspector" id="prodDetail">
                  <div className="pr-insp-head">
                    <div>
                      <h3 id="pdName">{selected.name}</h3>
                      <p className="pr-insp-sku" id="pdSku">
                        {selected.sku || '—'}
                      </p>
                      <span
                        className={`pr-badge ${selectedBadge.cls} pr-insp-badge`}
                        id="pdBadge"
                      >
                        {selectedBadge.label}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="pr-editbtn"
                      onClick={() => openEditForm(selected.key)}
                    >
                      ✎ Edit
                    </button>
                  </div>
                  <div className="pr-highlights">
                    <div className="pr-hl">
                      <span>Selling Price</span>
                      <b id="pdPrice">{formatRs(selected.price)}</b>
                    </div>
                    <div className="pr-hl">
                      <span>On Hand</span>
                      <b id="pdOnHand">{unitWord(selected.unit, selected.stock)}</b>
                    </div>
                  </div>
                  <div className="pr-specs">
                    <div className="pr-spec">
                      <span>Category</span>
                      <b id="pdCat">{selected.cat}</b>
                    </div>
                    <div className="pr-spec">
                      <span>Barcode</span>
                      <b id="pdBarcode">{selected.barcode || '—'}</b>
                    </div>
                    <div className="pr-spec">
                      <span>Unit</span>
                      <b id="pdUnit">{selected.unit}</b>
                    </div>
                    <div className="pr-spec">
                      <span>Minimum Stock</span>
                      <b id="pdMin">{unitWord(selected.unit, selected.min)}</b>
                    </div>
                  </div>
                  <div className="pr-weekly">
                    <div className="pr-weekly-head">
                      <span>Weekly Sales</span>
                      <span className="pr-weekly-sold" id="pdWeeklySold">
                        {unitWord(selected.unit, weeklySold)} sold
                      </span>
                    </div>
                    <svg
                      id="pdWeeklySvg"
                      viewBox="0 0 300 64"
                      preserveAspectRatio="none"
                      style={{ width: '100%', height: 64, display: 'block' }}
                      role="img"
                      aria-label={`Weekly sales sparkline for ${selected.name}`}
                    >
                      <defs>
                        <linearGradient id="pdWeekGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0" stopColor="#16A34A" stopOpacity=".22" />
                          <stop offset="1" stopColor="#16A34A" stopOpacity="0" />
                        </linearGradient>
                      </defs>
                      <path
                        id="pdWeeklyArea"
                        d={`${weeklyLine} L300 64 L0 64 Z`}
                        fill="url(#pdWeekGrad)"
                      />
                      <path
                        id="pdWeeklyLine"
                        d={weeklyLine}
                        fill="none"
                        stroke="#16A34A"
                        strokeWidth="2"
                      />
                    </svg>
                    <div className="pr-weekly-days">
                      <span>Mon</span>
                      <span>Tue</span>
                      <span>Wed</span>
                      <span>Thu</span>
                      <span>Fri</span>
                      <span>Sat</span>
                      <span>Sun</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="pr-invlink2"
                    onClick={() => navigate('/inventory')}
                  >
                    Manage stock in Inventory →
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {confirmProduct && (
        <div
          className="modal-back show"
          role="dialog"
          aria-modal="true"
          aria-labelledby="prConfirmTitle"
          onClick={(e) => {
            if (e.target === e.currentTarget) setConfirmKey(null);
          }}
        >
          <div className="modal-card">
            <h4 id="prConfirmTitle">Remove product?</h4>
            <p style={{ margin: '10px 0', color: 'var(--secondary)' }}>
              Remove <b>{confirmProduct.name}</b>? This cannot be undone.
            </p>
            <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
              <button
                type="button"
                className="btn btn-primary"
                style={{ flex: 1 }}
                onClick={handleConfirmRemove}
              >
                Confirm
              </button>
              <button
                type="button"
                className="btn"
                style={{ flex: 1 }}
                onClick={() => setConfirmKey(null)}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
