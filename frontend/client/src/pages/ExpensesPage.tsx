/**
 * Expenses screen — ported from FYP-polished-v18.html (view-expenses).
 *
 * Expense register with category filter, KPI totals, breakdown donut and a
 * selected-entry card. Edit mode: only Amount is editable (date, category
 * and reason are read-only/disabled, v18 `setRO`). The date-range select
 * is present as in v18; v18 attaches no behaviour to it.
 *
 * Backend: GET /api/v1/expenses is attempted via `expensesApi.list`, and
 * new expenses are created with POST /api/v1/expenses (`expensesApi.create`).
 * There is no expense update endpoint in the API layer, so in live mode
 * editing honestly reports that the backend cannot save the change instead
 * of pretending it did. In demo mode changes apply to local demo data
 * (v18 behaviour) and the screen is labelled demo.
 */
import { useEffect, useMemo, useState } from 'react';
import { expensesApi } from '../services/api';
import { useToast } from '../hooks/useToast';
import { DEMO_EXPENSES } from '../data/demo';
import type { Expense } from '../types';

function rs(n: number): string {
  return `Rs. ${Math.round(n).toLocaleString('en-IN')}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function fmtExpDate(iso: string): string {
  if (!iso) return '';
  const p = iso.split('-');
  return `${p[2]} ${MONTHS[parseInt(p[1], 10) - 1]} ${p[0]}`;
}

const CATEGORIES = ['Delivery', 'Utilities', 'Supplies'] as const;

/** Donut circumference used by v18 (`C = 339.292`). */
const DONUT_C = 339.292;

export default function ExpensesPage() {
  const { showToast } = useToast();
  const [expenses, setExpenses] = useState<Expense[]>(DEMO_EXPENSES);
  const [source, setSource] = useState<'demo' | 'live'>('demo');
  const [range, setRange] = useState('30 Nov – 06 Dec 2026');
  const [catFilter, setCatFilter] = useState('All Categories');
  const [selectedKey, setSelectedKey] = useState<string | null>('delivery');
  const [formOpen, setFormOpen] = useState(false);
  const [formMode, setFormMode] = useState<'add' | 'edit'>('add');
  const [formDate, setFormDate] = useState('2026-12-05');
  const [formCat, setFormCat] = useState<string>('Delivery');
  const [formAmount, setFormAmount] = useState('');
  const [formReason, setFormReason] = useState('');
  const [amountError, setAmountError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    expensesApi
      .list(controller.signal)
      .then((list) => {
        if (cancelled) return;
        setExpenses(list);
        setSource('live');
        setSelectedKey(list.length > 0 ? list[0].id : null);
      })
      .catch(() => {
        if (!cancelled) setSource('demo');
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, []);

  const totals = useMemo(() => {
    const t = { total: 0, Utilities: 0, Delivery: 0, Supplies: 0 };
    expenses.forEach((e) => {
      t.total += e.amount;
      if (e.category in t) t[e.category as keyof typeof t] += e.amount;
    });
    return t;
  }, [expenses]);

  const visibleRows = useMemo(
    () => expenses.filter((e) => catFilter === 'All Categories' || e.category === catFilter),
    [expenses, catFilter],
  );

  const selected = useMemo(
    () => expenses.find((e) => e.id === selectedKey) ?? null,
    [expenses, selectedKey],
  );

  // Donut segments — same math as v18 `renderExpenses` (`seg` with a 2-unit gap).
  const segments = useMemo(() => {
    const seg = (amt: number, off: number) => {
      const len = totals.total > 0 ? (amt / totals.total) * DONUT_C : 0;
      return {
        dasharray: `${Math.max(0, len - 2)} ${DONUT_C - len + 2}`,
        dashoffset: -off,
        len,
      };
    };
    const u = seg(totals.Utilities, 0);
    const d = seg(totals.Delivery, u.len);
    const s = seg(totals.Supplies, u.len + d.len);
    return { u, d, s };
  }, [totals]);

  const pct = (n: number) => (totals.total > 0 ? Math.round((n / totals.total) * 100) : 0);

  function openForm(mode: 'add' | 'edit') {
    setFormMode(mode);
    setAmountError(false);
    if (mode === 'edit' && selected) {
      setFormDate(selected.iso ?? '2026-12-06');
      setFormCat(selected.category);
      setFormAmount(String(selected.amount));
      setFormReason(selected.note);
    } else {
      setFormDate('2026-12-05');
      setFormCat('Delivery');
      setFormAmount('');
      setFormReason('');
    }
    setFormOpen(true);
  }

  async function submitForm(e: React.FormEvent) {
    e.preventDefault();
    const amount = parseFloat(formAmount) || 0;
    if (amount <= 0) {
      setAmountError(true);
      return;
    }
    setAmountError(false);
    if (!formDate) return;
    const iso = formDate;
    const cat = formCat;
    const reason = formReason.trim() || '—';
    if (formMode === 'edit' && selected) {
      if (source === 'live') {
        // No expense update endpoint exists in the API layer.
        showToast(
          'Expense updates are not available on the backend yet — the change was not saved.',
          4000,
        );
        return;
      }
      setExpenses((prev) =>
        prev.map((x) => (x.id === selected.id ? { ...x, amount } : x)),
      );
      setFormOpen(false);
      showToast(`Expense recorded — ${selected.category} ${rs(amount)}`);
      return;
    }
    if (source === 'live') {
      try {
        const created = await expensesApi.create({
          date: fmtExpDate(iso),
          iso,
          category: cat,
          note: reason,
          amount,
        });
        setExpenses((prev) => [...prev, created]);
        setSelectedKey(created.id);
        setFormOpen(false);
        showToast(`Expense recorded — ${cat} ${rs(amount)}`);
      } catch {
        showToast('Could not save the expense — the backend did not accept it. Nothing was recorded.', 4000);
      }
      return;
    }
    const key = `exp${Date.now()}`;
    setExpenses((prev) => [
      ...prev,
      { id: key, date: fmtExpDate(iso), iso, category: cat, note: reason, amount },
    ]);
    setSelectedKey(key);
    setFormOpen(false);
    showToast(`Expense recorded — ${cat} ${rs(amount)}`);
  }

  const isEdit = formMode === 'edit';

  return (
    <div className="view active" id="view-expenses">
      <div className="ex-topbar">
        <div className="ex-left">
          <select
            id="exRangeSel"
            className="ex-pillsel"
            aria-label="Date range"
            value={range}
            onChange={(e) => setRange(e.target.value)}
          >
            <option>30 Nov – 06 Dec 2026</option>
            <option>23 Nov – 29 Nov 2026</option>
            <option>16 Nov – 22 Nov 2026</option>
          </select>
          <select
            id="exCatFilter"
            className="ex-pillsel"
            aria-label="Category filter"
            value={catFilter}
            onChange={(e) => setCatFilter(e.target.value)}
          >
            <option>All Categories</option>
            <option>Utilities</option>
            <option>Delivery</option>
            <option>Supplies</option>
          </select>
        </div>
        <button type="button" className="ex-add" id="exAddBtn" onClick={() => openForm('add')}>
          + Add Expense
        </button>
      </div>
      {source === 'demo' && (
        <p style={{ margin: '0 0 12px' }}>
          <span className="tag amber">Demo data — the backend is unreachable, so these expenses are sample data, not live records.</span>
        </p>
      )}
      <div className="ex-kpis">
        <div className="ex-kpi"><span>Total Expenses</span><b>{rs(totals.total)}</b></div>
        <div className="ex-kpi"><span>Utilities</span><b>{rs(totals.Utilities)}</b></div>
        <div className="ex-kpi"><span>Delivery</span><b>{rs(totals.Delivery)}</b></div>
        <div className="ex-kpi"><span>Supplies</span><b>{rs(totals.Supplies)}</b></div>
      </div>
      <div className="ex-md">
        <div className="ex-card ex-regcard">
          <h3>Expense Register</h3>
          <div className="ex-tablewrap">
            <table className="ex-table">
              <colgroup>
                <col style={{ width: '22%' }} /><col style={{ width: '19%' }} /><col style={{ width: '27%' }} />
                <col style={{ width: '16%' }} /><col style={{ width: '16%' }} />
              </colgroup>
              <thead><tr><th>Date</th><th>Category</th><th>Reason</th><th>Amount</th><th>Status</th></tr></thead>
              <tbody>
                {expenses.map((e) => (
                  <tr
                    key={e.id}
                    className={`ex-row${e.id === selectedKey ? ' selected' : ''}`}
                    tabIndex={0}
                    style={{ display: catFilter === 'All Categories' || e.category === catFilter ? '' : 'none' }}
                    onClick={() => setSelectedKey(e.id)}
                    onKeyDown={(ev) => {
                      if (ev.key === 'Enter' || ev.key === ' ') {
                        ev.preventDefault();
                        setSelectedKey(e.id);
                      }
                    }}
                  >
                    <td>{e.date}</td>
                    <td>{e.category}</td>
                    <td>{e.note}</td>
                    <td className="ex-amt">{rs(e.amount)}</td>
                    <td><span className="ex-status">Recorded</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="ex-nomatch" style={{ display: visibleRows.length === 0 ? '' : 'none' }}>
            No expenses in this category.
          </p>
        </div>
        <div className="ex-right">
          <div className="ex-card">
            <h3>Expense Breakdown</h3>
            <div className="ex-donut-wrap">
              <svg width="135" height="135" viewBox="0 0 140 140" role="img" aria-label="Expense breakdown donut">
                <circle cx="70" cy="70" r="54" fill="none" stroke="#EEF2EE" strokeWidth="18" />
                <g transform="rotate(-90 70 70)">
                  <circle cx="70" cy="70" r="54" fill="none" stroke="#166534" strokeWidth="18" strokeDasharray={segments.u.dasharray} strokeDashoffset={segments.u.dashoffset} />
                  <circle cx="70" cy="70" r="54" fill="none" stroke="#F59E0B" strokeWidth="18" strokeDasharray={segments.d.dasharray} strokeDashoffset={segments.d.dashoffset} />
                  <circle cx="70" cy="70" r="54" fill="none" stroke="#0EA5E9" strokeWidth="18" strokeDasharray={segments.s.dasharray} strokeDashoffset={segments.s.dashoffset} />
                </g>
              </svg>
              <div className="ex-donut-center"><b>{rs(totals.total)}</b></div>
            </div>
            <div className="ex-legend">
              <span><i style={{ background: '#166534' }} />Utilities <b>{pct(totals.Utilities)}%</b></span>
              <span><i style={{ background: '#F59E0B' }} />Delivery <b>{pct(totals.Delivery)}%</b></span>
              <span><i style={{ background: '#0EA5E9' }} />Supplies <b>{pct(totals.Supplies)}%</b></span>
            </div>
          </div>
          <div className="ex-card ex-selcard">
            <h3>Selected Entry</h3>
            <div style={{ display: selected ? '' : 'none' }}>
              <p className="ex-sel-main">{selected ? `${selected.date} · ${selected.category}` : ''}</p>
              <p className="ex-sel-sub">{selected ? `${selected.note} — ${rs(selected.amount)}` : ''}</p>
              <div className="ex-sel-actions">
                <button type="button" className="ex-link" onClick={() => { if (selected) openForm('edit'); }}>Edit</button>
                <button type="button" className="ex-link" onClick={() => setSelectedKey(null)}>Close</button>
              </div>
            </div>
            <p className="ex-sel-empty" style={{ display: selected ? 'none' : '' }}>Select an entry</p>
          </div>
        </div>
      </div>

      {formOpen && (
        <form className="form-panel ex-formcard open" id="exForm" onSubmit={submitForm}>
          <button type="button" className="fp-back" onClick={() => setFormOpen(false)}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M19 12H5" /><path d="m12 19-7-7 7-7" /></svg>
            Back
          </button>
          <h4>{isEdit && selected ? `Edit expense — ${selected.category}` : 'Add expense'}</h4>
          {isEdit && (
            <p className="fp-edit-note">Only the amount can be changed — the other details are shown as entered.</p>
          )}
          <div className="form-grid">
            <div className="field">
              <label htmlFor="neDate">Date</label>
              <input
                type="date"
                id="neDate"
                value={formDate}
                readOnly={isEdit}
                onChange={(e) => setFormDate(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="neCat">Category</label>
              <select id="neCat" value={formCat} disabled={isEdit} onChange={(e) => setFormCat(e.target.value)}>
                {CATEGORIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="neAmount">Amount (Rs.)</label>
              <input
                type="number"
                id="neAmount"
                placeholder="450"
                value={formAmount}
                onChange={(e) => { setFormAmount(e.target.value); setAmountError(false); }}
              />
              <p className={`ferr${amountError ? ' show' : ''}`}>Enter an amount greater than zero</p>
            </div>
            <div className="field">
              <label htmlFor="neReason">Reason</label>
              <input
                type="text"
                id="neReason"
                placeholder="e.g. Local transport"
                value={formReason}
                readOnly={isEdit}
                onChange={(e) => setFormReason(e.target.value)}
              />
            </div>
          </div>
          <div className="form-actions">
            <button type="submit" className="btn btn-primary">Save expense</button>
            <button type="button" className="btn" onClick={() => setFormOpen(false)}>Cancel</button>
          </div>
        </form>
      )}
    </div>
  );
}
