import { useMemo, useRef, useState } from 'react';
import { useAuth } from '../hooks/useAuth';
import { useToast } from '../hooks/useToast';
import { adjustStock, rs0, useSessionStore } from '../services/sessionStore';

/**
 * Purchases — ported from FYP-polished-v18.html (`#view-suppliers`, "08
 * SUPPLIERS", and `#view-purchasing`, "09 + 10 PURCHASING"). v18 kept these
 * as two separate views; the React router has a single /purchases route, so
 * both sections are stacked on this one page, Suppliers first.
 *
 * SUPPLIERS
 * - Directory list (search + status filter, no-match note with Clear
 *   search) and a detail panel: masked contact, status, latest-order tag,
 *   and the supplier's purchase orders. "View order" scrolls to the
 *   purchasing section; "Compare prices" scrolls there and opens Compare.
 * - Add supplier form; Edit supplier form. Edit-mode field locks exactly
 *   as in v18: Business name and Reference are read-only — only Contact is
 *   editable, left blank to keep the masked number, and a new contact is
 *   stored masked (last four digits only). Business name is required.
 *   Saving an added supplier shows the confirmation toast but, as in v18,
 *   does not add a directory row.
 *
 * PURCHASING — four tabs: Compare Quotations, Purchase Draft, Receive
 * Goods, Approval Review.
 * - Compare: Surf Excel quotations (Supplier A Rs. 422, B Rs. 430, C
 *   Rs. 810 for a different 2 kg pack), order-qty stepper, totals and
 *   comparison bars that follow the qty and the selected quote. Supplier C
 *   ("Different Size") disables Create Draft. Live on-hand / shortfall
 *   come from the session stock, so POS sales and receipts move them.
 * - Draft: line items with qty steppers, remove, add-item (first unused
 *   catalog product), subtotal + Rs. 250 tax/delivery = grand total, Save
 *   Draft, and Submit for Approval (validates at least one item) which
 *   creates the next PO and switches to Approval Review.
 * - Receive Goods: PO search + Pending / Partial / Received filter;
 *   receiving a PO opens a panel with per-line received and damaged
 *   quantities, validated (received within the remaining qty, damaged
 *   within the received qty). Confirming updates the PO status and adds
 *   the good quantity to stock (visible in Inventory, with a movement).
 * - Approval Review: Pending / Approved / Rejected filter, Approve /
 *   Reject per PO (updates the Awaiting Approval KPI), and a PO detail
 *   modal with its line items.
 *
 * All purchase figures are demo data.
 */

interface SupplierOrder {
  id: string;
  date: string;
  statusLabel: string;
  statusClass: 'amber' | '';
  total: string;
  note?: string;
}

interface Supplier {
  key: string;
  name: string;
  ref: string;
  contact: string;
  status: 'Active' | 'Inactive';
  tagLabel: string;
  tagClass: 'amber' | '';
  tagHint: string;
  orders: SupplierOrder[];
}

const INITIAL_SUPPLIERS: Supplier[] = [
  {
    key: 'a',
    name: 'Supplier A',
    ref: 'SUP-01',
    contact: '•••• ••• 3072',
    status: 'Active',
    tagLabel: 'Awaiting receipt',
    tagClass: 'amber',
    tagHint: 'Latest order PO-1048 is approved and awaiting receipt.',
    orders: [
      { id: 'PO-1048', date: '06 Dec 2026', statusLabel: 'Approved — awaiting receipt', statusClass: 'amber', total: 'PKR 5,064', note: '12 packs of Surf Excel 1 kg' },
      { id: 'PO-1031', date: '28 Nov 2026', statusLabel: 'Received', statusClass: '', total: 'PKR 3,200' },
    ],
  },
  {
    key: 'b',
    name: 'Supplier B',
    ref: 'SUP-02',
    contact: '•••• ••• 4418',
    status: 'Active',
    tagLabel: 'Quotations available',
    tagClass: '',
    tagHint: 'Latest quotation: PKR 430 per pack of Surf Excel 1 kg.',
    orders: [],
  },
];

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.charAt(0) ?? '') + (parts.length > 1 ? (parts[parts.length - 1].charAt(0) ?? '') : '')).toUpperCase() || '?';
}

/* ---------------- Purchasing data (v18 PU_QUOTES / PU_CATALOG / PU_DRAFT) ---------------- */

const PU_QUOTES: Record<string, { name: string; price: number }> = {
  a: { name: 'Supplier A', price: 422 },
  b: { name: 'Supplier B', price: 430 },
  c: { name: 'Supplier C', price: 810 },
};

const PU_CATALOG: Record<string, { name: string; rate: number }> = {
  surf: { name: 'Surf Excel 1 kg', rate: 422 },
  oil: { name: 'Cooking Oil 1 L', rate: 480 },
  milk: { name: 'Milk 1 L', rate: 240 },
  sella: { name: 'Sella Rice 1 kg', rate: 265 },
  tea: { name: 'Tapal Tea 250g', rate: 290 },
  lifebuoy: { name: 'Lifebuoy Soap', rate: 82 },
  atta: { name: 'Atta 10 kg', rate: 1320 },
  eggs: { name: 'Eggs (dozen)', rate: 210 },
};

interface DraftLine {
  key: string;
  qty: number;
  rate: number;
  editable: boolean;
}

interface ApprovalRow {
  po: string;
  supplier: string;
  items: number;
  total: number;
  by: string;
  date: string;
  status: 'pending' | 'approved' | 'rejected';
}

interface RecvLine {
  key: string;
  name: string;
  ordered: number;
  received: number;
}

interface RecvOrder {
  po: string;
  supplier: string;
  lines: RecvLine[];
}

