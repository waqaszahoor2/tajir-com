import { useMemo, useRef, useState } from 'react';
import { useAuth } from '../hooks/useAuth';
import { useToast } from '../hooks/useToast';
import type { SaleItem } from '../types';
import { posApi } from '../services/api';
import {
  getBillNo,
  recordSale,
  rs0,
  rs2,
  useSessionStore,
  type SessionSale,
} from '../services/sessionStore';
import SalesReceiptModal from '../components/SalesReceiptModal';

/**
 * Point of Sale — ported from FYP-polished-v18.html (`#salesCheckout`,
 * the "05 POS" section).
 *
 * - Bill card: bill number, customer dropdown, "Scanner Offline" pill,
 *   Clear Bill, product search with a results dropdown, Scan button.
 * - Quick-add chips for the popular products.
 * - Cart table with qty steppers (minimum 1; the ✕ button removes a line),
 *   live subtotal / GST (5%) / total and, for Cash, change due or shortfall.
 * - Payment methods Cash / Card / Digital; Cash shows the cash-received
 *   input with quick-cash chips (Exact / 1,000 / 2,000 / 5,000).
 * - Confirm Sale attempts POST /api/v1/pos/sales and falls back to a local
 *   demo sale, clearly labelled; either way the sale is recorded in the
 *   session store, stock is deducted, and a receipt modal is shown. The
 *   completed sale then appears in Sales history and Inventory movements.
 *
 * Prices and stock come from the demo product list (src/data/demo.ts).
 * v18's POS catalog priced Sugar at Rs. 147 and Eggs at Rs. 320 and had a
 * "Basmati Rice 1 kg" (Rs. 385) that the demo product list does not carry,
 * so the default bill here is Sugar ×2 + Sella Rice 1 kg ×1 (the 1 kg rice
 * in the demo list) at demo prices; everything else follows v18.
 */

const POS_CUSTOMERS = ['Walk-in Customer', 'Ayesha K.', 'Bilal A.', 'Usman T.', 'Sana K.', 'Zain A'];
const QUICK_ADD = ['sugar', 'milk', 'tea', 'surf'] as const;

type Cart = Record<string, number>;
type PayMethod = 'Cash' | 'Card' | 'Digital';

function parseCash(value: string): number {
  return parseFloat(value.replace(/rs\.?/i, '').replace(/[,\s]/g, '')) || 0;
}

