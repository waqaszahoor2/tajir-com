import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../hooks/useAuth';
import type { InventoryItem, InventoryMovement } from '../types';
import { inventoryApi } from '../services/api';
import {
  adjustStock,
  formatMoveDate,
  unitWord,
  useSessionStore,
} from '../services/sessionStore';

/**
 * Inventory — ported from FYP-polished-v18.html (`#view-inventory`,
 * "07 INVENTORY").
 *
 * - Top bar: Stock Levels / Movement History segmented switch + Adjust Stock.
 * - KPI cards (Total Items / In Stock / Low Stock / Out of Stock), the
 *   Product Stock Levels bars and the Stock Health donut are computed live
 *   from the stock on hand, so POS sales, adjustments and receipts move the
 *   counts between buckets. v18 showed canned aggregates (248 items, 232
 *   in stock, 12 low, 4 out) that did not sum from any listed product; the
 *   live computation replaces them so the screen stays truthful.
 * - Stock Levels table: every demo product (v18's table listed only four
 *   rows — Eggs, Surf Excel, Sella Rice, Cooking Oil) with search + the
 *   All / Low Stock / Out of Stock filter and an Adjust action per row.
 * - Movement History: the eight seeded v18 movements plus every movement
 *   recorded in this session (POS sales, adjustments, receipts), with date
 *   and movement-type filters.
 * - Adjust Stock modal: product, add/remove, quantity stepper, reason,
 *   live current/new balance, validation (whole quantity ≥ 1; cannot remove
 *   more than is on hand), and a confirmation message. v18's one-time guard
 *   for the shared "Surf Excel −1 Damaged" adjustment is not reproduced —
 *   each confirmation here applies once and the button then disables until
 *   the inputs change.
 *
 * Where the backend is reachable, GET /api/v1/inventory/balances is
 * attempted and its rows replace the demo table (adjustments on live rows
 * are local-only, since the API exposes no adjustment endpoint, and are
 * labelled as such); otherwise the demo table is shown.
 */

interface InvRow {
  key: string;
  name: string;
  sku: string;
  unit: string;
  min: number;
  onHand: number;
}

const SEED_MOVES: InventoryMovement[] = [
  { date: '2026-12-06', productKey: 'surf', productName: 'Surf Excel 1 kg', type: 'correction', qty: -2, unit: 'pack', reason: 'Physical recount', by: 'Waqas Zahoor' },
  { date: '2026-12-06', productKey: 'surf', productName: 'Surf Excel 1 kg', type: 'receiving', qty: 5, unit: 'pack', reason: 'Purchase receipt', by: 'Ali Raza' },
  { date: '2026-12-06', productKey: 'surf', productName: 'Surf Excel 1 kg', type: 'sale', qty: -1, unit: 'pack', reason: 'POS sale', by: 'Ali Raza' },
  { date: '2026-12-06', productKey: 'eggs', productName: 'Eggs (dozen)', type: 'sale', qty: -2, unit: 'dozen', reason: 'POS sale', by: 'Ali Raza' },
  { date: '2026-12-05', productKey: 'oil', productName: 'Cooking Oil 1 L', type: 'receiving', qty: 12, unit: 'bottle', reason: 'Purchase receipt', by: 'Ali Raza' },
  { date: '2026-12-05', productKey: 'sella', productName: 'Sella Rice 1 kg', type: 'sale', qty: -3, unit: 'packet', reason: 'POS sale', by: 'Waqas Zahoor' },
  { date: '2026-12-05', productKey: 'milk', productName: 'Milk 1 L', type: 'sale', qty: -4, unit: 'pack', reason: 'POS sale', by: 'Ali Raza' },
  { date: '2026-12-05', productKey: 'atta', productName: 'Atta 10 kg', type: 'receiving', qty: 10, unit: 'bag', reason: 'Purchase receipt', by: 'Ali Raza' },
];

