import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, Bell, ClipboardCheck, LogOut, Menu, Search, ShieldCheck, Store, X, XCircle } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { useToast } from '../hooks/useToast';
import { useVoice } from '../hooks/useVoice';
import { clearVoiceKey, setVoiceKey, validateVoiceKey } from '../services/voice';
import { DEMO_STORE } from '../data/demo';

/**
 * App shell — ported from FYP-polished-v18.html (`.wrap > .shell > aside.side
 * + div.main > header.ws-head`, plus the fixed mic unit).
 *
 * - Sidebar: hidden by default on desktop (`.shell.sb-hidden`, v18 behaviour);
 *   the hamburger toggles it, and on mobile it slides in as an off-canvas
 *   drawer (`.drawer-open` + `.drawer-backdrop`), exactly as in v18.
 * - Header: hamburger, back arrow (shown when there is history), store
 *   button, global search, notifications bell, sign out.
 * - Mic: ONE fixed bottom-centre button (70px, forest green, `.nd-mic-unit`),
 *   outside every page, no text label, with halo + 3 listening rings.
 *   It is rendered only inside this layout, so it is hidden behind the
 *   login overlay (the /login route does not use this layout) until signed in.
 * - Voice bar: quick command chips + the assistant's status/reply line.
 * - Toasts: rendered from useToast with the v18 `.store-toast` style.
 */

const NAV: { to: string; label: string; dividerBefore?: boolean }[] = [
  { to: '/dashboard', label: 'Dashboard' },
  { to: '/products', label: 'Products', dividerBefore: true },
  { to: '/categories', label: 'Categories' },
  { to: '/inventory', label: 'Inventory' },
  { to: '/purchases', label: 'Purchases' },
  { to: '/sales', label: 'Sales', dividerBefore: true },
  { to: '/pos', label: 'Point of Sale' },
  { to: '/customers', label: 'Customers' },
  { to: '/expenses', label: 'Expenses', dividerBefore: true },
  { to: '/reports', label: 'Reports' },
  { to: '/backup', label: 'Backup & Restore', dividerBefore: true },
  { to: '/settings', label: 'Settings' },
];

/**
 * Notifications (v18 `#notifPanel`, 5 static demo items). Tapping an item
 * navigates to its screen and closes the panel. v18 also applied an
 * inventory filter (`data-invfilter="out"|"low"`); the React Inventory
 * page has no filter-from-navigation support, so items land on Inventory
 * unfiltered — the destination screen is the same.
 */
const NOTIFICATIONS: {
  icon: 'red' | 'gold' | 'mint' | 'sage';
  title: string;
  sub: string;
  time: string;
  to: string;
}[] = [
  {
    icon: 'red',
    title: 'Eggs (dozen) is out of stock',
    sub: '0 dozen on hand · Minimum 4 dozen',
    time: 'Today',
    to: '/inventory',
  },
  {
    icon: 'gold',
    title: 'Surf Excel 1 kg is low on stock',
    sub: '6 packs on hand · Minimum 10 packs',
    time: 'Today',
    to: '/inventory',
  },
  {
    icon: 'gold',
    title: 'Sella Rice 1 kg is low on stock',
    sub: '9 packets on hand · Minimum 12 packets',
    time: 'Today',
    to: '/inventory',
  },
  {
    icon: 'mint',
    title: '3 orders awaiting receipt',
    sub: 'Approved orders not yet received · Latest PO-1048',
    time: 'Today',
    to: '/purchases',
  },
  {
    icon: 'sage',
    title: 'Backup verified',
    sub: 'Local backup checked and verified',
    time: '11:15',
    to: '/backup',
  },
];

const TITLES: Record<string, string> = {
  ...Object.fromEntries(NAV.map((n) => [n.to, n.label])),
  // Employees & roles has no sidebar button in v18 (reached from Settings),
  // but it still needs a header title.
  '/employees': 'Employees & roles',
};