const INITIAL_APPROVALS: ApprovalRow[] = [
  { po: 'PO-1025', supplier: 'Supplier A', items: 22, total: 9864, by: 'Ali Raza', date: 'Today', status: 'pending' },
  { po: 'PO-1026', supplier: 'Supplier B', items: 8, total: 3440, by: 'Ali Raza', date: 'Today', status: 'pending' },
];

const INITIAL_PO_ITEMS: Record<string, { name: string; qty: number; rate: number }[]> = {
  'PO-1025': [
    { name: 'Surf Excel 1 kg', qty: 12, rate: 422 },
    { name: 'Cooking Oil 1 L', qty: 10, rate: 480 },
  ],
  'PO-1026': [{ name: 'Surf Excel 1 kg', qty: 8, rate: 430 }],
};

const INITIAL_RECV: RecvOrder[] = [
  { po: 'PO-1024', supplier: 'Supplier A', lines: [
    { key: 'surf', name: 'Surf Excel 1 kg', ordered: 12, received: 0 },
    { key: 'oil', name: 'Cooking Oil 1 L', ordered: 10, received: 0 },
  ] },
  { po: 'PO-1023', supplier: 'Supplier B', lines: [
    { key: 'tea', name: 'Tapal Tea 250g', ordered: 15, received: 15 },
  ] },
  { po: 'PO-1022', supplier: 'Supplier A', lines: [
    { key: 'atta', name: 'Atta 10 kg', ordered: 20, received: 12 },
    { key: 'milk', name: 'Milk 1 L', ordered: 10, received: 0 },
  ] },
];

const PO_SUPPLIER: Record<string, string> = {
  'PO-1025': 'Supplier A',
  'PO-1026': 'Supplier B',
};

type PurTab = 'compare' | 'draft' | 'receive' | 'approval';
type RecvFilter = 'pending' | 'partial' | 'received';
type ApprFilter = 'pending' | 'approved' | 'rejected';

function recvStatus(order: RecvOrder): RecvFilter {
  const total = order.lines.reduce((s, l) => s + l.ordered, 0);
  const rec = order.lines.reduce((s, l) => s + l.received, 0);
  if (rec <= 0) return 'pending';
  return rec >= total ? 'received' : 'partial';
}