const BAR_PRODUCTS: { key: string; label: string }[] = [
  { key: 'oil', label: 'Cooking Oil' },
  { key: 'atta', label: 'Atta 10kg' },
  { key: 'milk', label: 'Milk 1L' },
  { key: 'sella', label: 'Sella Rice' },
  { key: 'surf', label: 'Surf Excel' },
  { key: 'eggs', label: 'Eggs' },
];

const MOVE_LABELS: Record<InventoryMovement['type'], string> = {
  sale: 'Sale',
  receiving: 'Receiving',
  correction: 'Count correction',
  adjustment: 'Adjustment',
};

type StockFilter = 'all' | 'low' | 'out';
type MoveFilter = 'all' | 'sale' | 'receiving' | 'correction' | 'adjustment';

function rowStatus(row: InvRow): 'ok' | 'low' | 'out' {
  if (row.onHand <= 0) return 'out';
  if (row.onHand < row.min) return 'low';
  return 'ok';
}

const STATUS_TEXT: Record<'ok' | 'low' | 'out', string> = {
  ok: 'In stock',
  low: 'Low stock',
  out: 'Out of stock',
};

export default function InventoryPage() {
  const { user, demoMode } = useAuth();
  const { products, movements: sessionMoves } = useSessionStore();

  const [view, setView] = useState<'levels' | 'history'>('levels');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<StockFilter>('all');
  const [moveDate, setMoveDate] = useState('');
  const [moveType, setMoveType] = useState<MoveFilter>('all');
  const [liveRows, setLiveRows] = useState<InventoryItem[] | null>(null);
  const [liveMoves, setLiveMoves] = useState<InventoryMovement[]>([]);

  // Adjust-stock modal state.
  const [adjOpen, setAdjOpen] = useState(false);
  const [adjKey, setAdjKey] = useState('surf');
  const [adjDir, setAdjDir] = useState<'add' | 'remove'>('add');
  const [adjQty, setAdjQty] = useState(1);
  const [adjReason, setAdjReason] = useState('Count correction');
  const [adjApplied, setAdjApplied] = useState(false);
  const [adjDone, setAdjDone] = useState('');

  const by = user?.username ?? 'Ali Raza';

  useEffect(() => {
    if (demoMode) return;
    let cancelled = false;
    inventoryApi
      .balances()
      .then((rows) => {
        if (!cancelled) setLiveRows(rows);
      })
      .catch(() => {
        if (!cancelled) setLiveRows(null);
      });
    return () => {
      cancelled = true;
    };
  }, [demoMode]);

  const rows: InvRow[] = useMemo(() => {
    if (liveRows) return liveRows;
    return products.map((p) => ({
      key: p.key,
      name: p.name,
      sku: p.sku,
      unit: p.unit,
      min: p.min,
      onHand: p.stock,
    }));
  }, [liveRows, products]);

  const counts = useMemo(() => {
    const c = { in: 0, low: 0, out: 0 };
    for (const row of rows) {
      const st = rowStatus(row);
      if (st === 'low') c.low += 1;
      else if (st === 'out') c.out += 1;
      else c.in += 1;
    }
    return c;
  }, [rows]);
  const totalItems = rows.length;

  const visibleRows = useMemo(() => {
    const q = search.toLowerCase().trim();
    return rows.filter((row) => {
      const st = rowStatus(row);
      if (filter !== 'all' && st !== filter) return false;
      if (q && !`${row.name} ${row.sku}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [rows, search, filter]);

  const allMoves = useMemo(
    () => [...sessionMoves, ...liveMoves, ...SEED_MOVES],
    [sessionMoves, liveMoves],
  );
  const visibleMoves = useMemo(
    () =>
      allMoves.filter(
        (m) => (!moveDate || m.date === moveDate) && (moveType === 'all' || m.type === moveType),
      ),
    [allMoves, moveDate, moveType],
  );

  // Donut geometry (v18: circumference 339.292, 2-unit gaps).
  const donut = useMemo(() => {
    const C = 339.292;
    const gap = 2;
    const total = Math.max(1, totalItems);
    const li = (counts.in / total) * C;
    const ll = (counts.low / total) * C;
    const lo = (counts.out / total) * C;
    return {
      in: `${Math.max(0, li - gap)} ${C - li + gap}`,
      low: `${Math.max(0, ll - gap)} ${C - ll + gap}`,
      lowOffset: -li,
      out: `${Math.max(0, lo - gap)} ${C - lo + gap}`,
      outOffset: -(li + ll),
    };
  }, [counts, totalItems]);

  function openAdjust(key: string) {
    setAdjKey(key);
    setAdjQty(1);
    setAdjDir('add');
    setAdjReason('Count correction');
    setAdjApplied(false);
    setAdjDone('');
    setAdjOpen(true);
  }

  const adjRow = rows.find((r) => r.key === adjKey) ?? rows[0];
  const adjCurrent = adjRow ? adjRow.onHand : 0;
  const adjError =
    !Number.isInteger(adjQty) || adjQty < 1
      ? 'Enter a whole quantity of at least 1.'
      : adjDir === 'remove' && adjQty > adjCurrent
        ? `Only ${adjCurrent} ${adjRow?.unit ?? ''} on hand — cannot remove ${adjQty}.`
        : '';
  const adjNew = Math.max(0, adjCurrent + (adjDir === 'remove' ? -adjQty : adjQty));

  function handleAdjConfirm() {
    if (!adjRow || adjError || adjApplied) return;
    const delta = adjDir === 'remove' ? -adjQty : adjQty;
    let next: number;
    if (liveRows) {
      // No backend adjustment endpoint — local-only, labelled in the modal.
      next = Math.max(0, adjRow.onHand + delta);
      setLiveRows((prev) =>
        (prev ?? []).map((r) => (r.key === adjRow.key ? { ...r, onHand: next } : r)),
      );
      setLiveMoves((prev) => [
        {
          date: new Date().toISOString().slice(0, 10),
          productKey: adjRow.key,
          productName: adjRow.name,
          type: 'adjustment',
          qty: delta,
          unit: adjRow.unit,
          reason: adjReason,
          by,
        },
        ...prev,
      ]);
    } else {
      next = adjustStock(adjRow.key, delta, { type: 'adjustment', reason: adjReason, by });
    }
    setAdjApplied(true);
    setAdjDone(
      `Adjustment confirmed. ${adjRow.name} is now ${unitWord(adjRow.unit, next)}. The movement is recorded in the history.` +
        (liveRows ? ' (Local change only — the backend has no stock-adjustment endpoint.)' : ''),
    );
  }

  return (
    <div className="view active" id="view-inventory">
      <div className="iv-topbar">
        <div className="iv-seg" role="group" aria-label="Inventory views">
          <button
            type="button"
            className={view === 'levels' ? 'active' : ''}
            onClick={() => setView('levels')}
          >
            Stock Levels
          </button>
          <button
            type="button"
            className={view === 'history' ? 'active' : ''}
            onClick={() => setView('history')}
          >
            Movement History
          </button>
        </div>
        <button type="button" className="iv-cta" id="ivAdjustCta" onClick={() => openAdjust(adjKey)}>
          + Adjust Stock
        </button>
      </div>
      {demoMode && (
        <p className="hint" style={{ margin: '0 0 12px' }}>
          Demo data — stock levels are prototype data, not live backend data.
        </p>
      )}
      {liveRows && (
        <p className="hint" style={{ margin: '0 0 12px' }}>
          Live data from the backend.
        </p>
      )}

      <div className="iv-kpis">
        <div className="iv-kpi">
          <span className="iv-kpi-ic" style={{ background: '#E7F3E2' }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#166534" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
              <path d="m3.3 7 8.7 5 8.7-5" />
              <path d="M12 22V12" />
            </svg>
          </span>
          <div>
            <div className="iv-kpi-label">Total Items</div>
            <div className="iv-kpi-value" id="ivKpiTotal">
              {totalItems}
            </div>
          </div>
        </div>
        <div className="iv-kpi">
          <span className="iv-kpi-ic" style={{ background: '#DCFCE7' }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#16A34A" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M20 6 9 17l-5-5" />
            </svg>
          </span>
          <div>
            <div className="iv-kpi-label">In Stock</div>
            <div className="iv-kpi-value" id="ivKpiIn">
              {counts.in}
            </div>
          </div>
        </div>
        <div className="iv-kpi">
          <span className="iv-kpi-ic" style={{ background: '#FEF3C7' }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#D97706" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
              <path d="M12 9v4" />
              <path d="M12 17h.01" />
            </svg>
          </span>
          <div>
            <div className="iv-kpi-label">Low Stock</div>
            <div className="iv-kpi-value" id="ivKpiLow" style={{ color: '#D97706' }}>
              {counts.low}
            </div>
          </div>
        </div>
        <div className="iv-kpi">
          <span className="iv-kpi-ic" style={{ background: '#FEE2E2' }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#DC2626" strokeWidth="1.9" strokeLinecap="round">
              <circle cx="12" cy="12" r="9" />
              <path d="M8 12h8" />
            </svg>
          </span>
          <div>
            <div className="iv-kpi-label">Out of Stock</div>
            <div className="iv-kpi-value" id="ivKpiOut" style={{ color: '#DC2626' }}>
              {counts.out}
            </div>
          </div>
        </div>
      </div>

      <div className="iv-graphs">
        <div className="iv-card">
          <h3>Product Stock Levels</h3>
          {BAR_PRODUCTS.map((bar, i) => {
            const row = rows.find((r) => r.key === bar.key);
            if (!row) return null;
            const st = rowStatus(row);
            const barRow = (
              <div className="iv-bar-row" key={bar.key}>
                <span className="iv-bar-name">{bar.label}</span>
                <div className="iv-bar-track">
                  <div
                    className="iv-bar-fill"
                    style={{
                      width: `${Math.min(100, (row.onHand / 40) * 100)}%`,
                      background: st === 'ok' ? '#16A34A' : st === 'low' ? '#F59E0B' : '#DC2626',
                    }}
                  />
                </div>
                <b className="iv-bar-val">{row.onHand}</b>
              </div>
            );
            return (
              <span key={bar.key} style={{ display: 'contents' }}>
                {barRow}
                {i === 2 && (
                  <div className="iv-threshold">
                    <span>Min. Threshold</span>
                  </div>
                )}
              </span>
            );
          })}
        </div>
        <div className="iv-card">
          <h3>Stock Health</h3>
          <div className="iv-donut-wrap">
            <svg width="140" height="140" viewBox="0 0 140 140" role="img" aria-label={`Stock health: ${counts.in} in stock, ${counts.low} low, ${counts.out} out of ${totalItems} items`}>
              <circle cx="70" cy="70" r="54" fill="none" stroke="#EEF2EE" strokeWidth="18" />
              <g transform="rotate(-90 70 70)">
                <circle id="ivSegIn" cx="70" cy="70" r="54" fill="none" stroke="#16A34A" strokeWidth="18" strokeDasharray={donut.in} strokeDashoffset="0" />
                <circle id="ivSegLow" cx="70" cy="70" r="54" fill="none" stroke="#F59E0B" strokeWidth="18" strokeDasharray={donut.low} strokeDashoffset={donut.lowOffset} />
                <circle id="ivSegOut" cx="70" cy="70" r="54" fill="none" stroke="#DC2626" strokeWidth="18" strokeDasharray={donut.out} strokeDashoffset={donut.outOffset} />
              </g>
            </svg>
            <div className="iv-donut-center">
              <b>{totalItems}</b>
              <span>Items</span>
            </div>
          </div>
          <div className="iv-legend">
            <span>
              <i style={{ background: '#16A34A' }} />
              In Stock <b id="ivLegIn">{counts.in}</b>
            </span>
            <span>
              <i style={{ background: '#F59E0B' }} />
              Low <b id="ivLegLow">{counts.low}</b>
            </span>
            <span>
              <i style={{ background: '#DC2626' }} />
              Out <b id="ivLegOut">{counts.out}</b>
            </span>
          </div>
        </div>
      </div>

      {view === 'levels' && (
        <div className="iv-card" id="invLevels">
          <div className="iv-filterrow">
            <label className="iv-search">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#6B7280" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <circle cx="11" cy="11" r="7" />
                <path d="m20 20-3.8-3.8" />
              </svg>
              <input
                type="search"
                id="invSearch"
                placeholder="Search name or SKU..."
                aria-label="Search name or SKU"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            <div className="iv-statusseg" id="invSeg" role="group" aria-label="Stock filter">
              {(['all', 'low', 'out'] as StockFilter[]).map((f) => (
                <button
                  key={f}
                  type="button"
                  className={filter === f ? 'active' : ''}
                  onClick={() => setFilter(f)}
                >
                  {f === 'all' ? 'All' : f === 'low' ? 'Low Stock' : 'Out of Stock'}
                </button>
              ))}
            </div>
          </div>
          <div className="iv-tablewrap">
            <table className="iv-table">
              <thead>
                <tr>
                  <th>Product</th>
                  <th>SKU</th>
                  <th>On Hand</th>
                  <th>Minimum</th>
                  <th>Unit</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody id="invRows">
                {visibleRows.map((row) => {
                  const st = rowStatus(row);
                  return (
                    <tr key={row.key} data-status={st}>
                      <td className="iv-pname">{row.name}</td>
                      <td>{row.sku}</td>
                      <td className="iv-onhand">{row.onHand}</td>
                      <td>{row.min}</td>
                      <td>{unitWord(row.unit, row.onHand).replace(/^\d+ /, '')}</td>
                      <td>
                        <span className={`iv-pill ${st}`}>{STATUS_TEXT[st]}</span>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="iv-adjust-link"
                          onClick={() => openAdjust(row.key)}
                        >
                          Adjust
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {visibleRows.length === 0 && (
            <p className="iv-nomatch" id="ivNoMatch">
              No products match the current search and filter.
            </p>
          )}
        </div>
      )}

      {view === 'history' && (
        <div className="iv-card" id="invHistory">
          <div className="iv-filterrow">
            <h3 style={{ fontSize: 15, fontWeight: 700, color: '#111827' }}>Movement History</h3>
            <div className="iv-movefilters">
              <div className="field">
                <label htmlFor="invDateFilter">Date</label>
                <input
                  type="date"
                  id="invDateFilter"
                  value={moveDate}
                  onChange={(e) => setMoveDate(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="invTypeFilter">Movement</label>
                <select
                  id="invTypeFilter"
                  value={moveType}
                  onChange={(e) => setMoveType(e.target.value as MoveFilter)}
                >
                  <option value="all">All movements</option>
                  <option value="sale">Sales</option>
                  <option value="receiving">Receiving</option>
                  <option value="correction">Corrections</option>
                  <option value="adjustment">Adjustments</option>
                </select>
              </div>
            </div>
          </div>
          <div className="iv-tablewrap">
            <table className="iv-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Product</th>
                  <th>Movement</th>
                  <th>Quantity</th>
                  <th>Reason / By</th>
                </tr>
              </thead>
              <tbody id="histMoves">
                {visibleMoves.map((m, i) => (
                  <tr key={`${m.date}-${m.productKey}-${i}`} data-mdate={m.date} data-mtype={m.type}>
                    <td>{formatMoveDate(m.date)}</td>
                    <td>{m.productName}</td>
                    <td>{MOVE_LABELS[m.type]}</td>
                    <td
                      className="num"
                      style={{ color: m.qty < 0 ? 'var(--red)' : 'var(--teal-dark)', fontWeight: 700 }}
                    >
                      {m.qty < 0 ? '−' : '+'}
                      {unitWord(m.unit, Math.abs(m.qty))}
                    </td>
                    <td>
                      {m.reason} · {m.by}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {visibleMoves.length === 0 && (
            <p className="iv-nomatch" id="ivMoveNoMatch">
              No movements match the current filters.
            </p>
          )}
        </div>
      )}

      {adjOpen && adjRow && (
        <div
          className="modal-back show"
          id="ivAdjModal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ivAdjTitle"
          onClick={(e) => {
            if (e.target === e.currentTarget) setAdjOpen(false);
          }}
        >
          <div className="modal-card iv-adj-card">
            <h4 id="ivAdjTitle">Adjust Stock</h4>
            <div className="field" style={{ marginTop: 14 }}>
              <label htmlFor="ivAdjProduct">Product</label>
              <select
                id="ivAdjProduct"
                value={adjKey}
                onChange={(e) => {
                  setAdjKey(e.target.value);
                  setAdjApplied(false);
                  setAdjDone('');
                }}
              >
                {rows.map((r) => (
                  <option key={r.key} value={r.key}>
                    {r.name}
                  </option>
                ))}
              </select>
            </div>
            <p className="iv-adj-bal">
              Current balance: <b id="ivAdjCurrent">{unitWord(adjRow.unit, adjCurrent)}</b>
            </p>
            <div className="iv-adj-grid">
              <div className="field">
                <label htmlFor="ivAdjDir">Adjustment</label>
                <select
                  id="ivAdjDir"
                  value={adjDir}
                  onChange={(e) => {
                    setAdjDir(e.target.value as 'add' | 'remove');
                    setAdjApplied(false);
                    setAdjDone('');
                  }}
                >
                  <option value="add">Add stock</option>
                  <option value="remove">Remove stock</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="ivAdjQty">Quantity</label>
                <div className="iv-qty">
                  <button
                    type="button"
                    id="ivAdjMinus"
                    aria-label="One less"
                    onClick={() => {
                      setAdjQty((q) => Math.max(1, (Number.isInteger(q) ? q : 1) - 1));
                      setAdjApplied(false);
                      setAdjDone('');
                    }}
                  >
                    −
                  </button>
                  <input
                    type="number"
                    id="ivAdjQty"
                    value={adjQty}
                    min={1}
                    step={1}
                    onChange={(e) => {
                      setAdjQty(parseInt(e.target.value, 10));
                      setAdjApplied(false);
                      setAdjDone('');
                    }}
                  />
                  <button
                    type="button"
                    id="ivAdjPlus"
                    aria-label="One more"
                    onClick={() => {
                      setAdjQty((q) => (Number.isInteger(q) ? q : 0) + 1);
                      setAdjApplied(false);
                      setAdjDone('');
                    }}
                  >
                    +
                  </button>
                </div>
              </div>
            </div>
            <div className="field" style={{ marginTop: 12 }}>
              <label htmlFor="ivAdjReason">Reason</label>
              <select
                id="ivAdjReason"
                value={adjReason}
                onChange={(e) => setAdjReason(e.target.value)}
              >
                <option>Count correction</option>
                <option>Damaged</option>
                <option>Expired</option>
                <option>Received</option>
                <option>Other</option>
              </select>
            </div>
            <p className="iv-adj-new">
              New balance: <b id="ivAdjNew">{unitWord(adjRow.unit, adjNew)}</b>
            </p>
            <p className={`ferr${adjError ? ' show' : ''}`} id="ivAdjErr">
              {adjError}
            </p>
            {adjDone && (
              <p className="hint" id="adjDoneMsg" style={{ marginTop: 8 }} role="status">
                <b>Adjustment confirmed.</b>{' '}
                {adjDone.replace(/^Adjustment confirmed\. /, '')}
              </p>
            )}
            <div className="iv-adj-actions">
              <button
                type="button"
                className="btn btn-primary"
                id="ivAdjConfirm"
                disabled={adjApplied || !!adjError}
                onClick={handleAdjConfirm}
              >
                {adjApplied ? 'Adjustment applied' : 'Confirm adjustment'}
              </button>
              <button type="button" className="btn" id="ivAdjClose" onClick={() => setAdjOpen(false)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
