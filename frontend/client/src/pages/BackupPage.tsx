/**
 * Backup & Restore screen — ported from FYP-polished-v18.html (view-backup).
 *
 * Backup history table, manual backup trigger and restore interface.
 * This is UI + API trigger only: POST /api/v1/backups is fired for a manual
 * backup and the backend's response/status is shown. No encryption or
 * upload logic is implemented in the frontend, and no backup file is ever
 * fabricated locally in live mode.
 *
 * Honesty rules, exactly as specified:
 * - When the backend is unreachable, the history falls back to demo rows
 *   with a clear demo label — and "Back Up Now" creates a demo row only
 *   because the whole screen is labelled demo.
 * - In live mode a failed POST shows a clear error and adds no row — never
 *   a fake success.
 * - Restore has no backend endpoint in the API layer, so confirming a
 *   restore in live mode honestly reports that it is not available through
 *   the API and restores nothing. In demo mode it mirrors v18's toast.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { apiPost, backupsApi } from '../services/api';
import type { BackupRow } from '../types';
import { useToast } from '../hooks/useToast';
import { DEMO_BACKUPS } from '../data/demo';

function pill(kind: 'ok' | 'warn' | 'bad' | 'grey', text: string) {
  const cls =
    kind === 'ok' ? 'bk-pill green' : kind === 'warn' ? 'bk-pill amber' : kind === 'bad' ? 'bk-pill red' : 'bk-pill grey';
  return <span className={cls}>{text}</span>;
}

function randomHex(): string {
  return Math.floor(Math.random() * 65536).toString(16).padStart(4, '0');
}

function formatFileSize(bytes: number): string {
  return bytes >= 1048576
    ? `${(bytes / 1048576).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

interface RestoreTarget {
  /** Display line, e.g. "06 Dec 2026 · 11:15" or a file name. */
  when: string;
  /** Sub-line, e.g. "SHA-256 a3f9…c41d" or "File size · 1.2 MB". */
  meta: string;
  /** True when the target is a file picked from disk (no backend restore). */
  isFile: boolean;
}

