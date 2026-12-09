/**
 * Reports screen — ported from FYP-polished-v18.html (view-reports).
 *
 * Two weekly datasets drive the KPI cards, financial summary bars and data
 * table from one render, so every figure agrees: Revenue − COGS =
 * Gross Profit, Gross Profit − Expenses = Net Profit, per day and in
 * total. Financial values are permission-bound: for the Cashier role they
 * are masked, never rendered, and the summary card is replaced by a
 * restricted note (v18 `rpRestricted` / `applyReportPermissions`).
 * Export downloads the same table as CSV (v18 `rpExportBtn`).
 *
 * Backend: GET /api/v1/reports/sales/{period} is attempted via
 * `reportsApi.sales('week')`. The endpoint returns period totals only, so
 * when it answers the live totals are shown in a banner and the day-by-day
 * breakdown below stays labelled demo; when it fails the whole screen is
 * demo data with a clear label.
 */
import { useEffect, useMemo, useState } from 'react';
import { reportsApi } from '../services/api';
import type { SalesReport } from '../services/api';
import { useAuth } from '../hooks/useAuth';
import { useToast } from '../hooks/useToast';
import { DEMO_LOW_STOCK_TREND, DEMO_REPORTS } from '../data/demo';
import type { WeeklyReportDataset } from '../types';

function rpMoney(n: number, restricted: boolean): string {
  return restricted ? '—' : `Rs. ${n.toLocaleString('en-IN')}`;
}