export default function PurchasesPage() {
  const { user, demoMode } = useAuth();
  const { showToast } = useToast();
  const { products } = useSessionStore();
  const purchasingRef = useRef<HTMLDivElement>(null);

  const by = user?.username ?? 'Ali Raza';

  /* ---------------- Suppliers ---------------- */
  const [suppliers, setSuppliers] = useState<Supplier[]>(INITIAL_SUPPLIERS);
  const [selSupKey, setSelSupKey] = useState('a');
  const [supView, setSupView] = useState<'details' | 'list'>('details');
  const [supSearch, setSupSearch] = useState('');
  const [supStatus, setSupStatus] = useState('All');
  const [formMode, setFormMode] = useState<'add' | 'edit' | null>(null);
  const [formName, setFormName] = useState('');
  const [formContact, setFormContact] = useState('');
  const [formRef, setFormRef] = useState('');
  const [formNameError, setFormNameError] = useState('');

  const selSupplier = suppliers.find((s) => s.key === selSupKey) ?? suppliers[0];
  const visibleSuppliers = useMemo(
    () =>
      suppliers.filter((s) => {
        const q = supSearch.toLowerCase().trim();
        return (
          (!q || s.name.toLowerCase().includes(q) || s.ref.toLowerCase().includes(q)) &&
          (supStatus === 'All' || s.status === supStatus)
        );
      }),
    [suppliers, supSearch, supStatus],
  );

  function openAddSupplier() {
    setFormMode('add');
    setFormName('');
    setFormContact('');
    setFormRef('');
    setFormNameError('');
  }

  function openEditSupplier() {
    if (!selSupplier) return;
    setFormMode('edit');
    setFormName(selSupplier.name);
    // The masked contact is shown as a hint only — the field stays empty so
    // a mask can never be submitted as the real contact (v18 behaviour).
    setFormContact('');
    setFormRef(selSupplier.ref);
    setFormNameError('');
  }

  function handleSupplierSubmit(e: React.FormEvent) {
    e.preventDefault();
    const name = formName.trim();
    if (!name) {
      setFormNameError('Enter a business name.');
      return;
    }
    if (formMode === 'edit' && selSupplier) {
      const contact = formContact.trim();
      setSuppliers((prev) =>
        prev.map((s) =>
          s.key === selSupplier.key
            ? {
                ...s,
                name,
                contact: contact
                  ? `•••• ••• ${contact.replace(/\D/g, '').slice(-4)}`
                  : s.contact,
              }
            : s,
        ),
      );
      showToast(`Supplier updated — ${name}`);
    } else {
      showToast(`Supplier saved — ${name}`);
    }
    setFormMode(null);
    setSupView('details');
  }

  function scrollToPurchasing(tab?: PurTab) {
    if (tab) setPurTab(tab);
    purchasingRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  /* ---------------- Purchasing ---------------- */
  const [purTab, setPurTab] = useState<PurTab>('compare');
  const [puQty, setPuQty] = useState(12);
  const [puSel, setPuSel] = useState('a');
  const [draft, setDraft] = useState<DraftLine[]>([
    { key: 'surf', qty: 12, rate: 422, editable: false },
    { key: 'oil', qty: 10, rate: 480, editable: false },
  ]);
  const [draftSupplier, setDraftSupplier] = useState('a');
  const [draftDate, setDraftDate] = useState('2026-12-10');
  const [draftMsg, setDraftMsg] = useState('');
  const [approvals, setApprovals] = useState<ApprovalRow[]>(INITIAL_APPROVALS);
  const [poItems, setPoItems] = useState(INITIAL_PO_ITEMS);
  const [poSupplier, setPoSupplier] = useState<Record<string, string>>(PO_SUPPLIER);
  const [apprFilter, setApprFilter] = useState<ApprFilter>('pending');
  const [puAwait, setPuAwait] = useState(2);
  const [puPoSeq, setPuPoSeq] = useState(1026);
  const [poModal, setPoModal] = useState<string | null>(null);
  const [recvOrders, setRecvOrders] = useState<RecvOrder[]>(INITIAL_RECV);
  const [recvFilter, setRecvFilter] = useState<RecvFilter>('pending');
  const [recvSearch, setRecvSearch] = useState('');
  const [recvPanelPo, setRecvPanelPo] = useState<string | null>(null);
  const [recvQtys, setRecvQtys] = useState<number[]>([]);
  const [recvDmgs, setRecvDmgs] = useState<number[]>([]);
  const [recvErr, setRecvErr] = useState('');
  const [recvDone, setRecvDone] = useState('');
  const [toReceive, setToReceive] = useState(1);

  const surfOnHand = products.find((p) => p.key === 'surf')?.stock ?? 6;
  const surfShortfall = Math.max(0, 10 - surfOnHand);

  // Compare tab derived values (v18 purRecalc).
  const qtyVal = Number.isInteger(puQty) && puQty >= 1 ? puQty : 0;
  const totalA = qtyVal * PU_QUOTES.a.price;
  const totalB = qtyVal * PU_QUOTES.b.price;
  const compareBase = Math.max(totalA, totalB, 1);
  const compareSave = Math.abs(PU_QUOTES.b.price - PU_QUOTES.a.price) * qtyVal;

  function handleCreateDraft() {
    if (puSel === 'c') return;
    setDraftSupplier(puSel);
    const rate = PU_QUOTES[puSel].price;
    const q = qtyVal || 12;
    setDraft((prev) => {
      const found = prev.some((r) => r.key === 'surf');
      if (found) return prev.map((r) => (r.key === 'surf' ? { ...r, qty: q, rate } : r));
      return [{ key: 'surf', qty: q, rate, editable: false }, ...prev];
    });
    setDraftMsg('');
    setPurTab('draft');
  }

  const draftSubtotal = draft.reduce((s, r) => s + r.qty * r.rate, 0);
  const draftGrand = draftSubtotal + 250;

  function handleAddDraftItem() {
    const used = new Set(draft.map((r) => r.key));
    const next = Object.keys(PU_CATALOG).find((k) => !used.has(k));
    if (!next) {
      setDraftMsg('All products are already in the draft.');
      return;
    }
    setDraft((prev) => [...prev, { key: next, qty: 1, rate: PU_CATALOG[next].rate, editable: true }]);
    setDraftMsg('');
  }

  function handleSubmitDraft() {
    if (draft.length === 0) {
      setDraftMsg('Add at least one item before submitting.');
      return;
    }
    const nextSeq = puPoSeq + 1;
    setPuPoSeq(nextSeq);
    const po = `PO-${nextSeq}`;
    const supName = PU_QUOTES[draftSupplier]?.name ?? 'Supplier A';
    const items = draft.reduce((s, r) => s + r.qty, 0);
    setPoSupplier((prev) => ({ ...prev, [po]: supName }));
    setPoItems((prev) => ({
      ...prev,
      [po]: draft.map((r) => ({ name: PU_CATALOG[r.key].name, qty: r.qty, rate: r.rate })),
    }));
    setApprovals((prev) => [
      ...prev,
      { po, supplier: supName, items, total: draftSubtotal, by: 'Ali Raza', date: 'Today', status: 'pending' },
    ]);
    setPuAwait((v) => v + 1);
    setDraftMsg(`Submitted. ${po} is now pending approval.`);
    setApprFilter('pending');
    setPurTab('approval');
  }

  const pendingApprovals = approvals.filter((r) => r.status === 'pending').length;

  function decidePo(po: string, ok: boolean) {
    const row = approvals.find((r) => r.po === po);
    if (!row || row.status !== 'pending') return;
    setPuAwait((v) => Math.max(0, v - 1));
    setApprovals((prev) =>
      prev.map((r) => (r.po === po ? { ...r, status: ok ? 'approved' : 'rejected' } : r)),
    );
    setPoModal(null);
  }

  const visibleApprovals = approvals.filter((r) => r.status === apprFilter);

  function openRecvPanel(po: string) {
    const order = recvOrders.find((o) => o.po === po);
    if (!order) return;
    setRecvPanelPo(po);
    setRecvQtys(order.lines.map((l) => l.ordered - l.received));
    setRecvDmgs(order.lines.map(() => 0));
    setRecvErr('');
    setRecvDone('');
  }

  function confirmRecv(po: string) {
    const order = recvOrders.find((o) => o.po === po);
    if (!order) return;
    let bad = '';
    const plan: { line: RecvLine; recv: number; dmg: number }[] = [];
    order.lines.forEach((l, i) => {
      const remaining = l.ordered - l.received;
      const rq = recvQtys[i] ?? 0;
      const dg = recvDmgs[i] ?? 0;
      if (!Number.isInteger(rq) || rq < 0 || rq > remaining) {
        bad = `Received quantity for ${l.name} must be between 0 and ${remaining}.`;
      } else if (!Number.isInteger(dg) || dg < 0 || dg > rq) {
        bad = `Damaged quantity for ${l.name} cannot exceed the received quantity.`;
      } else {
        plan.push({ line: l, recv: rq, dmg: dg });
      }
    });
    if (bad) {
      setRecvErr(bad);
      return;
    }
    setRecvErr('');
    const wasStatus = recvStatus(order);
    plan.forEach((p) => {
      if (p.recv <= 0) return;
      const good = p.recv - p.dmg;
      if (good > 0) {
        adjustStock(p.line.key, good, { type: 'receiving', reason: `${po} receipt`, by });
      }
    });
    const updated: RecvOrder = {
      ...order,
      lines: order.lines.map((l, i) => ({ ...l, received: l.received + (plan[i]?.recv ?? 0) })),
    };
    setRecvOrders((prev) => prev.map((o) => (o.po === po ? updated : o)));
    const st = recvStatus(updated);
    if (st === 'received' && wasStatus !== 'received') {
      setToReceive((v) => Math.max(0, v - 1));
    }
    setRecvDone(`Receipt confirmed. ${po} is now ${st === 'received' ? 'Received' : 'Partial'}. Stock has been updated.`);
  }

  const visibleRecv = recvOrders.filter((o) => {
    const digits = recvSearch.replace(/\D/g, '');
    return recvStatus(o) === recvFilter && (!digits || o.po.replace(/\D/g, '').includes(digits));
  });

  return (
    <div className="view active" id="view-purchasing">
      {demoMode && (
        <p className="hint" style={{ margin: '0 0 12px' }}>
          Demo data — suppliers and purchase orders are prototype data, not live backend data.
        </p>
      )}

      {/* ---------- 08 SUPPLIERS ---------- */}
      <div id="view-suppliers">
        <div className="view-head">
          <div>
            <h3>Suppliers</h3>
            <p>Supplier directory. References only — contact details are masked.</p>
          </div>
          <button className="btn btn-primary" id="supAddBtn" onClick={openAddSupplier}>
            Add supplier
          </button>
        </div>
        <div className="viewswitch" role="group" aria-label="Supplier views">
          <span className="vs-label">View</span>
          <button
            className={`vs-btn${supView === 'details' ? ' active' : ''}`}
            onClick={() => setSupView('details')}
          >
            Supplier details
          </button>
          <button
            className={`vs-btn${supView === 'list' ? ' active' : ''}`}
            onClick={() => setSupView('list')}
          >
            Supplier list
          </button>
        </div>
        <div className={`split split-40${supView === 'list' ? ' split-single' : ''}`} id="supMain">
          <div>
            <div className="toolbar">
              <div className="field" style={{ flex: 1, minWidth: 150 }}>
                <label htmlFor="supSearch">Search suppliers</label>
                <input
                  type="search"
                  id="supSearch"
                  placeholder="Search suppliers"
                  value={supSearch}
                  onChange={(e) => setSupSearch(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="supStatus">Status</label>
                <select id="supStatus" value={supStatus} onChange={(e) => setSupStatus(e.target.value)}>
                  <option>All</option>
                  <option>Active</option>
                  <option>Inactive</option>
                </select>
              </div>
            </div>
            <div className="table-wrap no-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Supplier</th>
                    <th>Reference</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleSuppliers.map((s) => (
                    <tr
                      key={s.key}
                      className={`clickable${s.key === selSupKey ? ' selected' : ''}`}
                      onClick={() => {
                        setSelSupKey(s.key);
                        setSupView('details');
                      }}
                    >
                      <td>
                        <span className="pcell">
                          <span className="init-tile">{initials(s.name)}</span>
                          <b>{s.name}</b>
                        </span>
                      </td>
                      <td>{s.ref}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {visibleSuppliers.length === 0 && (
              <p className="hint" id="supNoMatch" style={{ marginTop: 10 }}>
                No suppliers match “<span id="supNoMatchQ">{supSearch.trim()}</span>”.{' '}
                <button
                  className="btn btn-quiet btn-sm"
                  id="supClearSearch"
                  onClick={() => setSupSearch('')}
                >
                  Clear search
                </button>
              </p>
            )}
          </div>
          {supView === 'details' && selSupplier && (
            <div className="panel" id="supDetail">
              <h4 id="sdName" style={{ fontSize: 18 }}>
                {selSupplier.name}
              </h4>
              <p style={{ marginTop: 6 }} id="sdTagWrap">
                <span className={`tag${selSupplier.tagClass ? ` ${selSupplier.tagClass}` : ''}`}>
                  {selSupplier.tagLabel}
                </span>{' '}
                <span className="hint">{selSupplier.tagHint}</span>
              </p>
              <div className="kv" style={{ marginTop: 8 }}>
                <div className="row">
                  <span>Business reference</span>
                  <b id="sdRef">{selSupplier.ref}</b>
                </div>
                <div className="row">
                  <span>Contact</span>
                  <b id="sdContact">{selSupplier.contact}</b>
                </div>
                <div className="row">
                  <span>Status</span>
                  <b id="sdStatus">{selSupplier.status}</b>
                </div>
              </div>
              <div id="supOrders">
                <p className="label11" style={{ margin: '14px 0 6px' }}>
                  Orders
                </p>
                {selSupplier.orders.map((o) => (
                  <div
                    key={o.id}
                    style={{ border: '1px solid var(--border2)', borderRadius: 10, padding: 12, marginBottom: 10 }}
                  >
                    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'baseline' }}>
                      <b>{o.id}</b>
                      <span className="hint">{o.date}</span>
                      <span className={`tag${o.statusClass ? ` ${o.statusClass}` : ''}`}>{o.statusLabel}</span>
                      <b style={{ marginLeft: 'auto' }}>{o.total}</b>
                    </div>
                    {o.note && <p style={{ marginTop: 6 }}>{o.note}</p>}
                    <button
                      className="btn btn-primary btn-sm"
                      style={{ marginTop: 8 }}
                      onClick={() => scrollToPurchasing('approval')}
                    >
                      View order
                    </button>
                  </div>
                ))}
              </div>
              {selSupplier.orders.length === 0 && (
                <p className="hint" id="supNoOrders" style={{ marginTop: 14 }}>
                  No purchase orders yet.
                </p>
              )}
              <div style={{ display: 'flex', gap: 6, marginTop: 14, flexWrap: 'wrap' }}>
                <button className="btn btn-quiet btn-sm" onClick={openEditSupplier}>
                  Edit supplier
                </button>
                <button className="btn btn-quiet btn-sm" onClick={() => scrollToPurchasing('compare')}>
                  Compare prices
                </button>
              </div>
            </div>
          )}
        </div>

        {formMode && (
          <form className="form-panel open" id="supForm" onSubmit={handleSupplierSubmit} noValidate>
            <button
              type="button"
              className="fp-back"
              onClick={() => {
                setFormMode(null);
                setSupView('details');
              }}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M19 12H5" />
                <path d="m12 19-7-7 7-7" />
              </svg>
              Back
            </button>
            <h4 style={{ marginBottom: 12 }} id="supFormTitle">
              {formMode === 'edit' ? `Edit supplier — ${selSupplier?.name ?? ''}` : 'Add supplier'}
            </h4>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="nsName">Business name *</label>
                <input
                  type="text"
                  id="nsName"
                  placeholder="Supplier name"
                  value={formName}
                  readOnly={formMode === 'edit'}
                  onChange={(e) => {
                    setFormName(e.target.value);
                    setFormNameError('');
                  }}
                />
                {formNameError && (
                  <p className="ferr show">{formNameError}</p>
                )}
              </div>
              <div className="field">
                <label htmlFor="nsContact">Contact</label>
                <input
                  type="text"
                  id="nsContact"
                  placeholder={
                    formMode === 'edit' && selSupplier
                      ? `Leave blank to keep ${selSupplier.contact}`
                      : 'Phone (stored masked)'
                  }
                  value={formContact}
                  onChange={(e) => setFormContact(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="nsRef">Reference</label>
                <input
                  type="text"
                  id="nsRef"
                  placeholder="e.g. SUP-03"
                  value={formRef}
                  readOnly={formMode === 'edit'}
                  onChange={(e) => setFormRef(e.target.value)}
                />
              </div>
            </div>
            <div className="form-actions">
              <button type="submit" className="btn btn-primary">
                Save
              </button>
              <button
                type="button"
                className="btn"
                id="supFormCancel"
                onClick={() => {
                  setFormMode(null);
                  setSupView('details');
                }}
              >
                Cancel
              </button>
            </div>
          </form>
        )}
      </div>

      {/* ---------- 09 + 10 PURCHASING ---------- */}
      <div id="purMain" ref={purchasingRef} style={{ marginTop: 28 }}>
        <div className="pu-topbar">
          <div className="pu-tabs" role="group" aria-label="Purchasing views">
            {(['compare', 'draft', 'receive', 'approval'] as PurTab[]).map((t) => (
              <button
                key={t}
                type="button"
                className={purTab === t ? 'active' : ''}
                onClick={() => setPurTab(t)}
              >
                {t === 'compare'
                  ? 'Compare Quotations'
                  : t === 'draft'
                    ? 'Purchase Draft'
                    : t === 'receive'
                      ? 'Receive Goods'
                      : 'Approval Review'}
              </button>
            ))}
          </div>
          <button type="button" className="pu-new" id="puNewOrderBtn" onClick={() => setPurTab('draft')}>
            + New Order
          </button>
        </div>
        <div className="pu-kpis">
          <div className="pu-kpi">
            <span>Pending Orders</span>
            <b id="puKpiPending">03</b>
          </div>
          <div className="pu-kpi">
            <span>Awaiting Approval</span>
            <b id="puKpiAwait">{String(puAwait).padStart(2, '0')}</b>
          </div>
          <div className="pu-kpi">
            <span>To Receive</span>
            <b id="puKpiReceive">{String(toReceive).padStart(2, '0')}</b>
          </div>
          <div className="pu-kpi">
            <span>Monthly Spend</span>
            <b>Rs. 142.5k</b>
          </div>
        </div>

        {purTab === 'compare' && (
          <div id="purCompare">
            <div className="pu-prodbar">
              <div>
                <div className="pu-prodname">Surf Excel 1 kg</div>
                <div className="pu-prodsku">SKU: HH-2001</div>
                <div className="pu-chips">
                  <span className="pu-chip">
                    On Hand: <span>{surfOnHand}</span>
                  </span>
                  <span className="pu-chip">Min: 10</span>
                  <span className="pu-chip">Shortfall: {surfShortfall}</span>
                </div>
              </div>
              <div className="pu-qtywrap">
                <label htmlFor="puQty">Order Qty</label>
                <div className="pu-stepper">
                  <button
                    type="button"
                    id="puQtyMinus"
                    aria-label="One less"
                    onClick={() => setPuQty((q) => Math.max(1, (Number.isInteger(q) ? q : 1) - 1))}
                  >
                    −
                  </button>
                  <input
                    type="number"
                    id="puQty"
                    value={puQty}
                    min={1}
                    step={1}
                    aria-label="Order quantity"
                    onChange={(e) => setPuQty(parseInt(e.target.value, 10))}
                  />
                  <button
                    type="button"
                    id="puQtyPlus"
                    aria-label="One more"
                    onClick={() => setPuQty((q) => (Number.isInteger(q) ? q : 0) + 1)}
                  >
                    +
                  </button>
                </div>
              </div>
            </div>
            <div className="pu-compare-grid">
              <div className="pu-card">
                <h3>Supplier Quotations</h3>
                <div className="pu-tablewrap">
                  <table className="pu-table">
                    <thead>
                      <tr>
                        <th>Select</th>
                        <th>Supplier</th>
                        <th>Rate</th>
                        <th>Total</th>
                        <th>Terms</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr className={`pu-qrow${puSel === 'a' ? ' selected' : ''}`} onClick={() => setPuSel('a')}>
                        <td>
                          <span className={`pu-radio${puSel === 'a' ? ' on' : ''}`} aria-hidden="true" />
                        </td>
                        <td>
                          <b>Supplier A</b>
                          <span className="pu-bestpill">Best Price</span>
                        </td>
                        <td>Rs. 422</td>
                        <td id="puTotalA">
                          <b>{rs0(totalA)}</b>
                        </td>
                        <td>Same Terms</td>
                      </tr>
                      <tr className={`pu-qrow${puSel === 'b' ? ' selected' : ''}`} onClick={() => setPuSel('b')}>
                        <td>
                          <span className={`pu-radio${puSel === 'b' ? ' on' : ''}`} aria-hidden="true" />
                        </td>
                        <td>
                          <b>Supplier B</b>
                        </td>
                        <td>Rs. 430</td>
                        <td id="puTotalB">{rs0(totalB)}</td>
                        <td>Same Terms</td>
                      </tr>
                      <tr
                        className={`pu-qrow muted${puSel === 'c' ? ' selected' : ''}`}
                        onClick={() => setPuSel('c')}
                      >
                        <td>
                          <span className={`pu-radio${puSel === 'c' ? ' on' : ''}`} aria-hidden="true" />
                        </td>
                        <td>
                          <b>Supplier C</b>
                        </td>
                        <td>Rs. 810</td>
                        <td>2 kg pack</td>
                        <td>Different Size</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
                <div className="pu-compare-footer">
                  <span className="pu-savepill" id="puSavePill">
                    {puSel === 'c'
                      ? 'Different Size'
                      : puSel === 'a'
                        ? `Save ${rs0(compareSave)}`
                        : `Pay ${rs0(compareSave)} more`}
                  </span>
                  <button
                    type="button"
                    className={`pu-btn-primary${puSel === 'c' ? ' disabled' : ''}`}
                    id="puCreateDraftBtn"
                    disabled={puSel === 'c'}
                    onClick={handleCreateDraft}
                  >
                    Create Draft PO →
                  </button>
                </div>
              </div>
              <div className="pu-card">
                <h3>Price Comparison</h3>
                <div className="pu-chart">
                  <div className="pu-bar-col">
                    <span className="pu-bar-val" id="puBarValA">
                      {rs0(totalA)}
                    </span>
                    <div
                      className="pu-bar"
                      id="puBarA"
                      style={{
                        height: `${Math.round((totalA / compareBase) * 150)}px`,
                        background: puSel === 'a' ? '#16A34A' : '#CBD5CE',
                      }}
                    />
                    <span className="pu-bar-lab">Supplier A</span>
                  </div>
                  <div className="pu-bar-col">
                    <span className="pu-bar-val" id="puBarValB">
                      {rs0(totalB)}
                    </span>
                    <div
                      className="pu-bar"
                      id="puBarB"
                      style={{
                        height: `${Math.round((totalB / compareBase) * 150)}px`,
                        background: puSel === 'b' ? '#16A34A' : '#CBD5CE',
                      }}
                    />
                    <span className="pu-bar-lab">Supplier B</span>
                  </div>
                </div>
                <div style={{ textAlign: 'center', marginTop: 10 }}>
                  <span className="pu-savepill" id="puSavePill2">
                    {puSel === 'c' ? 'Different Size' : `Save ${rs0(compareSave)}`}
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}

        {purTab === 'draft' && (
          <div id="purDraft">
            <div className="pu-draft-grid">
              <div className="pu-card">
                <h3>Draft PO Items</h3>
                <div className="pu-draft-meta">
                  <div className="field">
                    <label htmlFor="puDraftSupplier">Supplier</label>
                    <select
                      id="puDraftSupplier"
                      value={draftSupplier}
                      onChange={(e) => setDraftSupplier(e.target.value)}
                    >
                      <option value="a">Supplier A</option>
                      <option value="b">Supplier B</option>
                      <option value="c">Supplier C</option>
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="puDraftDate">Expected Date</label>
                    <input
                      type="date"
                      id="puDraftDate"
                      value={draftDate}
                      onChange={(e) => setDraftDate(e.target.value)}
                    />
                  </div>
                </div>
                <div className="pu-tablewrap">
                  <table className="pu-table">
                    <thead>
                      <tr>
                        <th>Product</th>
                        <th>Qty</th>
                        <th>Rate</th>
                        <th>Total</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody id="puDraftRows">
                      {draft.map((r, i) => (
                        <tr key={`${r.key}-${i}`}>
                          <td>
                            {r.editable ? (
                              <select
                                className="pu-prodselect"
                                aria-label="Choose product"
                                value={r.key}
                                onChange={(e) => {
                                  const key = e.target.value;
                                  setDraft((prev) =>
                                    prev.map((row, idx) =>
                                      idx === i
                                        ? { ...row, key, rate: PU_CATALOG[key].rate }
                                        : row,
                                    ),
                                  );
                                }}
                              >
                                {Object.keys(PU_CATALOG).map((k) => (
                                  <option key={k} value={k}>
                                    {PU_CATALOG[k].name}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <b>{PU_CATALOG[r.key].name}</b>
                            )}
                          </td>
                          <td>
                            <span className="pu-qtycell">
                              <button
                                type="button"
                                aria-label="One less"
                                onClick={() =>
                                  setDraft((prev) =>
                                    prev.map((row, idx) =>
                                      idx === i ? { ...row, qty: Math.max(1, row.qty - 1) } : row,
                                    ),
                                  )
                                }
                              >
                                −
                              </button>
                              <b>{r.qty}</b>
                              <button
                                type="button"
                                aria-label="One more"
                                onClick={() =>
                                  setDraft((prev) =>
                                    prev.map((row, idx) =>
                                      idx === i ? { ...row, qty: row.qty + 1 } : row,
                                    ),
                                  )
                                }
                              >
                                +
                              </button>
                            </span>
                          </td>
                          <td>{rs0(r.rate)}</td>
                          <td>
                            <b>{rs0(r.qty * r.rate)}</b>
                          </td>
                          <td>
                            <button
                              type="button"
                              className="pu-trash"
                              aria-label="Remove item"
                              onClick={() => setDraft((prev) => prev.filter((_, idx) => idx !== i))}
                            >
                              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2m2 0v14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V6" />
                              </svg>
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <button type="button" className="pu-additem" id="puAddItemBtn" onClick={handleAddDraftItem}>
                  + Add Item
                </button>
              </div>
              <div className="pu-card">
                <h3>Order Summary</h3>
                <div className="pu-sumrow">
                  <span>Subtotal</span>
                  <b id="puSubTotal">{rs0(draftSubtotal)}</b>
                </div>
                <div className="pu-sumrow">
                  <span>Tax / Delivery</span>
                  <b>Rs. 250</b>
                </div>
                <div className="pu-sumrow grand">
                  <span>Grand Total</span>
                  <b id="puGrandTotal">{rs0(draftGrand)}</b>
                </div>
                <div style={{ marginTop: 16 }}>
                  <button
                    type="button"
                    className="pu-btn-outline"
                    id="puSaveDraftBtn"
                    onClick={() => {
                      setDraftMsg('Draft saved. Stock has not changed.');
                      showToast('Draft saved');
                    }}
                  >
                    Save Draft
                  </button>{' '}
                  <button
                    type="button"
                    className="pu-btn-primary wide"
                    id="puSubmitBtn"
                    onClick={handleSubmitDraft}
                  >
                    Submit for Approval →
                  </button>
                </div>
                {draftMsg && (
                  <p className="hint" id="puDraftMsg" style={{ marginTop: 10 }} role="status">
                    {draftMsg.startsWith('Submitted.') ? (
                      <>
                        <b>Submitted.</b> {draftMsg.replace(/^Submitted\. /, '')}
                      </>
                    ) : draftMsg.startsWith('Draft saved.') ? (
                      <>
                        <b>Draft saved.</b> Stock has not changed.
                      </>
                    ) : (
                      draftMsg
                    )}
                  </p>
                )}
              </div>
            </div>
          </div>
        )}

        {purTab === 'receive' && (
          <div id="purReceive">
            <div className="pu-recv-wrap">
              <div className="pu-card">
                <div className="pu-recv-head">
                  <label className="pu-search">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#6B7280" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                      <circle cx="11" cy="11" r="7" />
                      <path d="m20 20-3.8-3.8" />
                    </svg>
                    <input
                      type="search"
                      id="puRecvSearch"
                      placeholder="PO #1024..."
                      aria-label="Search purchase orders"
                      value={recvSearch}
                      onChange={(e) => setRecvSearch(e.target.value)}
                    />
                  </label>
                  <div className="pu-statusseg" id="puRecvSeg" role="group" aria-label="Receive filter">
                    {(['pending', 'partial', 'received'] as RecvFilter[]).map((f) => (
                      <button
                        key={f}
                        type="button"
                        className={recvFilter === f ? 'active' : ''}
                        onClick={() => setRecvFilter(f)}
                      >
                        {f === 'pending' ? 'Pending' : f === 'partial' ? 'Partial' : 'Received'}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="pu-tablewrap">
                  <table className="pu-table">
                    <thead>
                      <tr>
                        <th>PO #</th>
                        <th>Supplier</th>
                        <th>Ordered</th>
                        <th>Received</th>
                        <th>Status</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody id="puRecvRows">
                      {visibleRecv.map((o) => {
                        const st = recvStatus(o);
                        const ordered = o.lines.reduce((s, l) => s + l.ordered, 0);
                        const received = o.lines.reduce((s, l) => s + l.received, 0);
                        return (
                          <tr key={o.po} data-purecv={o.po} data-pustatus={st}>
                            <td>
                              <b>{o.po}</b>
                            </td>
                            <td>{o.supplier}</td>
                            <td>{ordered} items</td>
                            <td className="pu-recvd">{received}</td>
                            <td>
                              <span className={`pu-pill ${st}`}>
                                {st === 'received' ? 'Received' : st === 'partial' ? 'Partial' : 'Pending'}
                              </span>
                            </td>
                            <td>
                              {st !== 'received' && (
                                <button
                                  type="button"
                                  className="pu-btn-primary sm"
                                  onClick={() => openRecvPanel(o.po)}
                                >
                                  Receive
                                </button>
                              )}
                              {st === 'received' && '—'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <div id="puRecvPanel">
                  {recvPanelPo &&
                    (() => {
                      const order = recvOrders.find((o) => o.po === recvPanelPo);
                      if (!order) return null;
                      if (recvDone) {
                        return (
                          <div className="pu-recv-panel">
                            <b>Receipt confirmed.</b> {recvDone.replace(/^Receipt confirmed\. /, '')}
                          </div>
                        );
                      }
                      return (
                        <div className="pu-recv-panel">
                          <div className="pu-recv-panel-head">
                            <b>Receive — {order.po}</b>
                            <span>{order.supplier}</span>
                          </div>
                          <div className="pu-tablewrap">
                            <table className="pu-table">
                              <thead>
                                <tr>
                                  <th>Product</th>
                                  <th>Ordered Qty</th>
                                  <th>Received Qty</th>
                                  <th>Damaged</th>
                                </tr>
                              </thead>
                              <tbody>
                                {order.lines.map((l, i) => {
                                  const remaining = l.ordered - l.received;
                                  return (
                                    <tr key={l.key}>
                                      <td>{l.name}</td>
                                      <td>{l.ordered}</td>
                                      <td>
                                        <input
                                          type="number"
                                          className="pu-recvqty"
                                          value={recvQtys[i] ?? remaining}
                                          min={0}
                                          max={remaining}
                                          aria-label="Received quantity"
                                          onChange={(e) =>
                                            setRecvQtys((prev) => {
                                              const next = [...prev];
                                              next[i] = parseInt(e.target.value, 10);
                                              return next;
                                            })
                                          }
                                        />
                                      </td>
                                      <td>
                                        <input
                                          type="number"
                                          className="pu-recvdmg"
                                          value={recvDmgs[i] ?? 0}
                                          min={0}
                                          aria-label="Damaged quantity"
                                          onChange={(e) =>
                                            setRecvDmgs((prev) => {
                                              const next = [...prev];
                                              next[i] = parseInt(e.target.value, 10);
                                              return next;
                                            })
                                          }
                                        />
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                          {recvErr && (
                            <p className="ferr show" id="puRecvErr">
                              {recvErr}
                            </p>
                          )}
                          <div className="pu-recv-actions">
                            <button
                              type="button"
                              className="pu-btn-primary"
                              id="puRecvConfirm"
                              onClick={() => confirmRecv(order.po)}
                            >
                              Confirm &amp; Update Stock ✓
                            </button>
                            <button
                              type="button"
                              className="pu-btn-outline"
                              id="puRecvCancel"
                              onClick={() => {
                                setRecvPanelPo(null);
                                setRecvDone('');
                              }}
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      );
                    })()}
                </div>
              </div>
            </div>
          </div>
        )}

        {purTab === 'approval' && (
          <div id="purApproval">
            <div className="pu-appr-wrap">
              <div className="pu-card">
                <div className="pu-recv-head">
                  <div className="pu-pills" role="group" aria-label="Approval filter">
                    {(['pending', 'approved', 'rejected'] as ApprFilter[]).map((f) => (
                      <button
                        key={f}
                        type="button"
                        className={apprFilter === f ? 'active' : ''}
                        onClick={() => setApprFilter(f)}
                      >
                        {f === 'pending' ? (
                          <>
                            Pending (<span id="puPendingCount">{pendingApprovals}</span>)
                          </>
                        ) : f === 'approved' ? (
                          'Approved'
                        ) : (
                          'Rejected'
                        )}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="pu-tablewrap">
                  <table className="pu-table">
                    <thead>
                      <tr>
                        <th>PO #</th>
                        <th>Supplier</th>
                        <th>Items</th>
                        <th>Total</th>
                        <th>Requested By</th>
                        <th>Date</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody id="puApprRows">
                      {visibleApprovals.map((r) => (
                        <tr
                          key={r.po}
                          data-puappr={r.po}
                          data-puastatus={r.status}
                          onClick={() => setPoModal(r.po)}
                          style={{ cursor: 'pointer' }}
                        >
                          <td>
                            <b>{r.po}</b>
                          </td>
                          <td>{r.supplier}</td>
                          <td>{r.items}</td>
                          <td>{rs0(r.total)}</td>
                          <td>{r.by}</td>
                          <td>{r.date}</td>
                          <td
                            className="pu-actions-cell"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {r.status === 'pending' ? (
                              <>
                                <button
                                  type="button"
                                  className="pu-btn-approve"
                                  onClick={() => decidePo(r.po, true)}
                                >
                                  Approve ✓
                                </button>
                                <button
                                  type="button"
                                  className="pu-btn-reject"
                                  onClick={() => decidePo(r.po, false)}
                                >
                                  Reject ✕
                                </button>
                              </>
                            ) : (
                              <span className={`pu-pill ${r.status}`}>
                                {r.status === 'approved' ? 'Approved' : 'Rejected'}
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {visibleApprovals.length === 0 && (
                  <p className="iv-nomatch" id="puApprEmpty">
                    No orders in this view.
                  </p>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {poModal &&
        (() => {
          const row = approvals.find((r) => r.po === poModal);
          const items = poItems[poModal] ?? [];
          const total = items.reduce((s, l) => s + l.qty * l.rate, 0);
          const pending = row?.status === 'pending';
          return (
            <div
              className="modal-back show"
              id="puPoModal"
              role="dialog"
              aria-modal="true"
              onClick={(e) => {
                if (e.target === e.currentTarget) setPoModal(null);
              }}
            >
              <div className="modal-card" id="puPoBody" style={{ maxWidth: 440 }}>
                <h4>
                  {poModal} — {poSupplier[poModal] ?? ''}
                </h4>
                <div className="pu-tablewrap" style={{ marginTop: 12 }}>
                  <table className="pu-table">
                    <thead>
                      <tr>
                        <th>Product</th>
                        <th>Qty</th>
                        <th>Rate</th>
                        <th>Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {items.map((l) => (
                        <tr key={l.name}>
                          <td>{l.name}</td>
                          <td>{l.qty}</td>
                          <td>{rs0(l.rate)}</td>
                          <td>
                            <b>{rs0(l.qty * l.rate)}</b>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="pu-sumrow grand">
                  <span>Grand Total</span>
                  <b>{rs0(total)}</b>
                </div>
                <div style={{ display: 'flex', gap: 8, marginTop: 16, flexWrap: 'wrap' }}>
                  {pending && (
                    <>
                      <button
                        type="button"
                        className="btn btn-primary"
                        id="puPoApprove"
                        style={{ flex: 1 }}
                        onClick={() => decidePo(poModal, true)}
                      >
                        Approve ✓
                      </button>
                      <button
                        type="button"
                        className="btn"
                        id="puPoReject"
                        style={{ flex: 1 }}
                        onClick={() => decidePo(poModal, false)}
                      >
                        Reject ✕
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    className="btn"
                    id="puPoClose"
                    style={{ flex: 1 }}
                    onClick={() => setPoModal(null)}
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          );
        })()}
    </div>
  );
}
