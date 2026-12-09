/**
 * Customers screen — ported from FYP-polished-v18.html (view-customers).
 *
 * Master-detail history view + full-width directory, driven by one data
 * set (list, profile, stats, purchase history and directory stay in sync).
 * Edit mode: only Phone is editable (name and reference are read-only).
 * Receipt lines reconcile: subtotal + GST (5%) = total, and a line with no
 * amount takes the balancing remainder (v18 `openCuReceipt`).
 *
 * Backend: GET /api/v1/customers is attempted via `customersApi.list`.
 * There is no customer create/update endpoint in the API layer, so in live
 * mode add/edit honestly reports that the backend cannot save the change
 * instead of pretending it did. In demo mode the change is applied to the
 * local demo data (v18 behaviour) and the screen is labelled demo.
 */
import { useEffect, useMemo, useState } from 'react';
import { customersApi } from '../services/api';
import { useAuth } from '../hooks/useAuth';
import { useToast } from '../hooks/useToast';
import { CU_AVATARS, DEMO_CUSTOMERS, customerInitials } from '../data/demo';
import type { CustomerHistoryEntry, CustomerWithHistory } from '../types';

function rs(n: number): string {
  return `Rs. ${Math.round(n).toLocaleString('en-IN')}`;
}

/** Mask a phone number the way v18 does: keep only the last 4 digits. */
function maskPhone(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(-4);
  return digits ? `•••• ••• ${digits}` : '•••• ••• ••••';
}

function avatarStyle(index: number): { background: string; color: string } {
  const [background, color] = CU_AVATARS[index % CU_AVATARS.length];
  return { background, color };
}

interface ReceiptState {
  customer: CustomerWithHistory;
  entry: CustomerHistoryEntry;
}

