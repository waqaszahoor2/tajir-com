import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { useToast } from '../hooks/useToast';
import {
  DEMO_CATEGORIES,
  DEMO_DASHBOARD,
  DEMO_PRODUCTS,
  getProductStatusDetail,
} from '../data/demo';
import { isApiAvailable, reportsApi } from '../services/api';

/**
 * Dashboard — ported from FYP-polished-v18.html (`#view-dashboard`).
 *
 * - Hero, 6 KPI cards (canned demo aggregates from `DEMO_DASHBOARD`),
 *   Revenue/Orders/Profit insight modes with the v18 weekly bar chart and
 *   monthly area chart, Recent Transactions, Low-Stock card
 *   (`#ndLowStockCard` — the layout flashes it for low-stock voice
 *   commands), Recent Activity, Top Selling Products.
 * - The v18 voice bar (quick-command chips) is NOT rendered here: the
 *   React shell moved it into MainLayout, which renders it fixed above the
 *   mic on every page including this one. Rendering it again here would
 *   duplicate the chips and the `ndCmdResp` id.
 * - The v18 "This Week" / "6 Months" pill buttons had no handler in v18;
 *   here they show a toast confirming the range already shown, so no
 *   button is presented as working while dead.
 *
 * Live data: GET /api/v1/reports/sales/today is attempted when the backend
 * is reachable (see `reportsApi.sales`); on success its `total` replaces
 * the demo Today's Sales value and the card is labelled live. Every other
 * figure is a canned demo aggregate and is labelled "Demo data".
 */

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'];
/** x positions of the 6 monthly points in the 520x150 monthly SVG (v18). */
const MONTH_XS = [30, 122, 214, 306, 398, 490];

type ChartMode = 'revenue' | 'orders' | 'profit';

/** Demo chart series from v18 `DASH_MODES` — sample figures, not live data. */
const DASH_MODES: Record<
  ChartMode,
  {
    weekly: number[];
    wMax: number;
    wY: string[];
    wTitle: string;
    wFmt: (v: number) => string;
    monthly: number[];
    mMax: number;
    mY: string[];
    mTitle: string;
    mFmt: (v: number) => string;
    peak: string;
    avg: string;
    target: string;
  }
> = {
  revenue: {
    weekly: [30, 40, 32, 42, 34, 48, 54],
    wMax: 60,
    wY: ['60k', '40k', '20k', '0k'],
    wTitle: 'Weekly Sales Performance',
    wFmt: (v) => `Rs. ${v}k`,
    monthly: [80, 175, 210, 240, 265, 265],
    mMax: 300,
    mY: ['300k', '200k', '100k', '0k'],
    mTitle: 'Monthly Revenue',
    mFmt: (v) => `Rs. ${v}k`,
    peak: 'Peak: Sun (Rs. 54k)',
    avg: 'Avg/Day: Rs. 38.4k',
    target: 'Target: 76%',
  },
  orders: {
    weekly: [96, 128, 104, 132, 118, 156, 172],
    wMax: 180,
    wY: ['180', '120', '60', '0'],
    wTitle: 'Weekly Orders',
    wFmt: (v) => `${v} orders`,
    monthly: [2450, 3980, 4520, 4960, 5380, 5620],
    mMax: 6000,
    mY: ['6k', '4k', '2k', '0'],
    mTitle: 'Monthly Orders',
    mFmt: (v) => `${v.toLocaleString('en-IN')} orders`,
    peak: 'Peak: Sun (172 orders)',
    avg: 'Avg/Day: 129 orders',
    target: 'Target: 82%',
  },
  profit: {
    weekly: [8, 10, 8, 11, 9, 12, 14],
    wMax: 15,
    wY: ['15k', '10k', '5k', '0k'],
    wTitle: 'Weekly Profit',
    wFmt: (v) => `Rs. ${v}k`,
    monthly: [20, 44, 52, 60, 66, 66],
    mMax: 75,
    mY: ['75k', '50k', '25k', '0k'],
    mTitle: 'Monthly Profit',
    mFmt: (v) => `Rs. ${v}k`,
    peak: 'Peak: Sun (Rs. 14k)',
    avg: 'Avg/Day: Rs. 10.3k',
    target: 'Target: 68%',
  },
};