export default function PosPage() {
  const { user, demoMode } = useAuth();
  const { showToast } = useToast();
  const { products, billNo } = useSessionStore();

  // v18 opens with a bill already started (Sugar ×2, rice ×1).
  const [cart, setCart] = useState<Cart>({ sugar: 2, sella: 1 });
  const [customer, setCustomer] = useState('Walk-in Customer');
  const [custMenuOpen, setCustMenuOpen] = useState(false);
  const [method, setMethod] = useState<PayMethod>('Cash');
  const [cashInput, setCashInput] = useState('Rs. 1,000');
  const [cashFocused, setCashFocused] = useState(false);
  const [search, setSearch] = useState('');
  const [resultsOpen, setResultsOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [receipt, setReceipt] = useState<(SessionSale & { cashReceived?: number; changeDue?: number }) | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const cashRef = useRef<HTMLInputElement>(null);

  const by = user?.username ?? 'Cashier';

  const cartLines = useMemo(
    () =>
      Object.entries(cart)
        .filter(([, qty]) => qty > 0)
        .map(([key, qty]) => ({ product: products.find((p) => p.key === key), qty }))
        .filter((l): l is { product: NonNullable<typeof l.product>; qty: number } => l.product !== undefined),
    [cart, products],
  );
  const itemCount = cartLines.reduce((sum, l) => sum + l.qty, 0);
  const subtotal = cartLines.reduce((sum, l) => sum + l.qty * l.product.price, 0);
  const gst = Math.round(subtotal * 0.05 * 100) / 100;
  const total = subtotal + gst;
  const cash = parseCash(cashInput);
  const isEmpty = itemCount === 0;
  const isShort = method === 'Cash' && !isEmpty && cash < total;
  const confirmDisabled = saving || isEmpty || isShort;

  const searchHits = useMemo(() => {
    const q = search.toLowerCase().trim();
    if (!q) return [];
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.barcode.includes(q),
    );
  }, [search, products]);

  function addToCart(key: string) {
    setCart((prev) => ({ ...prev, [key]: (prev[key] ?? 0) + 1 }));
  }

  function changeQty(key: string, delta: number) {
    setCart((prev) => {
      const next = Math.max(1, (prev[key] ?? 1) + delta);
      return { ...prev, [key]: next };
    });
  }

  function removeLine(key: string) {
    setCart((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }

  function setCash(v: number) {
    setCashInput(rs0(Math.round(v * 100) / 100));
  }

  function handleClear() {
    setCart({});
    setSearch('');
    setResultsOpen(false);
    setMethod('Cash');
    setCash(1000);
  }

  function handleScan() {
    const q = search.trim();
    const exact = products.find((p) => p.barcode === q || p.sku.toLowerCase() === q.toLowerCase());
    if (exact) {
      addToCart(exact.key);
      setSearch('');
      setResultsOpen(false);
      return;
    }
    showToast('Scanner offline — search or type barcode');
    searchRef.current?.focus();
  }

  async function handleConfirm() {
    if (isEmpty) return;
    if (method === 'Cash' && cash < total) {
      cashRef.current?.focus();
      return;
    }
    const doneBill = getBillNo();
    const lines: SaleItem[] = cartLines.map((l) => ({
      productKey: l.product.key,
      name: l.product.name,
      qty: l.qty,
      price: l.product.price,
    }));
    setSaving(true);
    let savedToBackend = false;
    try {
      await posApi.createSale({
        items: lines.map((l) => ({ productKey: l.productKey, name: l.name, qty: l.qty, price: l.price ?? 0 })),
        pay: method,
      });
      savedToBackend = true;
    } catch {
      // Backend unreachable — fall back to a local demo sale (labelled below).
      savedToBackend = false;
    }
    const sale = recordSale({
      customer,
      payment: method,
      lines,
      total,
      savedToBackend,
      by,
    });
    setSaving(false);
    showToast(
      savedToBackend
        ? `Sale completed · Bill #${doneBill}`
        : `Sale completed · Bill #${doneBill} — saved locally for this session (demo), not sent to the backend.`,
    );
    setReceipt({
      ...sale,
      cashReceived: method === 'Cash' ? cash : undefined,
      changeDue: method === 'Cash' ? Math.max(0, cash - total) : undefined,
    });
    setCart({});
    setCustomer('Walk-in Customer');
    setMethod('Cash');
    setCash(1000);
    setSearch('');
    setResultsOpen(false);
  }

  return (
    <div className="view active" id="view-pos">
      {demoMode && (
        <p className="hint" style={{ margin: '0 0 12px' }}>
          Demo data — prices and stock are prototype data, not live backend data.
        </p>
      )}
      <div className="po-grid">
        <div className="po-left">
          <div className="po-card po-billcard">
            <div className="po-billtop">
              <div className="po-billleft">
                <span className="po-billno" id="posBillTitle">
                  Bill #{billNo}
                </span>
                <span className="po-custwrap">
                  <button
                    type="button"
                    className="po-custpill"
                    id="posCustBtn"
                    aria-haspopup="true"
                    aria-expanded={custMenuOpen}
                    onClick={(e) => {
                      e.stopPropagation();
                      setCustMenuOpen((v) => !v);
                    }}
                  >
                    {customer} ⌄
                  </button>
                  {custMenuOpen && (
                    <>
                      <span
                        aria-hidden="true"
                        style={{ position: 'fixed', inset: 0, zIndex: 1 }}
                        onClick={() => setCustMenuOpen(false)}
                      />
                      <span className="po-custmenu open" id="posCustMenu" role="menu">
                        {POS_CUSTOMERS.map((name) => (
                          <button
                            key={name}
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setCustomer(name);
                              setCustMenuOpen(false);
                            }}
                          >
                            {name}
                          </button>
                        ))}
                      </span>
                    </>
                  )}
                </span>
                <span className="po-scanpill">● Scanner Offline</span>
              </div>
              <button type="button" className="po-clear" id="posClearBtn" onClick={handleClear}>
                Clear Bill
              </button>
            </div>
            <div className="po-searchrow">
              <input
                type="search"
                className="po-search"
                id="posSearch"
                ref={searchRef}
                placeholder="Search name, SKU, or barcode..."
                autoComplete="off"
                aria-label="Search name, SKU, or barcode"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setResultsOpen(true);
                }}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter') return;
                  e.preventDefault();
                  if (searchHits.length === 0) return;
                  addToCart(searchHits[0].key);
                  setSearch('');
                  setResultsOpen(false);
                }}
                onFocus={() => setResultsOpen(true)}
              />
              <button type="button" className="po-scanbtn" id="posScanBtn" onClick={handleScan}>
                Scan
              </button>
              {resultsOpen && search.trim() !== '' && (
                <div className="po-results open" id="posResults">
                  {searchHits.length === 0 ? (
                    <div className="po-noresult">No product matches “{search.trim()}”.</div>
                  ) : (
                    searchHits.slice(0, 6).map((p) => (
                      <button
                        key={p.key}
                        type="button"
                        className="po-result"
                        onClick={() => {
                          addToCart(p.key);
                          setSearch('');
                          setResultsOpen(false);
                        }}
                      >
                        <span>
                          <b>{p.name}</b> <span>· {p.sku}</span>
                        </span>
                        <span className="po-result-price">{rs0(p.price)}</span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="po-quick" role="group" aria-label="Quick add popular products">
            {QUICK_ADD.map((key) => {
              const p = products.find((prod) => prod.key === key);
              if (!p) return null;
              return (
                <button key={key} type="button" className="po-chip" onClick={() => addToCart(key)}>
                  + {p.name} · {rs0(p.price)}
                </button>
              );
            })}
          </div>

          <div className="po-card po-cartcard">
            <table className="po-table">
              <colgroup>
                <col />
                <col style={{ width: 96 }} />
                <col style={{ width: 124 }} />
                <col style={{ width: 100 }} />
                <col style={{ width: 56 }} />
              </colgroup>
              <thead>
                <tr>
                  <th>Item</th>
                  <th>Price</th>
                  <th>Qty</th>
                  <th className="num">Total</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody id="posLines">
                {cartLines.map(({ product, qty }) => (
                  <tr key={product.key}>
                    <td>
                      <span className="po-itemname">{product.name}</span>
                    </td>
                    <td>{rs0(product.price)}</td>
                    <td>
                      <span className="po-stepper">
                        <button
                          type="button"
                          aria-label={`One less ${product.name}`}
                          onClick={() => changeQty(product.key, -1)}
                        >
                          −
                        </button>
                        <b>{qty}</b>
                        <button
                          type="button"
                          aria-label={`One more ${product.name}`}
                          onClick={() => changeQty(product.key, 1)}
                        >
                          +
                        </button>
                      </span>
                    </td>
                    <td className="num">
                      <span className="po-linetotal">{rs0(qty * product.price)}</span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="po-remove"
                        aria-label={`Remove ${product.name}`}
                        onClick={() => removeLine(product.key)}
                      >
                        ✕
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {isEmpty && (
              <div className="po-empty" id="posEmpty">
                Cart is empty
              </div>
            )}
          </div>
        </div>

        <div className="po-card po-paycard">
          <div>
            <div className="po-payseg" role="group" aria-label="Payment method">
              {(['Cash', 'Card', 'Digital'] as PayMethod[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  className={method === m ? 'active' : ''}
                  onClick={() => setMethod(m)}
                >
                  {m}
                </button>
              ))}
            </div>
            {method === 'Cash' && (
              <div id="posCashBlock">
                <label className="po-cashlabel" htmlFor="posCash">
                  Cash Received
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  className="po-cashinput"
                  id="posCash"
                  ref={cashRef}
                  aria-label="Cash received"
                  value={cashFocused ? cashInput.replace(/rs\.?\s*/i, '').replace(/,/g, '') : cashInput}
                  onChange={(e) => setCashInput(e.target.value)}
                  onFocus={(e) => {
                    setCashFocused(true);
                    const v = parseCash(e.target.value);
                    setCashInput(v ? String(v) : '');
                    e.target.select();
                  }}
                  onBlur={(e) => {
                    setCashFocused(false);
                    setCashInput(rs0(parseCash(e.target.value)));
                  }}
                />
                <div className="po-quickcash">
                  <button type="button" className="po-qc" onClick={() => setCash(total)}>
                    Exact
                  </button>
                  <button type="button" className="po-qc" onClick={() => setCash(1000)}>
                    Rs. 1,000
                  </button>
                  <button type="button" className="po-qc" onClick={() => setCash(2000)}>
                    Rs. 2,000
                  </button>
                  <button type="button" className="po-qc" onClick={() => setCash(5000)}>
                    Rs. 5,000
                  </button>
                </div>
              </div>
            )}
            <div className="po-summary">
              <div className="po-srow">
                <span>Subtotal</span>
                <b id="posSubtotal">{rs2(subtotal)}</b>
              </div>
              <div className="po-srow">
                <span>Discount</span>
                <b id="posDiscount">{rs2(0)}</b>
              </div>
              <div className="po-srow">
                <span>GST (5%)</span>
                <b id="posGst">{rs2(gst)}</b>
              </div>
              <div className="po-divider" />
              <div className="po-totalrow">
                <span>Total</span>
                <span id="posGrand">{rs2(total)}</span>
              </div>
              {method === 'Cash' && (
                <div className={`po-change${isShort ? ' short' : ''}`} id="posChangeBox">
                  <span id="posChangeLabel">{isShort ? 'Short:' : 'Change Due:'}</span>
                  <span id="posChange">
                    {isEmpty ? rs2(0) : isShort ? rs2(total - cash) : rs2(cash - total)}
                  </span>
                </div>
              )}
            </div>
          </div>
          <button
            type="button"
            className="po-confirm"
            id="posConfirmBtn"
            disabled={confirmDisabled}
            onClick={handleConfirm}
          >
            {saving ? 'Saving…' : 'Confirm Sale ✓'}
          </button>
        </div>
      </div>

      <SalesReceiptModal sale={receipt} onClose={() => setReceipt(null)} />
    </div>
  );
}