export default function CustomersPage() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [customers, setCustomers] = useState<CustomerWithHistory[]>(DEMO_CUSTOMERS);
  const [source, setSource] = useState<'demo' | 'live'>('demo');
  const [view, setView] = useState<'history' | 'list'>('history');
  const [selectedKey, setSelectedKey] = useState('ayesha');
  const [search, setSearch] = useState('');
  const [dirSearch, setDirSearch] = useState('');
  const [dateFilter, setDateFilter] = useState<'all' | 'dec' | 'nov'>('all');
  const [formOpen, setFormOpen] = useState(false);
  const [formMode, setFormMode] = useState<'add' | 'edit'>('add');
  const [formName, setFormName] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formRef, setFormRef] = useState('');
  const [nameError, setNameError] = useState('');
  const [receipt, setReceipt] = useState<ReceiptState | null>(null);
  const [refSeq, setRefSeq] = useState(413);
  const [addedCount, setAddedCount] = useState(0);

  // Cashiers cannot see customer details in v18 (`custAccessDenied`).
  const accessDenied = user?.role === 'cashier' && view === 'history';

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    customersApi
      .list(controller.signal)
      .then((list) => {
        if (cancelled) return;
        // The API has no purchase-history endpoint, so live customers have
        // an empty history — shown as such, never filled with demo history.
        setCustomers(list.map((c) => ({ ...c, history: [] })));
        setSource('live');
        if (list.length > 0) setSelectedKey(list[0].key);
      })
      .catch(() => {
        if (!cancelled) setSource('demo');
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, []);

  const selected = useMemo(
    () => customers.find((c) => c.key === selectedKey) ?? customers[0] ?? null,
    [customers, selectedKey],
  );

  const listFiltered = useMemo(() => {
    const q = search.toLowerCase().trim();
    return customers.filter(
      (c) =>
        !q || c.name.toLowerCase().includes(q) || c.ref.toLowerCase().includes(q),
    );
  }, [customers, search]);

  const dirFiltered = useMemo(() => {
    const q = dirSearch.toLowerCase().trim();
    return customers.filter(
      (c) =>
        !q || c.name.toLowerCase().includes(q) || c.ref.toLowerCase().includes(q),
    );
  }, [customers, dirSearch]);

  const historyFiltered = useMemo(() => {
    if (!selected) return [];
    return selected.history.filter((h) => dateFilter === 'all' || h.month === dateFilter);
  }, [selected, dateFilter]);

  const kpis = useMemo(() => {
    if (source === 'live') {
      const total = customers.length;
      const avg =
        total > 0 ? Math.round(customers.reduce((s, c) => s + c.spent, 0) / total) : 0;
      return { total, repeat: '—', active: '—', avg: rs(avg) };
    }
    return { total: 184 + addedCount, repeat: '68%', active: '96', avg: 'Rs. 1,420' };
  }, [source, customers, addedCount]);

  function selectCustomer(key: string) {
    setSelectedKey(key);
  }

  function showView(mode: 'history' | 'list') {
    setView(mode);
    setFormOpen(false);
  }

  function openForm(mode: 'add' | 'edit') {
    setFormMode(mode);
    setNameError('');
    if (mode === 'edit' && selected) {
      setFormName(selected.name);
      setFormPhone('');
      setFormRef(selected.ref);
    } else {
      setFormName('');
      setFormPhone('');
      setFormRef(`C-${String(refSeq).padStart(4, '0')}`);
    }
    setFormOpen(true);
  }

  function submitForm(e: React.FormEvent) {
    e.preventDefault();
    const name = formName.trim();
    if (!name) {
      setNameError('Customer name is required.');
      return;
    }
    setNameError('');
    if (source === 'live') {
      // No customer create/update endpoint exists in the API layer.
      showToast(
        'Customer saving is not available on the backend yet — the change was not saved.',
        4000,
      );
      return;
    }
    const phone = formPhone.trim();
    if (formMode === 'edit' && selected) {
      setCustomers((prev) =>
        prev.map((c) =>
          c.key === selected.key
            ? { ...c, name, phone: phone ? maskPhone(phone) : c.phone }
            : c,
        ),
      );
      showToast(`Customer updated — ${name}`);
    } else {
      const key = `cust${Date.now()}`;
      setCustomers((prev) => [
        ...prev,
        {
          key,
          name,
          ref: `C-${String(refSeq).padStart(4, '0')}`,
          phone: phone ? maskPhone(phone) : '•••• ••• ••••',
          orders: 0,
          spent: 0,
          last: '—',
          history: [],
        },
      ]);
      setRefSeq((s) => s + 1);
      setAddedCount((n) => n + 1);
      setSelectedKey(key);
      showToast(`Customer saved — ${name}`);
    }
    setFormOpen(false);
    setView('history');
  }

  function openReceipt(entry: CustomerHistoryEntry) {
    if (selected) setReceipt({ customer: selected, entry });
  }

  const receiptLines = useMemo(() => {
    if (!receipt) return { lines: [] as { label: string; amount: number }[], sub: 0, tax: 0 };
    const { entry } = receipt;
    const sub = Math.round(entry.total / 1.05);
    const tax = entry.total - sub;
    let used = 0;
    const lines = entry.lines.map(([label, amt]) => {
      const amount = amt ?? sub - used;
      used += amount;
      return { label, amount };
    });
    return { lines, sub, tax };
  }, [receipt]);

  return (
    <div className="view active" id="view-customers">
      <div className="cu-topbar">
        <div className="cu-seg" role="group" aria-label="Customer views">
          <button
            type="button"
            className={view === 'history' ? 'active' : ''}
            data-cuview="history"
            onClick={() => showView('history')}
          >
            Customer History
          </button>
          <button
            type="button"
            className={view === 'list' ? 'active' : ''}
            data-cuview="list"
            onClick={() => showView('list')}
          >
            Customer List
          </button>
        </div>
        <button type="button" className="cu-add" id="cuAddBtn" onClick={() => openForm('add')}>
          + Add Customer
        </button>
      </div>
      {source === 'demo' && (
        <p style={{ margin: '0 0 12px' }}>
          <span className="tag amber">Demo data — the backend is unreachable, so these customers are sample data, not live records.</span>
        </p>
      )}
      <div className="cu-kpis">
        <div className="cu-kpi">
          <span className="cu-kpi-ic" style={{ background: '#EDE9FE' }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#7C3AED" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="10" cy="8" r="3.6" /><path d="M3.5 20c.7-3.4 3.3-5.2 6.5-5.2s5.8 1.8 6.5 5.2" /><path d="M16 5.2a3.6 3.6 0 0 1 0 5.9M18.5 15.3c1.1.8 1.9 2 2.2 3.7" /></svg>
          </span>
          <div><div className="cu-kpi-label">Total Customers</div><div className="cu-kpi-value">{kpis.total}</div></div>
        </div>
        <div className="cu-kpi">
          <span className="cu-kpi-ic" style={{ background: '#DBEAFE' }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#2563EB" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M17 2.5 21 6.5l-4 4" /><path d="M3 12.5v-1a5 5 0 0 1 5-5h13" /><path d="m7 21.5-4-4 4-4" /><path d="M21 11.5v1a5 5 0 0 1-5 5H3" /></svg>
          </span>
          <div><div className="cu-kpi-label">Repeat Buyers</div><div className="cu-kpi-value">{kpis.repeat}</div></div>
        </div>
        <div className="cu-kpi">
          <span className="cu-kpi-ic" style={{ background: '#DCFCE7' }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#16A34A" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4.5" width="18" height="17" rx="2.5" /><path d="M8 2.5v4M16 2.5v4M3 9.5h18" /><path d="m9 15.5 2 2 4-4" /></svg>
          </span>
          <div><div className="cu-kpi-label">Active This Month</div><div className="cu-kpi-value">{kpis.active}</div></div>
        </div>
        <div className="cu-kpi">
          <span className="cu-kpi-ic" style={{ background: '#FEF3C7' }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#D97706" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9" /><path d="M12 6.5v11M15 8.6c-.6-.8-1.7-1.2-3-1.2-1.9 0-3.2 1-3.2 2.3 0 3.1 6.4 1.7 6.4 4.6 0 1.3-1.4 2.3-3.2 2.3-1.4 0-2.6-.5-3.2-1.4" /></svg>
          </span>
          <div><div className="cu-kpi-label">Avg. Spend</div><div className="cu-kpi-value">{kpis.avg}</div></div>
        </div>
      </div>

      {accessDenied ? (
        <div id="custDenied" className="errbox">
          You do not have permission to view customer details.{' '}
          <button
            type="button"
            className="btn btn-sm"
            style={{ marginLeft: 8 }}
            onClick={() => showView('list')}
          >
            View customer list
          </button>
        </div>
      ) : (
        <>
          <div id="cuMain" className="cu-md" style={{ display: view === 'history' ? '' : 'none' }}>
            <div className="cu-listcard">
              <label className="cu-search">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#6B7280" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.8-3.8" /></svg>
                <input
                  type="search"
                  id="cuSearch"
                  placeholder="Search name or ID..."
                  aria-label="Search name or ID"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </label>
              <div className="cu-rows" id="cuRows">
                {listFiltered.map((c) => {
                  const idx = customers.findIndex((x) => x.key === c.key);
                  return (
                    <button
                      key={c.key}
                      type="button"
                      className={`cu-row${c.key === selected?.key ? ' selected' : ''}`}
                      onClick={() => selectCustomer(c.key)}
                    >
                      <span className="cu-avatar" style={avatarStyle(idx)}>
                        {customerInitials(c.name)}
                      </span>
                      <span className="cu-row-txt">
                        <b>{c.name}</b>
                        <span className="cu-row-sep">|</span>
                        <span className="cu-row-id">{c.ref}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
              <p className="cu-nomatch" style={{ display: listFiltered.length === 0 ? '' : 'none' }}>
                No customers match your search.
              </p>
            </div>
            <div className="cu-right">
              {selected && (
                <div className="cu-card cu-profile">
                  <div className="cu-prof-head">
                    <div className="cu-prof-left">
                      <span
                        className="cu-avatar lg"
                        style={avatarStyle(customers.findIndex((x) => x.key === selected.key))}
                      >
                        {customerInitials(selected.name)}
                      </span>
                      <div className="cu-prof-txt">
                        <h3>{selected.name}</h3>
                        <p>{selected.ref} · {selected.phone}</p>
                      </div>
                    </div>
                    <button type="button" className="cu-editbtn" onClick={() => openForm('edit')}>
                      Edit
                    </button>
                  </div>
                  <div className="cu-divider" />
                  <div className="cu-stats">
                    <div className="cu-stat"><span>Total Orders</span><b>{selected.orders}</b></div>
                    <div className="cu-stat"><span>Total Spent</span><b>{rs(selected.spent)}</b></div>
                    <div className="cu-stat"><span>Last Visit</span><b>{selected.last}</b></div>
                  </div>
                </div>
              )}
              <div className="cu-card cu-histcard">
                <div className="cu-hist-head">
                  <h3>Purchase History</h3>
                  <select
                    id="cuDateSel"
                    className="cu-datesel"
                    aria-label="Filter purchases by date"
                    value={dateFilter}
                    onChange={(e) => setDateFilter(e.target.value as 'all' | 'dec' | 'nov')}
                  >
                    <option value="all">All Dates ⌄</option>
                    <option value="dec">This Month</option>
                    <option value="nov">Last Month</option>
                  </select>
                </div>
                <div className="cu-tablewrap">
                  <table className="cu-table">
                    <colgroup>
                      <col style={{ width: '17%' }} /><col style={{ width: '23%' }} /><col style={{ width: '15%' }} />
                      <col style={{ width: '16%' }} /><col style={{ width: '15%' }} /><col style={{ width: '14%' }} />
                    </colgroup>
                    <thead><tr><th>Receipt</th><th>Date</th><th>Items</th><th>Payment</th><th>Total</th><th>Action</th></tr></thead>
                    <tbody>
                      {historyFiltered.map((h) => (
                        <tr key={h.id}>
                          <td><b>{h.id}</b></td>
                          <td>{h.date}</td>
                          <td>{h.items} items</td>
                          <td>{h.pay}</td>
                          <td><b>{rs(h.total)}</b></td>
                          <td>
                            <button type="button" className="cu-rcptlink" onClick={() => openReceipt(h)}>
                              Receipt →
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="cu-nomatch" style={{ display: historyFiltered.length === 0 ? '' : 'none' }}>
                  No purchases in this period.
                </p>
              </div>
            </div>
          </div>

          <div id="cuDirectory" style={{ display: view === 'list' ? '' : 'none' }}>
            <div className="cu-card cu-dircard">
              <label className="cu-search cu-dirsearch">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#6B7280" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.8-3.8" /></svg>
                <input
                  type="search"
                  id="cuDirSearch"
                  placeholder="Search name or ID..."
                  aria-label="Search customers"
                  value={dirSearch}
                  onChange={(e) => setDirSearch(e.target.value)}
                />
              </label>
              <div className="cu-tablewrap">
                <table className="cu-table cu-dirtable">
                  <colgroup>
                    <col style={{ width: '26%' }} /><col style={{ width: '13%' }} /><col style={{ width: '19%' }} />
                    <col style={{ width: '11%' }} /><col style={{ width: '16%' }} /><col style={{ width: '15%' }} />
                  </colgroup>
                  <thead><tr><th>Customer</th><th>ID</th><th>Phone</th><th>Orders</th><th>Total Spent</th><th>Last Visit</th></tr></thead>
                  <tbody>
                    {dirFiltered.map((c) => {
                      const idx = customers.findIndex((x) => x.key === c.key);
                      return (
                        <tr
                          key={c.key}
                          className={`cu-dirrow${c.key === selected?.key ? ' selected' : ''}`}
                          tabIndex={0}
                          onClick={() => { selectCustomer(c.key); showView('history'); }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              selectCustomer(c.key);
                              showView('history');
                            }
                          }}
                        >
                          <td>
                            <span className="cu-dirname">
                              <span className="cu-avatar sm" style={avatarStyle(idx)}>
                                {customerInitials(c.name)}
                              </span>
                              <b>{c.name}</b>
                            </span>
                          </td>
                          <td>{c.ref}</td>
                          <td>{c.phone}</td>
                          <td>{c.orders}</td>
                          <td>{rs(c.spent)}</td>
                          <td>{c.last}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="cu-nomatch" style={{ display: dirFiltered.length === 0 ? '' : 'none' }}>
                No customers match your search.
              </p>
            </div>
          </div>
        </>
      )}

      {formOpen && (
        <form className="form-panel cu-formcard open" id="cuForm" onSubmit={submitForm}>
          <button type="button" className="fp-back" onClick={() => setFormOpen(false)}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M19 12H5" /><path d="m12 19-7-7 7-7" /></svg>
            Back
          </button>
          <h4>{formMode === 'edit' && selected ? `Edit customer — ${selected.name}` : 'Add customer'}</h4>
          {formMode === 'edit' && (
            <p className="fp-edit-note">Only the phone number can be changed — the other details are shown as entered.</p>
          )}
          <div className="form-grid">
            <div className="field">
              <label htmlFor="ncuName">Name *</label>
              <input
                type="text"
                id="ncuName"
                placeholder="Customer name"
                value={formName}
                readOnly={formMode === 'edit'}
                onChange={(e) => { setFormName(e.target.value); if (e.target.value.trim()) setNameError(''); }}
              />
              <p className={`ferr${nameError ? ' show' : ''}`}>{nameError || 'Customer name is required.'}</p>
            </div>
            <div className="field">
              <label htmlFor="ncuPhone">Phone</label>
              <input
                type="text"
                id="ncuPhone"
                placeholder={formMode === 'edit' && selected ? `Leave blank to keep ${selected.phone}` : '03xx-xxxxxxx (shown masked)'}
                value={formPhone}
                onChange={(e) => setFormPhone(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="ncuRef">Reference</label>
              <input type="text" id="ncuRef" readOnly value={formRef} />
            </div>
          </div>
          <div className="form-actions">
            <button type="submit" className="btn btn-primary">Save</button>
            <button type="button" className="btn" onClick={() => setFormOpen(false)}>Cancel</button>
          </div>
        </form>
      )}

      {receipt && (
        <div className="modal-back show" id="receiptModal" onClick={(e) => { if (e.target === e.currentTarget) setReceipt(null); }}>
          <div className="modal-card receipt">
            <h4>Green Mart Store</h4>
            <p className="rsub">Receipt {receipt.entry.id} · {receipt.entry.date} · {receipt.entry.pay}</p>
            {receiptLines.lines.map((l, i) => (
              <div className="rline" key={i}>
                <div>{l.label}<span>{receipt.customer.name} · {receipt.entry.date}</span></div>
                <b>{rs(l.amount)}</b>
              </div>
            ))}
            <div className="rtot"><span>Subtotal</span><span>{rs(receiptLines.sub)}</span></div>
            <div className="rtot"><span>GST (5%)</span><span>{rs(receiptLines.tax)}</span></div>
            <div className="rtot grand"><span>Total</span><span>{rs(receipt.entry.total)}</span></div>
            <div style={{ marginTop: 14 }}>
              <button type="button" className="btn btn-primary" style={{ width: '100%' }} onClick={() => setReceipt(null)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