/** v18 recent-transactions rows (static demo content from the prototype). */
const DEMO_TRANSACTIONS = [
  { id: '#10045', date: 'Apr 24, 2025', amount: 'Rs. 2,450', pay: 'Cash' },
  { id: '#10044', date: 'Apr 24, 2025', amount: 'Rs. 5,200', pay: 'Card' },
  { id: '#10043', date: 'Apr 23, 2025', amount: 'Rs. 1,850', pay: 'Cash' },
  { id: '#10042', date: 'Apr 23, 2025', amount: 'Rs. 3,750', pay: 'UPI' },
  { id: '#10041', date: 'Apr 22, 2025', amount: 'Rs. 2,980', pay: 'Cash' },
];

/** v18 recent-activity rows (static demo content from the prototype). */
const DEMO_ACTIVITY: { text: string; time: string; color: string }[] = [
  { text: 'New sale completed', time: '2 min ago', color: '#16A34A' },
  { text: 'Stock updated', time: '5 min ago', color: '#F59E0B' },
  { text: 'Purchase order approved', time: '10 min ago', color: '#0EA5E9' },
  { text: 'New customer added', time: '15 min ago', color: '#0284C7' },
];

/** v18 top-selling rows (static demo content from the prototype). */
const DEMO_TOP_SELLING = [
  { name: 'Cooking Oil 1 L', sold: 42, width: 90 },
  { name: 'Milk 1 L', sold: 38, width: 80 },
  { name: 'Sugar 1 kg', sold: 31, width: 65 },
  { name: 'Tapal Tea 250g', sold: 27, width: 55 },
  { name: 'Surf Excel 1 kg', sold: 19, width: 40 },
];

const CATEGORY_BADGE: Record<string, { bg: string; fg: string }> = Object.fromEntries(
  DEMO_CATEGORIES.map((c) => [
    c.name,
    { bg: c.badge, fg: c.name === 'Groceries' ? '#D97706' : c.name === 'Household' ? '#16A34A' : c.name === 'Dairy & Eggs' ? '#0284C7' : '#DB2777' },
  ]),
);

function fmtRs(n: number): string {
  return `Rs. ${n.toLocaleString('en-IN')}`;
}

function KpiCard({
  iconBg,
  icon,
  label,
  value,
  bottom,
}: {
  iconBg: string;
  icon: ReactNode;
  label: string;
  value: string;
  bottom: ReactNode;
}) {
  return (
    <div className="nd-kpi">
      <div className="nd-kpi-top">
        <span className="nd-kpi-ic" style={{ background: iconBg }}>
          {icon}
        </span>
        <span className="nd-kpi-label">{label}</span>
      </div>
      <div className="nd-kpi-value">{value}</div>
      <div className="nd-kpi-bottom">{bottom}</div>
    </div>
  );
}

