import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { useToast } from '../hooks/useToast';
import { posApi } from '../services/api';
import {
  rs0,
  useSessionStore,
  type SalesRow,
  type SessionSale,
} from '../services/sessionStore';
import SalesReceiptModal, { type ReceiptSale } from '../components/SalesReceiptModal';

/**
 * Sales history — ported from FYP-polished-v18.html (`#view-sales`,
 * "05 + 06 SALES & RETURNS").
 *
 * - Date pills (Today / 7 Days / 30 Days): in v18 these only toggle the
 *   active pill; they do not filter the table. Preserved as-is.
 * - Four KPI cards, the Sales Overview area chart and the Payment Methods
 *   donut: canned demo figures from v18 (Today's Sales Rs. 45,800, 142
 *   orders, Rs. 1,240 average, Rs. 11,450 net profit). They are demo
 *   aggregates and are labelled as such; completing a sale in the POS does
 *   not rewrite them (v18 did not either).
 * - Recent Sales table: the four seeded v18 sales plus every sale completed
 *   through the POS in this session (newest first). Clicking a row (or
 *   pressing Enter on it) opens the receipt modal.
 * - Export downloads the currently shown rows as CSV; + New Sale goes to
 *   the POS.
 *
 * Where the backend is reachable, GET /api/v1/pos/sales is attempted and
 * its rows replace the demo table; otherwise the demo table is shown.
 * Returns: v18 has no returns UI — only a section comment ("SALES &
 * RETURNS") and a dead view-switcher entry that maps "return" back to the
 * history view — so there is nothing to reproduce here.
 */

const SEED_SALES: SalesRow[] = [
  { inv: 'INV-1045', time: '10:30 AM', customer: 'Walk-in Customer', items: 4, payment: 'Cash', total: 2450, status: 'Paid' },
  { inv: 'INV-1044', time: '09:45 AM', customer: 'Bilal Ahmed', items: 7, payment: 'Card', total: 5200, status: 'Paid' },
  { inv: 'INV-1043', time: '09:12 AM', customer: 'Walk-in Customer', items: 3, payment: 'Cash', total: 1850, status: 'Paid' },
  { inv: 'INV-1042', time: '08:30 AM', customer: 'Sana Khan', items: 5, payment: 'Digital', total: 3750, status: 'Paid' },
];

type Range = 'today' | '7d' | '30d';