function totalsOf(d: WeeklyReportDataset) {
  const rev = d.rev.reduce((a, b) => a + b, 0);
  const cogs = d.cogs.reduce((a, b) => a + b, 0);
  const exp = d.exp.reduce((a, b) => a + b, 0);
  return { rev, cogs, exp, gross: rev - cogs, net: rev - cogs - exp };
}

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export default function ReportsPage() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [rangeSel, setRangeSel] = useState<'cur' | 'prior'>('cur');
  const [applied, setApplied] = useState<'cur' | 'prior'>('cur');
  const [viewMode, setViewMode] = useState<'weekly' | 'table'>('weekly');
  const [liveReport, setLiveReport] = useState<SalesReport | null>(null);
  const [liveFailed, setLiveFailed] = useState(false);

  // Cashiers never see financial values (v18 `rpRestricted`).
  const restricted = user?.role === 'cashier';

  useEffect(() => {
    let cancelled = false;
    reportsApi
      .sales('week')
      .then((report) => {
        if (!cancelled) setLiveReport(report);
      })
      .catch(() => {
        if (!cancelled) setLiveFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const dataset = DEMO_REPORTS[applied];
  const t = useMemo(() => totalsOf(dataset), [dataset]);

  const sparkPoints = useMemo(() => {
    const max = Math.max(...dataset.rev);
    const min = Math.min(...dataset.rev);
    return dataset.rev
      .map((v, i) => {
        const x = 1 + i * (62 / (dataset.rev.length - 1));
        const y = max === min ? 11 : 19 - ((v - min) / (max - min)) * 16;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  }, [dataset]);

  const finRows = useMemo(
    () => [
      { label: 'Revenue', value: t.rev, color: '#0F7A3E', pct: 100 },
      { label: 'COGS', value: t.cogs, color: '#E59A24', pct: t.rev > 0 ? (t.cogs / t.rev) * 100 : 0 },
      { label: 'Gross Profit', value: t.gross, color: '#86EFAC', pct: t.rev > 0 ? (t.gross / t.rev) * 100 : 0 },
      { label: 'Expenses', value: t.exp, color: '#86EFAC', pct: Math.max(3, t.rev > 0 ? (t.exp / t.rev) * 100 : 0) },
      { label: 'Net Profit', value: t.net, color: '#86EFAC', pct: t.rev > 0 ? (t.net / t.rev) * 100 : 0 },
    ],
    [t],
  );

  const marginPct = t.rev > 0 ? Math.round((t.net / t.rev) * 100) : 0;

  function applyRange() {
    setApplied(rangeSel);
    showToast('Applied');
  }

  function exportCsv() {
    const rows: (string | number)[][] = [['Date', 'Revenue', 'COGS', 'Expenses', 'Net Profit']];
    dataset.dates.forEach((dt, i) => {
      rows.push([dt, dataset.rev[i], dataset.cogs[i], dataset.exp[i], dataset.rev[i] - dataset.cogs[i] - dataset.exp[i]]);
    });
    rows.push(['Total', t.rev, t.cogs, t.exp, t.net]);
    const csv = rows.map((r) => r.join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'weekly-report.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  return (
    <div className="view active" id="view-reports">
      <div className="rp-topbar">
        <div className="rp-left">
          <div className="rp-seg" role="group" aria-label="Report views">
            <button
              type="button"
              className={viewMode === 'weekly' ? 'active' : ''}
              data-rpview="weekly"
              onClick={() => setViewMode('weekly')}
            >
              Weekly Report
            </button>
            <button
              type="button"
              className={viewMode === 'table' ? 'active' : ''}
              data-rpview="table"
              onClick={() => setViewMode('table')}
            >
              Data Table
            </button>
          </div>
          <select
            id="rpRangeSel"
            className="rp-pillsel"
            aria-label="Date range"
            value={rangeSel}
            onChange={(e) => setRangeSel(e.target.value as 'cur' | 'prior')}
          >
            <option value="cur">30 Nov – 06 Dec 2026</option>
            <option value="prior">23 Nov – 29 Nov 2026</option>
          </select>
        </div>
        <div className="rp-right">
          <button type="button" className="rp-export" id="rpExportBtn" onClick={exportCsv}>
            Export
          </button>
          <button type="button" className="rp-apply" id="rpApplyBtn" onClick={applyRange}>
            Apply
          </button>
        </div>
      </div>

      {liveReport ? (
        <p style={{ margin: '0 0 12px' }}>
          <span className="tag">Live report: {liveReport.period} — total Rs. {Number(liveReport.total).toLocaleString('en-IN')} across {liveReport.orders} orders.</span>{' '}
          <span className="tag amber">The day-by-day breakdown below is demo data — the API returns period totals only.</span>
        </p>
      ) : liveFailed ? (
        <p style={{ margin: '0 0 12px' }}>
          <span className="tag amber">Demo data — the backend report endpoint is unreachable, so these figures are sample data, not live records.</span>
        </p>
      ) : null}

      <div className="rp-kpis">
        <div className="rp-kpi">
          <div className="rp-kpi-top">
            <span>Revenue</span>
            <svg className="rp-spark" width="64" height="22" viewBox="0 0 64 22" aria-hidden="true">
              <polyline points={sparkPoints} fill="none" stroke="#16A34A" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
          <b>{rpMoney(t.rev, restricted)}</b>
        </div>
        <div className="rp-kpi"><span>COGS</span><b>{rpMoney(t.cogs, restricted)}</b></div>
        <div className="rp-kpi"><span>Gross Profit</span><b>{rpMoney(t.gross, restricted)}</b></div>
        <div className="rp-kpi"><span>Net Profit</span><b>{rpMoney(t.net, restricted)}</b></div>
      </div>

      <div className="rp-charts" id="rpCharts" style={{ display: viewMode === 'weekly' ? '' : 'none' }}>
        <div className="rp-card rp-trend">
          <div className="rp-card-head">
            <h3>Low-Stock Trend</h3>
            <div className="rp-pills">
              <span className="rp-pill amber">2 Low</span>
              <span className="rp-pill red">1 Out</span>
            </div>
          </div>
          <div
            className="rp-bars"
            role="img"
            aria-label={`Low-stock products at day end, Monday to Sunday: ${DEMO_LOW_STOCK_TREND.join(', ')}`}
          >
            {DEMO_LOW_STOCK_TREND.map((v, i) => (
              <div className="rp-bar-col" key={DAYS[i]}>
                <span className="rp-bv">{v}</span>
                <div className="rp-bar" style={{ height: `${v * 25}px` }} />
                <span className="rp-bl">{DAYS[i]}</span>
              </div>
            ))}
          </div>
          <div className="rp-alertstrip">
            <span>Surf Excel 1 kg · 6 of 10 packs</span>
            <span>Eggs (dozen) · 0/4 dozen</span>
          </div>
        </div>
        <div className="rp-card" id="rpFinance" style={{ display: restricted ? 'none' : '' }}>
          <div className="rp-card-head" style={{ marginBottom: 16 }}>
            <h3>Financial Summary</h3>
            <span className="rp-pill green">{marginPct}% Net Margin</span>
          </div>
          <div id="rpFinRows">
            {finRows.map((r) => (
              <div className="rp-fin-row" key={r.label}>
                <div className="rp-fin-top"><span>{r.label}</span><b>{rpMoney(r.value, restricted)}</b></div>
                <div className="rp-fin-track">
                  <div className="rp-fin-fill" style={{ width: `${r.pct.toFixed(1)}%`, background: r.color }} />
                </div>
              </div>
            ))}
          </div>
        </div>
        <div className="rp-card" id="rpRestricted" style={{ display: restricted ? '' : 'none' }}>
          <div className="rp-card-head"><h3>Financial Summary</h3></div>
          <p className="rp-restricted-note">Financial values are restricted for your role.</p>
        </div>
      </div>

      <div className="rp-card rp-tablecard" id="rpTableCard" style={{ display: viewMode === 'table' ? '' : 'none' }}>
        <div className="rp-tablewrap">
          <table className="rp-table">
            <colgroup>
              <col style={{ width: '24%' }} /><col style={{ width: '19%' }} /><col style={{ width: '19%' }} />
              <col style={{ width: '19%' }} /><col style={{ width: '19%' }} />
            </colgroup>
            <thead><tr><th>Date</th><th>Revenue</th><th>COGS</th><th>Expenses</th><th>Net Profit</th></tr></thead>
            <tbody>
              {dataset.dates.map((dt, i) => (
                <tr key={dt}>
                  <td>{dt}</td>
                  <td>{rpMoney(dataset.rev[i], restricted)}</td>
                  <td>{rpMoney(dataset.cogs[i], restricted)}</td>
                  <td>{rpMoney(dataset.exp[i], restricted)}</td>
                  <td><b>{rpMoney(dataset.rev[i] - dataset.cogs[i] - dataset.exp[i], restricted)}</b></td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td>Total</td>
                <td>{rpMoney(t.rev, restricted)}</td>
                <td>{rpMoney(t.cogs, restricted)}</td>
                <td>{rpMoney(t.exp, restricted)}</td>
                <td>{rpMoney(t.net, restricted)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </div>
  );
}