/** v18 KPI sparkline (green area + line), gradient ids kept as in v18. */
function Spark({ id, path }: { id: string; path: string }) {
  return (
    <svg className="nd-spark" width="64" height="22" viewBox="0 0 64 22" aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#16A34A" stopOpacity=".28" />
          <stop offset="1" stopColor="#16A34A" stopOpacity=".02" />
        </linearGradient>
      </defs>
      <path d={`${path} L63 22 L1 22 Z`} fill={`url(#${id})`} stroke="none" />
      <path
        d={path}
        fill="none"
        stroke="#16A34A"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

const ICON_STROKE = {
  stroke: '#fff',
  strokeWidth: 1.8,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const;

export default function DashboardPage() {
  const navigate = useNavigate();
  const { showToast } = useToast();
  const { demoMode } = useAuth();
  const [mode, setMode] = useState<ChartMode>('revenue');
  const [dataSource, setDataSource] = useState<'checking' | 'demo' | 'live'>(
    demoMode ? 'demo' : 'checking',
  );
  const [liveSales, setLiveSales] = useState<number | null>(null);

  // Attempt the real sales report; fall back to demo aggregates on any
  // failure. When the auth hook already knows the backend is unreachable
  // (demoMode), skip the probe entirely.
  useEffect(() => {
    if (demoMode) {
      setDataSource('demo');
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const available = await isApiAvailable();
        if (!available) {
          if (!cancelled) setDataSource('demo');
          return;
        }
        const report = await reportsApi.sales('today');
        if (cancelled) return;
        setLiveSales(report.total);
        setDataSource('live');
      } catch {
        if (!cancelled) setDataSource('demo');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [demoMode]);

  const d = DASH_MODES[mode];

  // Low-stock rows derived from demo products (stock <= 0 → out/critical,
  // stock < min → low), most urgent first, top 3 as in v18.
  const lowStockRows = useMemo(
    () =>
      DEMO_PRODUCTS.filter((p) => getProductStatusDetail(p) !== 'instock')
        .sort((a, b) => a.stock - b.stock || a.name.localeCompare(b.name))
        .slice(0, 3),
    [],
  );

  // Monthly area-chart geometry (v18 setDashMode): y = 150 - v/mMax*140.
  const monthPts = d.monthly.map((v, i) => ({
    x: MONTH_XS[i],
    y: Math.round((150 - (v / d.mMax) * 140) * 10) / 10,
  }));
  const monthLine = monthPts.map((p, i) => `${i ? 'L' : 'M'}${p.x} ${p.y}`).join(' ');
  const monthArea = `${monthLine} L490 150 L30 150 Z`;
  const monthAria = `${d.mTitle} area chart: ${d.monthly
    .map((v, i) => `${MONTHS[i]} ${d.mFmt(v)}`)
    .join(', ')}`;

  const todaysSales = liveSales ?? DEMO_DASHBOARD.todaysSales;

  return (
    <div className="viewbox">
      <div className="view active" id="view-dashboard">
        <div className="nd-hero">
          <div className="nd-hero-text">
            <h1>Dashboard</h1>
            <p>Welcome back, Ali Raza! Here&rsquo;s your store overview.</p>
          </div>
          <svg className="nd-hero-art" width="216" height="92" viewBox="0 0 216 92" aria-hidden="true">
            <ellipse cx="150" cy="86" rx="62" ry="4.5" fill="#14532D" opacity=".08" />
            <path d="M104 40c-8-9-4-20 6-24 3 8 0 17-6 24z" fill="#4BB56D" />
            <path d="M196 38c7-8 4-18-5-22-3 7-1 15 5 22z" fill="#2E9650" />
            <circle cx="152" cy="30" r="12" fill="#DE4B39" />
            <path d="M152 18c1-3 4-5 7-5" stroke="#2E7D32" strokeWidth="2.4" fill="none" strokeLinecap="round" />
            <circle cx="176" cy="26" r="9.5" fill="#E8604C" />
            <path d="M126 34c-2-9 3-16 12-18 4 7 1 14-4 18z" fill="#F2C230" />
            <path d="M132 20c-4 5-6 10-6 16" stroke="#D9A62E" strokeWidth="2" fill="none" strokeLinecap="round" />
            <path d="M112 42c-6-6-5-14 1-19 4 5 4 13-1 19z" fill="#66BB6A" />
            <path d="M92 50h104l-9 34a7 7 0 0 1-6.8 5.2H107A7 7 0 0 1 100.2 84z" fill="#C68B4E" />
            <path d="M92 61h101M95.5 72.5h96.5M99 84h89.5M114 50l3.5 39.2M144 50v39.2M174 50l-3.5 39.2" stroke="#A96F35" strokeWidth="2.6" fill="none" />
          </svg>
        </div>

        <p className="hint" style={{ marginBottom: 12 }} role="status">
          {dataSource === 'checking' && 'Checking for live figures…'}
          {dataSource === 'demo' && (
            <>
              <span className="tag amber">Demo data</span>{' '}
              These figures are sample data from the prototype, not live store data.
            </>
          )}
          {dataSource === 'live' && (
            <>
              <span className="tag">Live</span> Today&rsquo;s sales are live from your store;
              the other figures are demo data.
            </>
          )}
        </p>

        <div className="nd-kpis">
          <KpiCard
            iconBg="#16A34A"
            icon={
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" {...ICON_STROKE} strokeWidth="1.9">
                <circle cx="9" cy="21" r="1.4" />
                <circle cx="19" cy="21" r="1.4" />
                <path d="M2 3h3l2.6 12.4a2 2 0 0 0 2 1.6h8.9a2 2 0 0 0 2-1.6L22 7H6" />
              </svg>
            }
            label="Today's Sales"
            value={fmtRs(todaysSales)}
            bottom={
              <>
                <span className="nd-delta">↑ {DEMO_DASHBOARD.todaysSalesDeltaPct}%</span>
                <Spark id="ndSpg0" path="M1 18 L13 15 L25 16.5 L37 10 L49 11.5 L63 3" />
              </>
            }
          />
          <KpiCard
            iconBg="#14532D"
            icon={
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" {...ICON_STROKE}>
                <ellipse cx="9" cy="6" rx="6" ry="2.8" />
                <path d="M3 6v5c0 1.6 2.7 2.8 6 2.8s6-1.2 6-2.8V6" />
                <path d="M3 11v5c0 1.6 2.7 2.8 6 2.8 1 0 2-.1 2.8-.3" />
                <path d="M17.5 13.5a4 4 0 1 1 0 8 4 4 0 0 1 0-8z" />
                <path d="M17.5 15.5v4M15.8 16.6h3.4" />
              </svg>
            }
            label="Total Revenue"
            value={fmtRs(DEMO_DASHBOARD.totalRevenue)}
            bottom={
              <>
                <span className="nd-delta">↑ {DEMO_DASHBOARD.totalRevenueDeltaPct}%</span>
                <Spark id="ndSpg1" path="M1 19 L13 16 L25 13 L37 14 L49 8 L63 2.5" />
              </>
            }
          />
          <KpiCard
            iconBg="#E59A24"
            icon={
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" {...ICON_STROKE} strokeLinejoin="round">
                <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
                <path d="m3.3 7 8.7 5 8.7-5" />
                <path d="M12 22V12" />
              </svg>
            }
            label="Total Products"
            value={DEMO_DASHBOARD.totalProducts.toLocaleString('en-IN')}
            bottom={
              <>
                <span className="nd-delta">↑ 5%</span>
                <Spark id="ndSpg2" path="M1 17 L13 17.5 L25 12 L37 13 L49 7 L63 4" />
              </>
            }
          />
          <KpiCard
            iconBg="#C83232"
            icon={
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" {...ICON_STROKE} strokeWidth="1.9" strokeLinejoin="round">
                <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
                <path d="M12 9v4" />
                <path d="M12 17h.01" />
              </svg>
            }
            label="Low Stock Alerts"
            value={String(DEMO_DASHBOARD.lowStockAlerts).padStart(2, '0')}
            bottom={
              <button type="button" className="nd-link-red" onClick={() => navigate('/inventory')}>
                View Details →
              </button>
            }
          />
          <KpiCard
            iconBg="#1B5E3A"
            icon={
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" {...ICON_STROKE} strokeLinejoin="round">
                <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
                <rect x="8" y="2" width="8" height="4" rx="1" />
                <path d="M9 12h6M9 16h4" />
              </svg>
            }
            label="Pending Purchases"
            value={String(DEMO_DASHBOARD.pendingPurchases).padStart(2, '0')}
            bottom={
              <button type="button" className="nd-link-green" onClick={() => navigate('/purchases')}>
                View Orders →
              </button>
            }
          />
          <KpiCard
            iconBg="#1B5E3A"
            icon={
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" {...ICON_STROKE} strokeLinejoin="round">
                <path d="M6 2.5h12V21l-2-1.3L14 21l-2-1.3L10 21l-2-1.3L6 21z" />
                <path d="M9 8h6M9 12h6" />
              </svg>
            }
            label="Net Profit"
            value={fmtRs(DEMO_DASHBOARD.netProfit)}
            bottom={
              <>
                <span className="nd-delta">↑ 14%</span>
                <Spark id="ndSpg5" path="M1 18.5 L13 14 L25 15 L37 9 L49 10 L63 2" />
              </>
            }
          />
        </div>

        <div className="nd-insights">
          <div className="nd-ins-modes" role="group" aria-label="Chart mode">
            {(['revenue', 'orders', 'profit'] as ChartMode[]).map((m) => (
              <button
                key={m}
                type="button"
                className={`nd-ins-mode${mode === m ? ' active' : ''}`}
                onClick={() => setMode(m)}
              >
                {m === 'revenue' ? 'Revenue' : m === 'orders' ? 'Orders' : 'Profit'}
              </button>
            ))}
          </div>
          <div className="nd-ins-pills">
            <span className="nd-ins-pill">
              <i />
              <span id="insPeak">{d.peak}</span>
            </span>
            <span className="nd-ins-pill">
              <i />
              <span id="insAvg">{d.avg}</span>
            </span>
            <span className="nd-ins-pill">
              <i />
              <span id="insTarget">{d.target}</span>
            </span>
          </div>
        </div>

        <div className="nd-charts">
          <div className="nd-card nd-chart-card">
            <div className="nd-card-head">
              <h3 id="ndWeeklyTitle">{d.wTitle}</h3>
              <button
                type="button"
                className="nd-pill-btn"
                onClick={() => showToast('Showing this week — the current range.')}
              >
                This Week <span aria-hidden="true">⌄</span>
              </button>
            </div>
            <div className="nd-chart">
              <div className="nd-yaxis" id="ndWeeklyY">
                {d.wY.map((t) => (
                  <span key={t}>{t}</span>
                ))}
              </div>
              <div className="nd-plot">
                <div className="nd-bars" id="ndWeeklyBars">
                  {d.weekly.map((v, i) => (
                    <div className="nd-barcol" key={DAYS[i]}>
                      <div
                        className="nd-bar"
                        style={{ height: `${(v / d.wMax) * 100}%` }}
                        title={`${DAYS[i]} ${d.wFmt(v)}`}
                      />
                    </div>
                  ))}
                </div>
                <div className="nd-xaxis">
                  {DAYS.map((day) => (
                    <span key={day}>{day}</span>
                  ))}
                </div>
              </div>
            </div>
          </div>
          <div className="nd-card nd-chart-card">
            <div className="nd-card-head">
              <h3 id="ndMonthlyTitle">{d.mTitle}</h3>
              <button
                type="button"
                className="nd-pill-btn"
                onClick={() => showToast('Showing the last 6 months.')}
              >
                6 Months <span aria-hidden="true">⌄</span>
              </button>
            </div>
            <div className="nd-chart">
              <div className="nd-yaxis" id="ndMonthlyY">
                {d.mY.map((t) => (
                  <span key={t}>{t}</span>
                ))}
              </div>
              <div className="nd-plot">
                <div className="nd-svgwrap">
                  <svg
                    id="ndMonthSvg"
                    viewBox="0 0 520 150"
                    preserveAspectRatio="none"
                    style={{ width: '100%', height: 150, display: 'block' }}
                    role="img"
                    aria-label={monthAria}
                  >
                    <defs>
                      <linearGradient id="ndAreaGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0" stopColor="#16A34A" stopOpacity=".16" />
                        <stop offset="1" stopColor="#16A34A" stopOpacity=".01" />
                      </linearGradient>
                    </defs>
                    <path d="M0 103.3 H520 M0 56.7 H520 M0 10 H520" stroke="#EEF2EE" strokeWidth="1" />
                    <path id="ndMonthArea" d={monthArea} fill="url(#ndAreaGrad)" stroke="none" />
                    <path id="ndMonthLine" d={monthLine} fill="none" stroke="#16A34A" strokeWidth="2" />
                    <g id="ndMonthDots" fill="#16A34A" stroke="#fff" strokeWidth="1.5">
                      {monthPts.map((p) => (
                        <circle key={p.x} cx={p.x} cy={p.y} r="3" />
                      ))}
                    </g>
                  </svg>
                </div>
                <div className="nd-xaxis nd-xabs">
                  {MONTHS.map((m, i) => (
                    <span key={m} style={{ left: `${(MONTH_XS[i] / 520) * 100}%` }}>
                      {m}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="nd-row3">
          <div className="nd-card">
            <div className="nd-card-head">
              <h3>Recent Transactions</h3>
              <button
                type="button"
                className="nd-viewall"
                onClick={() => navigate('/sales')}
              >
                View All →
              </button>
            </div>
            <table className="nd-table nd-txn">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Date</th>
                  <th>Amount</th>
                  <th>Payment</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {DEMO_TRANSACTIONS.map((t) => (
                  <tr key={t.id}>
                    <td>{t.id}</td>
                    <td>{t.date}</td>
                    <td>{t.amount}</td>
                    <td>{t.pay}</td>
                    <td>
                      <span className="nd-pill-ok" aria-label="Completed">
                        ✓
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="nd-card" id="ndLowStockCard">
            <div className="nd-card-head">
              <h3>Low-Stock Products</h3>
              <button
                type="button"
                className="nd-viewall"
                onClick={() => navigate('/inventory')}
              >
                View All →
              </button>
            </div>
            <table className="nd-table nd-low">
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Stock</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {lowStockRows.map((p) => {
                  const detail = getProductStatusDetail(p);
                  const badge = CATEGORY_BADGE[p.cat] ?? { bg: '#F3F0E6', fg: '#6B7280' };
                  return (
                    <tr key={p.key}>
                      <td>
                        <span className="nd-prod">
                          <span className="nd-thumb" style={{ background: badge.bg }}>
                            <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
                              <path
                                d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"
                                fill="none"
                                stroke={badge.fg}
                                strokeWidth="1.8"
                                strokeLinejoin="round"
                              />
                              <path d="m3.3 7 8.7 5 8.7-5" fill="none" stroke={badge.fg} strokeWidth="1.8" strokeLinejoin="round" />
                              <path d="M12 22V12" fill="none" stroke={badge.fg} strokeWidth="1.8" strokeLinecap="round" />
                            </svg>
                          </span>
                          {p.name}
                        </span>
                      </td>
                      <td>
                        <b className={detail === 'critical' ? 'nd-stock-red' : 'nd-stock'}>
                          {p.stock}
                        </b>
                      </td>
                      <td>
                        {detail === 'critical' ? (
                          <span className="nd-badge-crit">Critical</span>
                        ) : (
                          <span className="nd-badge-low">Low</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <div className="nd-row4">
          <div className="nd-card">
            <div className="nd-card-head">
              <h3>Recent Activity</h3>
            </div>
            <ul className="nd-timeline">
              {DEMO_ACTIVITY.map((a) => (
                <li key={a.text}>
                  <span className="nd-dot" style={{ background: a.color }} />
                  <p>{a.text}</p>
                  <span>{a.time}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="nd-card">
            <div className="nd-card-head">
              <h3>Top Selling Products</h3>
              <span className="nd-week-pill">This Week</span>
            </div>
            <div className="nd-top-list">
              {DEMO_TOP_SELLING.map((t) => (
                <div className="nd-top-item" key={t.name}>
                  <div className="nd-top-meta">
                    <span>{t.name}</span>
                    <span className="nd-top-sold">{t.sold} sold</span>
                  </div>
                  <div className="nd-top-bar">
                    <span style={{ width: `${t.width}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