export default function MainLayout() {
  const { user, logout, demoMode } = useAuth();
  const { toasts, showToast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [keyModalOpen, setKeyModalOpen] = useState(false);
  const [keyInput, setKeyInput] = useState('');
  const [keyError, setKeyError] = useState('');
  const [search, setSearch] = useState('');
  const [notifOpen, setNotifOpen] = useState(false);
  const notifRef = useRef<HTMLDivElement>(null);

  // Close the notifications panel on any outside click (v18 behaviour).
  useEffect(() => {
    if (!notifOpen) return;
    function onDown(e: MouseEvent) {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    }
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [notifOpen]);

  const handleVoiceCommand = useCallback(
    (_reply: string, navigateTo?: string, flashLowStock?: boolean) => {
      if (navigateTo) navigate(navigateTo);
      if (flashLowStock) {
        // Same flash as v18: find the dashboard low-stock card and pulse it.
        setTimeout(() => {
          const card = document.getElementById('ndLowStockCard');
          if (!card) return;
          card.scrollIntoView({ behavior: 'smooth', block: 'center' });
          card.classList.remove('nd-flash-card');
          void card.offsetWidth;
          card.classList.add('nd-flash-card');
          setTimeout(() => card.classList.remove('nd-flash-card'), 1900);
        }, 300);
      }
    },
    [navigate],
  );

  const voice = useVoice({
    onCommand: handleVoiceCommand,
    onNeedKey: () => setKeyModalOpen(true),
  });

  const listening = voice.state === 'Listening';
  const title = TITLES[location.pathname] ?? 'SMART TAJIR';

  function closeDrawer() {
    setDrawerOpen(false);
  }

  function handleSearchSubmit(e: FormEvent) {
    e.preventDefault();
    const q = search.trim();
    if (!q) return;
    // Screen workers own the Products search box; the header search routes
    // there, as v18's global search did (it switched to Products and filled
    // #prodSearch). Passing the query via location state.
    navigate('/products', { state: { query: q } });
    closeDrawer();
  }

  function handleKeySave(e: FormEvent) {
    e.preventDefault();
    const err = validateVoiceKey(keyInput);
    if (err) {
      setKeyError(err);
      return;
    }
    setVoiceKey(keyInput);
    setKeyError('');
    setKeyInput('');
    setKeyModalOpen(false);
    showToast('Voice key saved. Tap the mic and speak.');
  }

  function handleKeyRemove() {
    clearVoiceKey();
    setKeyModalOpen(false);
    showToast('Voice key removed.');
  }

  async function handleLogout() {
    await logout();
    navigate('/login', { replace: true });
  }

  function runQuickCommand(cmd: 'sales' | 'lowstock' | 'oil') {
    // v18: the chips call ndHandleVoiceCommand directly — no mic, no Groq
    // key — and the reply shows in #ndCmdResp. runTextCommand does exactly
    // that (answer + status line + navigate/flash via handleVoiceCommand).
    if (cmd === 'lowstock') {
      // The low-stock card lives on the dashboard; navigate there first so
      // the flash in handleVoiceCommand finds it (300 ms delay, as before).
      navigate('/dashboard');
      voice.runTextCommand('find low stock');
      return;
    }
    if (cmd === 'sales') {
      voice.runTextCommand("show today's sales");
      return;
    }
    // 'oil' — v18 answers in place; it does not navigate anywhere.
    voice.runTextCommand('why is cooking oil running out?');
  }

  const shellClass = `shell${drawerOpen ? ' drawer-open' : ' sb-hidden'}`;

  return (
    <div className="wrap">
      <div className={shellClass} id="shell">
        <aside className="side" id="appSidebar" aria-label="Sidebar">
          <div className="brand nd-brand">
            <span className="nd-logo" aria-hidden="true">
              <svg width="34" height="34" viewBox="0 0 100 100" fill="none" aria-hidden="true">
                <rect x="3" y="20" width="21" height="8.5" rx="4.25" fill="#D9A62E" />
                <path d="M20 22h10l10 14h-9z" fill="#D9A62E" />
                <path
                  fill="#D9A62E"
                  fillRule="evenodd"
                  d="M31 34.5h59.5a6.5 6.5 0 0 1 6.4 7.8l-6.6 28.2A7.5 7.5 0 0 1 83 77H40.5a7.5 7.5 0 0 1-7.3-6.5L25.6 42.3a6.5 6.5 0 0 1 5.4-7.8zM37.5 44h9.2l1.7 23.5h-8.2zM55.5 44h10l-.8 23.5h-9.2zM72.5 44h9.2L80 67.5h-8.2z"
                />
                <path d="M45 77h10l-1.8 11h-6.4zM69 77h10l-1.8 11h-6.4z" fill="#D9A62E" />
                <circle cx="50" cy="93" r="6.5" fill="#D9A62E" />
                <circle cx="74" cy="93" r="6.5" fill="#D9A62E" />
                <path d="M67 36C64.5 22.5 71.5 12 87 6.5 88.5 20.5 81.5 31.5 67 36z" fill="#4E9B6A" />
              </svg>
            </span>
            <span className="nd-wordmark" aria-label="SMART TAJIR">
              <span>SMART</span>
              <span>TAJIR</span>
            </span>
            <button
              type="button"
              className="drawer-close"
              aria-label="Close menu"
              onClick={closeDrawer}
            >
              <X width={20} height={20} />
            </button>
          </div>
          <nav id="sideNav" aria-label="Main navigation">
            {NAV.map((item) => (
              <span key={item.to}>
                {item.dividerBefore && <div className="nav-div" aria-hidden="true" />}
                <NavLink
                  to={item.to}
                  className={({ isActive }) => `nav-btn${isActive ? ' active' : ''}`}
                  onClick={closeDrawer}
                >
                  {item.label}
                </NavLink>
              </span>
            ))}
          </nav>
          <div className="nd-privacy">
            <svg width="30" height="30" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 2 4 5v6c0 5 3.4 8.7 8 11 4.6-2.3 8-6 8-11V5z" fill="#22C55E" stroke="#84CC16" strokeWidth="1.4" />
              <rect x="8.6" y="10.6" width="6.8" height="5.6" rx="1.2" fill="#fff" />
              <path d="M9.8 10.6V8.8a2.2 2.2 0 0 1 4.4 0v1.8" fill="none" stroke="#fff" strokeWidth="1.5" />
              <circle cx="12" cy="13.4" r="1.1" fill="#14532D" />
            </svg>
            <p className="nd-priv-l">Your Data</p>
            <p className="nd-priv-l">Your Privacy</p>
            <p className="nd-priv-gold">Powered by Offline AI</p>
          </div>
          <div className="side-foot">
            <button type="button" className="nav-btn" onClick={handleLogout}>
              <LogOut width={16} height={16} aria-hidden="true" /> Sign out
              {user ? ` (${user.username})` : ''}
            </button>
          </div>
        </aside>

        <div
          className={`drawer-backdrop${drawerOpen ? ' show' : ''}`}
          id="drawerBackdrop"
          aria-hidden="true"
          onClick={closeDrawer}
        />

        <div className="main">
          <header className="ws-head">
            <button
              type="button"
              className="hamburger"
              aria-label="Toggle sidebar"
              aria-expanded={drawerOpen}
              aria-controls="appSidebar"
              onClick={() => setDrawerOpen((v) => !v)}
            >
              <Menu width={22} height={22} />
            </button>
            <button
              type="button"
              className={`hd-back${window.history.length > 1 ? ' show' : ''}`}
              aria-label="Go back"
              onClick={() => navigate(-1)}
            >
              <ArrowLeft width={18} height={18} />
            </button>
            <h2 id="hdrTitle" className="nd-sr">
              {title}
            </h2>
            <button
              type="button"
              className="nd-store"
              aria-label={`Store selector — ${DEMO_STORE.name}`}
              onClick={() => navigate('/settings')}
            >
              <Store width={18} height={18} />
              <span className="nd-sname">{DEMO_STORE.name}</span>
            </button>
            {demoMode && (
              <span className="tag amber" title="The backend is unreachable — showing demo data">
                Demo mode
              </span>
            )}
            <form className="nd-search-wrap" onSubmit={handleSearchSubmit}>
              <label className="nd-search">
                <Search width={16} height={16} />
                <input
                  type="search"
                  id="ndGlobalSearch"
                  placeholder="Search products, transactions..."
                  aria-label="Search products, transactions"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </label>
            </form>
            <div className="hdr-actions">
              <div className="bell-wrap" ref={notifRef}>
                <button
                  type="button"
                  className="bell-btn"
                  id="bellBtn"
                  aria-label="Notifications, 3 unread"
                  aria-haspopup="true"
                  aria-expanded={notifOpen}
                  aria-controls="notifPanel"
                  onClick={() => setNotifOpen((v) => !v)}
                >
                  <Bell width={20} height={20} />
                  <span className="nd-badge" id="bellDot" aria-hidden="true">
                    3
                  </span>
                </button>
                <div
                  className={`notif-panel${notifOpen ? ' open' : ''}`}
                  id="notifPanel"
                  role="menu"
                  aria-label="Notifications"
                >
                  <div className="notif-head">
                    <b>Notifications</b>
                    <span className="notif-count">3 unread</span>
                  </div>
                  {NOTIFICATIONS.map((n) => (
                    <button
                      key={n.title}
                      type="button"
                      className="notif-item"
                      role="menuitem"
                      onClick={() => {
                        setNotifOpen(false);
                        navigate(n.to);
                      }}
                    >
                      <span className={`notif-ic ${n.icon}`}>
                        {n.icon === 'red' ? (
                          <XCircle width={18} height={18} />
                        ) : n.icon === 'gold' ? (
                          <AlertTriangle width={18} height={18} />
                        ) : n.icon === 'mint' ? (
                          <ClipboardCheck width={18} height={18} />
                        ) : (
                          <ShieldCheck width={18} height={18} />
                        )}
                      </span>
                      <span className="notif-txt">
                        <b>{n.title}</b>
                        <span>{n.sub}</span>
                      </span>
                      <span className="notif-time">{n.time}</span>
                    </button>
                  ))}
                </div>
              </div>
              <button
                type="button"
                className="btn btn-quiet btn-sm"
                onClick={() => setKeyModalOpen(true)}
              >
                Voice key
              </button>
            </div>
          </header>

          <Outlet />

          {/* Voice bar — quick commands + assistant reply (v18 #ndVoiceBar). */}
          <div className="nd-voice" id="ndVoiceBar">
            <div className="nd-voice-txt">
              <b>Talk to SMART TAJIR</b>
              <span id="ndCmdResp" hidden={!voice.status}>
                {voice.status || 'Tap the mic and speak, or try a quick command.'}
              </span>
            </div>
            <div className="nd-chips" role="group" aria-label="Quick voice commands">
              <button type="button" className="nd-chip" onClick={() => runQuickCommand('sales')}>
                Show today&rsquo;s sales
              </button>
              <button type="button" className="nd-chip" onClick={() => runQuickCommand('lowstock')}>
                Find low stock
              </button>
              <button type="button" className="nd-chip" onClick={() => runQuickCommand('oil')}>
                Cooking oil this week
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* ONE fixed mic button, bottom-centre, on every page (v18 .nd-mic-unit, v9+v17). */}
      <div className={`nd-mic-unit${listening ? ' listening' : ''}`} id="ndMicUnit">
        <div className="nd-mic-dock">
          <div className="nd-mic-halo" aria-hidden="true" />
          <span className="nd-mic-rings" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          <button
            type="button"
            className="nd-mic"
            id="ndMicBtn"
            aria-pressed={listening}
            aria-label="Talk to SMART TAJIR — tap to speak"
            onClick={voice.toggleRecording}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 2a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z" />
              <path d="M19 10v1a7 7 0 0 1-14 0v-1" />
              <path d="M12 18v4" />
            </svg>
          </button>
        </div>
      </div>

      {/* Toasts (v18 .store-toast). */}
      {toasts.map((t) => (
        <div key={t.id} className="store-toast show" role="status" aria-live="polite">
          {t.message}
        </div>
      ))}

      {/* Voice API key modal (v18 #ndKeyModal). Key stored only in localStorage. */}
      {keyModalOpen && (
        <div
          className="modal-back show"
          id="ndKeyModal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ndKeyTitle"
          onClick={(e) => {
            if (e.target === e.currentTarget) setKeyModalOpen(false);
          }}
        >
          <div className="modal-card" style={{ maxWidth: 440 }}>
            <h4 id="ndKeyTitle">Voice API key</h4>
            <p className="hint" style={{ marginTop: 6 }}>
              Paste your Groq API key to use the voice assistant. The key is stored only in
              this browser on your device — it is never written into the code.
            </p>
            <form onSubmit={handleKeySave}>
              <div className="field" style={{ marginTop: 14 }}>
                <label htmlFor="ndKeyInput">Groq API key</label>
                <input
                  type="password"
                  id="ndKeyInput"
                  placeholder="gsk_..."
                  autoComplete="off"
                  spellCheck={false}
                  value={keyInput}
                  onChange={(e) => {
                    setKeyInput(e.target.value);
                    setKeyError('');
                  }}
                />
                {keyError && (
                  <p className="ferr show" id="ndKeyErr">
                    {keyError}
                  </p>
                )}
              </div>
              <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
                <button type="submit" className="btn btn-primary" style={{ flex: 1, minHeight: 52 }}>
                  Save key
                </button>
                <button
                  type="button"
                  className="btn"
                  style={{ flex: 1, minHeight: 52 }}
                  onClick={() => setKeyModalOpen(false)}
                >
                  Cancel
                </button>
              </div>
            </form>
            <button
              type="button"
              className="btn btn-danger-quiet btn-sm"
              style={{ marginTop: 10 }}
              onClick={handleKeyRemove}
            >
              Remove saved key
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