export default function BackupPage() {
  const { showToast } = useToast();
  const [rows, setRows] = useState<BackupRow[]>(DEMO_BACKUPS);
  const [source, setSource] = useState<'demo' | 'live'>('demo');
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupError, setBackupError] = useState('');
  const [restoreTarget, setRestoreTarget] = useState<RestoreTarget | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    backupsApi
      .list(controller.signal)
      .then((list) => {
        if (cancelled) return;
        setRows(list);
        setSource('live');
      })
      .catch(() => {
        if (!cancelled) setSource('demo');
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, []);

  const verifiedCount = useMemo(
    () => rows.filter((r) => (r.local ?? r.status) === 'Verified').length,
    [rows],
  );
  const lastBackup = rows.length > 0 ? (rows[0].kpi ?? rows[0].date) : '—';
  const storageUsed = rows.length > 0 ? rows[0].size : '—';

  async function backupNow() {
    setBackupError('');
    if (source === 'live') {
      setBackupBusy(true);
      try {
        // API trigger only (POST /api/v1/backups) — the backend performs the
        // backup; the response is the new history row.
        const created = await apiPost<BackupRow>('/backups', {});
        setRows((prev) => [created, ...prev]);
        showToast('Backup created');
      } catch {
        setBackupError('Backup failed — the backend did not create a backup. No backup was saved.');
        showToast('Backup failed — the backend did not create a backup.', 4000);
      } finally {
        setBackupBusy(false);
      }
      return;
    }
    // Demo mode (screen is labelled demo): mirror v18's local row.
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const prevSize = rows.length > 0 ? parseFloat(rows[0].size) || 14.2 : 14.2;
    const size = Math.round((prevSize + 0.1) * 10) / 10;
    setRows((prev) => [
      {
        id: `${randomHex()}${randomHex()}`,
        date: `07 Dec 2026 · ${hh}:${mm}`,
        kpi: `07 Dec, ${hh}:${mm}`,
        size: `${size.toFixed(1)} MB`,
        type: 'Local',
        status: 'Verified',
        local: 'Verified',
        drive: 'Pending',
        hash: `${randomHex()}…${randomHex()}`,
      },
      ...prev,
    ]);
    showToast('Backup created');
  }

  function openRestore(row: BackupRow) {
    setRestoreTarget({
      when: row.date,
      meta: row.hash ? `SHA-256 ${row.hash}` : `Status · ${row.status}`,
      isFile: false,
    });
  }

  function confirmRestore() {
    if (!restoreTarget) return;
    if (source === 'live') {
      // No restore endpoint exists in the API layer — do not pretend one ran.
      showToast('Restore is not available through the API yet — no backup was restored.', 4000);
      setRestoreTarget(null);
      return;
    }
    setRestoreTarget(null);
    showToast('Backup restored');
  }

  function handleFile(file: File | undefined) {
    if (!file) return;
    setRestoreTarget({
      when: file.name,
      meta: `File size · ${formatFileSize(file.size)}`,
      isFile: true,
    });
  }

  function drivePill(drive: string | undefined) {
    if (drive === 'Uploaded') return pill('ok', 'Uploaded');
    if (drive === 'Pending') return pill('warn', 'Pending');
    if (drive === 'Not Uploaded') return pill('grey', 'Not Uploaded');
    return <span className="bk-pill grey">—</span>;
  }

  return (
    <div className="view active" id="view-backup">
      <div className="bk-topbar">
        <div className="bk-statuspills">
          <span className="bk-spill green">Local Ready</span>
          <span className="bk-spill amber">Internet Unavailable</span>
        </div>
        <div className="bk-actions">
          <button type="button" className="bk-restorefile" onClick={() => fileInputRef.current?.click()}>
            Restore File
          </button>
          <button type="button" className="bk-now" onClick={backupNow} disabled={backupBusy}>
            {backupBusy ? 'Backing up…' : '+ Back Up Now'}
          </button>
        </div>
      </div>
      <input
        type="file"
        ref={fileInputRef}
        accept=".json,.zip,.bak"
        style={{ display: 'none' }}
        onChange={(e) => {
          handleFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      {source === 'demo' && (
        <p style={{ margin: '0 0 12px' }}>
          <span className="tag amber">Demo data — the backend is unreachable, so this backup history is sample data, not live records.</span>
        </p>
      )}
      {backupError && (
        <div className="errbox" style={{ marginBottom: 12 }} role="alert">
          {backupError}
        </div>
      )}
      <div className="bk-kpis">
        <div className="bk-kpi">
          <span className="bk-kpi-ic" style={{ background: '#E7F3E2' }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#166534" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4.5" width="18" height="17" rx="2.5" /><path d="M8 2.5v4M16 2.5v4M3 9.5h18" /></svg>
          </span>
          <div><div className="bk-kpi-label">Last Backup</div><div className="bk-kpi-value">{lastBackup}</div></div>
        </div>
        <div className="bk-kpi">
          <span className="bk-kpi-ic" style={{ background: '#FEF3C7' }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#B45309" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M17.5 18.5a4.5 4.5 0 0 0 .9-8.9A7 7 0 0 0 4.7 11 4 4 0 0 0 6 18.5h11.5z" /><path d="m4 4 16 16" /></svg>
          </span>
          <div><div className="bk-kpi-label">Google Drive</div><div className="bk-kpi-value" style={{ color: '#B45309' }}>Offline</div></div>
        </div>
        <div className="bk-kpi">
          <span className="bk-kpi-ic" style={{ background: '#DCFCE7' }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#16A34A" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg>
          </span>
          <div><div className="bk-kpi-label">Verified Copies</div><div className="bk-kpi-value">{verifiedCount} of {rows.length}</div></div>
        </div>
        <div className="bk-kpi">
          <span className="bk-kpi-ic" style={{ background: '#E0F2FE' }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#0369A1" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><ellipse cx="12" cy="5.5" rx="8" ry="3" /><path d="M4 5.5V12c0 1.7 3.6 3 8 3s8-1.3 8-3V5.5" /><path d="M4 12v6.5c0 1.7 3.6 3 8 3s8-1.3 8-3V12" /></svg>
          </span>
          <div><div className="bk-kpi-label">Storage Used</div><div className="bk-kpi-value">{storageUsed}</div></div>
        </div>
      </div>
      <div className="bk-histcard">
        <h3>Backup History</h3>
        <div className="bk-tablewrap">
          <table className="bk-table">
            <colgroup>
              <col style={{ width: '26%' }} /><col style={{ width: '13%' }} /><col style={{ width: '17%' }} />
              <col style={{ width: '19%' }} /><col style={{ width: '25%' }} />
            </colgroup>
            <thead><tr><th>Date &amp; Time</th><th>Size</th><th>Local Status</th><th>Google Drive</th><th>Action</th></tr></thead>
            <tbody>
              {rows.map((r) => {
                const local = r.local ?? r.status;
                const verified = local === 'Verified';
                return (
                  <tr key={r.id}>
                    <td>{r.date}</td>
                    <td>{r.size}</td>
                    <td>{verified ? pill('ok', 'Verified') : pill('bad', local)}</td>
                    <td>{drivePill(r.drive)}</td>
                    <td>
                      {!verified ? (
                        <span className="bk-unavail">Unavailable</span>
                      ) : r.drive === 'Pending' ? (
                        <>
                          <button
                            type="button"
                            className="bk-link"
                            onClick={() => showToast('Internet unavailable — upload pending')}
                          >
                            Upload
                          </button>
                          <span className="bk-sep">·</span>
                          <button type="button" className="bk-link" onClick={() => openRestore(r)}>
                            Restore →
                          </button>
                        </>
                      ) : (
                        <button type="button" className="bk-link" onClick={() => openRestore(r)}>
                          Restore →
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {rows.length === 0 && (
          <p className="hint" style={{ marginTop: 12 }}>No backups yet.</p>
        )}
      </div>

      {restoreTarget && (
        <div className="modal-back show" id="bkModal" onClick={(e) => { if (e.target === e.currentTarget) setRestoreTarget(null); }}>
          <div className="modal-card bk-modal-card">
            <h4>Restore Backup</h4>
            <p className="bk-modal-line">{restoreTarget.when}</p>
            <p className="bk-modal-sub">{restoreTarget.meta}</p>
            {source === 'live' && (
              <p className="hint" style={{ marginTop: 8 }}>
                {restoreTarget.isFile
                  ? 'File restores are not available through the API — the file will not be uploaded.'
                  : 'Restore is not available through the API yet.'}
              </p>
            )}
            <div className="bk-modal-actions">
              <button type="button" className="btn" onClick={() => setRestoreTarget(null)}>Cancel</button>
              <button type="button" className="btn btn-primary" onClick={confirmRestore}>Restore Backup</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