export default function SalesPage() {
  const { demoMode } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const { sales: sessionSales } = useSessionStore();

  const [range, setRange] = useState<Range>('7d');
  const [liveSales, setLiveSales] = useState<SalesRow[] | null>(null);
  const [receipt, setReceipt] = useState<ReceiptSale | null>(null);

  useEffect(() => {
    if (demoMode) return;
    let cancelled = false;
    posApi
      .listSales()
      .then((rows) => {
        if (cancelled) return;
        setLiveSales(
          rows.map((s) => ({
            inv: s.id,
            time: s.date,
            customer: s.customerKey ?? 'Walk-in Customer',
            items: s.items,
            payment: s.pay,
            total: s.total,
            status: 'Paid',
            lines: s.lines,
          })),
        );
      })
      .catch(() => {
        // Backend call failed — stay on the demo table (labelled below).
        if (!cancelled) setLiveSales(null);
      });
    return () => {
      cancelled = true;
    };
  }, [demoMode]);

  // Session sales from the POS join the seeded demo sales, newest first.
  const rows: (SalesRow & { savedToBackend?: boolean })[] = useMemo(() => {
    if (liveSales) return [...sessionSales, ...liveSales];
    const sessionRows: (SessionSale & { savedToBackend: boolean })[] = sessionSales;
    return [...sessionRows, ...SEED_SALES];
  }, [liveSales, sessionSales]);

  function handleExport() {
    const header = ['Invoice', 'Time', 'Customer', 'Items', 'Payment', 'Total', 'Status'];
    const lines = rows.map((s) => [
      `#${s.inv}`,
      s.time,
      s.customer,
      `${s.items} items`,
      s.payment,
      rs0(s.total),
      s.status,
    ]);
    const csv = [header, ...lines].map((r) => r.join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'recent-sales.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    showToast('Recent sales exported.');
  }

  return (
    <div className="view active" id="view-sales">
      <div id="salesMain">
        <div className="sl-topbar">
          <div className="sl-pills" role="group" aria-label="Date range">
            {(['today', '7d', '30d'] as Range[]).map((r) => (
              <button
                key={r}
                type="button"
                className={`sl-pill${range === r ? ' active' : ''}`}
                onClick={() => setRange(r)}
              >
                {r === 'today' ? 'Today' : r === '7d' ? '7 Days' : '30 Days'}
              </button>
            ))}
          </div>
          <div className="sl-actions">
            <button type="button" className="sl-btn-export" id="slExportBtn" onClick={handleExport}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 15V3m0 0 4 4m-4-4L8 7" />
                <path d="M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4" />
              </svg>
              Export
            </button>
            <button type="button" className="sl-btn-new" id="slNewSaleBtn" onClick={() => navigate('/pos')}>
              + New Sale
            </button>
          </div>
        </div>
        {demoMode && (
          <p className="hint" style={{ margin: '0 0 12px' }}>
            Demo data — the figures and sales on this screen are prototype data, not live backend data.
          </p>
        )}
        {liveSales && (
          <p className="hint" style={{ margin: '0 0 12px' }}>
            Live data from the backend.
          </p>
        )}

        <div className="sl-kpis">
          <div className="nd-kpi">
            <div className="nd-kpi-top">
              <span className="nd-kpi-ic" style={{ background: '#16A34A' }}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="9" cy="21" r="1.4" />
                  <circle cx="19" cy="21" r="1.4" />
                  <path d="M2 3h3l2.6 12.4a2 2 0 0 0 2 1.6h8.9a2 2 0 0 0 2-1.6L22 7H6" />
                </svg>
              </span>
              <span className="nd-kpi-label">Today&apos;s Sales</span>
            </div>
            <div className="nd-kpi-value">Rs. 45,800</div>
            <div className="nd-kpi-bottom">
              <span className="nd-delta">↑ 12%</span>
              <svg className="nd-spark" width="64" height="22" viewBox="0 0 64 22" aria-hidden="true">
                <defs>
                  <linearGradient id="slSpg0" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" stopColor="#16A34A" stopOpacity=".28" />
                    <stop offset="1" stopColor="#16A34A" stopOpacity=".02" />
                  </linearGradient>
                </defs>
                <path d="M1 18 L13 15 L25 16.5 L37 10 L49 11.5 L63 3 L63 22 L1 22 Z" fill="url(#slSpg0)" stroke="none" />
                <path d="M1 18 L13 15 L25 16.5 L37 10 L49 11.5 L63 3" fill="none" stroke="#16A34A" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </div>
          </div>
          <div className="nd-kpi">
            <div className="nd-kpi-top">
              <span className="nd-kpi-ic" style={{ background: '#14532D' }}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
                  <rect x="8" y="2" width="8" height="4" rx="1" />
                  <path d="M9 12h6M9 16h4" />
                </svg>
              </span>
              <span className="nd-kpi-label">Total Orders</span>
            </div>
            <div className="nd-kpi-value">142</div>
            <div className="nd-kpi-bottom">
              <span className="nd-delta">↑ 8%</span>
              <svg className="nd-spark" width="64" height="22" viewBox="0 0 64 22" aria-hidden="true">
                <defs>
                  <linearGradient id="slSpg1" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" stopColor="#16A34A" stopOpacity=".28" />
                    <stop offset="1" stopColor="#16A34A" stopOpacity=".02" />
                  </linearGradient>
                </defs>
                <path d="M1 19 L13 16 L25 13 L37 14 L49 8 L63 2.5 L63 22 L1 22 Z" fill="url(#slSpg1)" stroke="none" />
                <path d="M1 19 L13 16 L25 13 L37 14 L49 8 L63 2.5" fill="none" stroke="#16A34A" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </div>
          </div>
          <div className="nd-kpi">
            <div className="nd-kpi-top">
              <span className="nd-kpi-ic" style={{ background: '#E59A24' }}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="8.5" />
                  <path d="M12 7v10M15.2 9.3c-.6-.9-1.8-1.3-3.2-1.3-1.8 0-3.2 1-3.2 2.2 0 3 6.4 1.6 6.4 4.1 0 1.3-1.4 2.2-3.2 2.2-1.4 0-2.6-.5-3.2-1.3" />
                </svg>
              </span>
              <span className="nd-kpi-label">Avg. Order Value</span>
            </div>
            <div className="nd-kpi-value">Rs. 1,240</div>
            <div className="nd-kpi-bottom">
              <span className="nd-delta">↑ 5%</span>
              <svg className="nd-spark" width="64" height="22" viewBox="0 0 64 22" aria-hidden="true">
                <defs>
                  <linearGradient id="slSpg2" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" stopColor="#16A34A" stopOpacity=".28" />
                    <stop offset="1" stopColor="#16A34A" stopOpacity=".02" />
                  </linearGradient>
                </defs>
                <path d="M1 17 L13 17.5 L25 12 L37 13 L49 7 L63 4 L63 22 L1 22 Z" fill="url(#slSpg2)" stroke="none" />
                <path d="M1 17 L13 17.5 L25 12 L37 13 L49 7 L63 4" fill="none" stroke="#16A34A" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </div>
          </div>
          <div className="nd-kpi">
            <div className="nd-kpi-top">
              <span className="nd-kpi-ic" style={{ background: '#1B5E3A' }}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M6 2.5h12V21l-2-1.3L14 21l-2-1.3L10 21l-2-1.3L6 21z" />
                  <path d="M9 8h6M9 12h6" />
                </svg>
              </span>
              <span className="nd-kpi-label">Net Profit</span>
            </div>
            <div className="nd-kpi-value">Rs. 11,450</div>
            <div className="nd-kpi-bottom">
              <span className="nd-delta">↑ 14%</span>
              <svg className="nd-spark" width="64" height="22" viewBox="0 0 64 22" aria-hidden="true">
                <defs>
                  <linearGradient id="slSpg3" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" stopColor="#16A34A" stopOpacity=".28" />
                    <stop offset="1" stopColor="#16A34A" stopOpacity=".02" />
                  </linearGradient>
                </defs>
                <path d="M1 18.5 L13 14 L25 15 L37 9 L49 10 L63 2 L63 22 L1 22 Z" fill="url(#slSpg3)" stroke="none" />
                <path d="M1 18.5 L13 14 L25 15 L37 9 L49 10 L63 2" fill="none" stroke="#16A34A" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </div>
          </div>
        </div>

        <div className="sl-charts">
          <div className="sl-card">
            <div className="nd-card-head">
              <h3>Sales Overview</h3>
              <button
                type="button"
                className="nd-pill-btn"
                onClick={() => showToast('Showing this week — the current range.')}
              >
                This Week <span aria-hidden="true">⌄</span>
              </button>
            </div>
            <div className="sl-chart-flex">
              <div className="sl-yaxis">
                <span>60k</span>
                <span>40k</span>
                <span>20k</span>
                <span>0k</span>
              </div>
              <div className="sl-plot">
                <svg viewBox="0 0 660 190" style={{ width: '100%', height: 190, display: 'block' }} role="img" aria-label="Sales overview area chart: Mon 30k, Tue 40k, Wed 32k, Thu 42k, Fri 34k, Sat 48k, Sun 54k">
                  <defs>
                    <linearGradient id="slAreaGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0" stopColor="#16A34A" stopOpacity=".22" />
                      <stop offset="1" stopColor="#16A34A" stopOpacity="0" />
                    </linearGradient>
                  </defs>
                  <path d="M30 90 C46.7 85.8 96.7 65.8 130 65 C163.3 64.2 196.7 85.8 230 85 C263.3 84.2 296.7 60.8 330 60 C363.3 59.2 396.7 82.5 430 80 C463.3 77.5 496.7 53.3 530 45 C563.3 36.7 613.3 32.5 630 30 L630 165 L30 165 Z" fill="url(#slAreaGrad)" stroke="none" />
                  <path d="M30 90 C46.7 85.8 96.7 65.8 130 65 C163.3 64.2 196.7 85.8 230 85 C263.3 84.2 296.7 60.8 330 60 C363.3 59.2 396.7 82.5 430 80 C463.3 77.5 496.7 53.3 530 45 C563.3 36.7 613.3 32.5 630 30" fill="none" stroke="#16A34A" strokeWidth="2" />
                  <g fill="#16A34A" stroke="#fff" strokeWidth="1.5">
                    <circle cx="30" cy="90" r="4" />
                    <circle cx="130" cy="65" r="4" />
                    <circle cx="230" cy="85" r="4" />
                    <circle cx="330" cy="60" r="4" />
                    <circle cx="430" cy="80" r="4" />
                    <circle cx="530" cy="45" r="4" />
                    <circle cx="630" cy="30" r="4" />
                  </g>
                </svg>
                <div className="nd-xaxis">
                  <span>Mon</span>
                  <span>Tue</span>
                  <span>Wed</span>
                  <span>Thu</span>
                  <span>Fri</span>
                  <span>Sat</span>
                  <span>Sun</span>
                </div>
              </div>
            </div>
          </div>
          <div className="sl-card">
            <div className="nd-card-head">
              <h3>Payment Methods</h3>
            </div>
            <div className="sl-donut-wrap">
              <svg width="145" height="145" viewBox="0 0 145 145" role="img" aria-label="Payment methods: Cash 62 percent, Card 24 percent, Digital 14 percent">
                <circle cx="72.5" cy="72.5" r="56" fill="none" stroke="#EEF2EE" strokeWidth="20" />
                <g transform="rotate(-90 72.5 72.5)">
                  <circle cx="72.5" cy="72.5" r="56" fill="none" stroke="#166534" strokeWidth="20" strokeDasharray="215.15 136.71" strokeDashoffset="0" />
                  <circle cx="72.5" cy="72.5" r="56" fill="none" stroke="#22C55E" strokeWidth="20" strokeDasharray="81.45 270.41" strokeDashoffset="-218.15" />
                  <circle cx="72.5" cy="72.5" r="56" fill="none" stroke="#EAB308" strokeWidth="20" strokeDasharray="46.26 305.6" strokeDashoffset="-302.6" />
                </g>
              </svg>
              <div className="sl-donut-center">Rs. 325.6k</div>
            </div>
            <div className="sl-legend">
              <span>
                <i style={{ background: '#166534' }} />
                Cash 62%
              </span>
              <span>
                <i style={{ background: '#22C55E' }} />
                Card 24%
              </span>
              <span>
                <i style={{ background: '#EAB308' }} />
                Digital 14%
              </span>
            </div>
          </div>
        </div>

        <div className="sl-card sl-table-card">
          <h3 className="sl-table-title">Recent Sales</h3>
          <div className="sl-tablewrap">
            <table className="sl-table">
              <thead>
                <tr>
                  <th>Invoice</th>
                  <th>Time</th>
                  <th>Customer</th>
                  <th>Items</th>
                  <th>Payment</th>
                  <th>Total</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody id="slRows">
                {rows.map((s, i) => (
                  <tr
                    key={`${s.inv}-${i}`}
                    tabIndex={0}
                    onClick={() => setReceipt({ ...s, savedToBackend: s.savedToBackend })}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setReceipt({ ...s, savedToBackend: s.savedToBackend });
                      }
                    }}
                  >
                    <td className="sl-inv">#{s.inv}</td>
                    <td>{s.time}</td>
                    <td>{s.customer}</td>
                    <td>
                      {s.items} {s.items === 1 ? 'item' : 'items'}
                    </td>
                    <td>{s.payment}</td>
                    <td className="sl-total">{rs0(s.total)}</td>
                    <td>
                      <span className="sl-pill-status">{s.status}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <SalesReceiptModal sale={receipt} onClose={() => setReceipt(null)} />
    </div>
  );
}
