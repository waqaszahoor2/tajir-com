import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, FormEvent, KeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { useToast } from '../hooks/useToast';
import { ApiError, authApi } from '../services/api';

/**
 * Sign-in screen — full port of the v18 login overlay (`#loginOverlay`,
 * `lg-*` classes).
 *
 * v18 behaviour kept:
 * - leaf decorations, brand tile, "Let's get your shop ready for today."
 * - email/username + password, prefilled demo values (`waqas.owner` /
 *   `tajir1`), password visibility toggle, Caps Lock hint
 * - field-level errors + the `lg-alert` line; v18's rule that a password
 *   shorter than 6 characters is rejected as "Check your username and
 *   password"
 * - "Forgot password?" toggles the owner-reset note
 * - role menu (Owner / Manager / Accountant / Employee (Cashier), default
 *   Accountant) — the pick is kept as session state; the auth hook does
 *   not yet consume a sign-in role, so it does not change permissions yet
 * - sign-up pane with v18 validation (store name, owner name, email-or-
 *   phone, password), focus on the first bad field; on success the account
 *   is created and the user is signed in (demo login offline, or
 *   POST /auth/setup-owner + sign-in when the backend is reachable)
 *
 * The overlay covers the mic by routing: /login renders outside MainLayout,
 * so no mic is mounted while signed out.
 * Real flow: POST /auth/login via useAuth; when the backend is unreachable
 * the auth hook falls back to a clearly-labelled DEMO login (any non-empty
 * credentials, stored only in sessionStorage).
 */

const ROLES = ['Owner', 'Manager', 'Accountant', 'Employee (Cashier)'] as const;

function Leaf({ style }: { style: CSSProperties }) {
  return (
    <span className="login-leaf" style={style} aria-hidden="true">
      <svg width="170" height="170" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M20.5 3.5c-9 0-16 5.5-16 15 0 .8.1 1.5.2 2.3C6 13 11 7.5 18 5 11.5 7 5.5 12.5 4.9 20.3c.7.1 1.4.2 2.1.2 9.5 0 13.5-7.5 13.5-17z" />
      </svg>
    </span>
  );
}

export default function LoginPage() {
  const { login, demoMode } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [pane, setPane] = useState<'login' | 'signup'>('login');
  const [username, setUsername] = useState('waqas.owner');
  const [password, setPassword] = useState('tajir1');
  const [showPassword, setShowPassword] = useState(false);
  const [capsOn, setCapsOn] = useState(false);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [roleMenuOpen, setRoleMenuOpen] = useState(false);
  const [role, setRole] = useState<(typeof ROLES)[number]>('Accountant');
  const [alert, setAlert] = useState('');
  const [errName, setErrName] = useState('');
  const [errPass, setErrPass] = useState('');
  const [busy, setBusy] = useState(false);

  const [storeName, setStoreName] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [contact, setContact] = useState('');
  const [signupPass, setSignupPass] = useState('');
  const [errStore, setErrStore] = useState('');
  const [errOwner, setErrOwner] = useState('');
  const [errContact, setErrContact] = useState('');
  const [errSignupPass, setErrSignupPass] = useState('');

  const pinRef = useRef<HTMLInputElement>(null);
  const signupStoreRef = useRef<HTMLInputElement>(null);

  // v18 focuses the password field shortly after load.
  useEffect(() => {
    const t = setTimeout(() => pinRef.current?.focus(), 80);
    return () => clearTimeout(t);
  }, []);

  function capsCheck(e: KeyboardEvent<HTMLInputElement>) {
    if (e.getModifierState) setCapsOn(!!e.getModifierState('CapsLock'));
  }

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const name = username.trim();
    const pass = password;
    setErrName(name ? '' : 'Enter your email or username.');
    setErrPass(pass ? '' : 'Enter your password.');
    if (!name || !pass) {
      setAlert('Check your username and password');
      return;
    }
    // v18 sign-in error state: a password under 6 characters is rejected.
    if (pass.length < 6) {
      setAlert('Check your username and password');
      setErrPass('Check your username and password');
      return;
    }
    setAlert('');
    setBusy(true);
    try {
      await login(name, pass);
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setAlert(err instanceof Error ? err.message : 'Sign-in failed. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSignup(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const sn = storeName.trim();
    const on = ownerName.trim();
    const ct = contact.trim();
    const pw = signupPass;

    let contactMsg = '';
    if (!ct) contactMsg = 'Email or phone is required.';
    else if (ct.includes('@')) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ct)) contactMsg = 'Enter a valid email address.';
    } else if (ct.replace(/\D/g, '').length < 7) contactMsg = 'Enter a valid phone number.';

    setErrStore(sn ? '' : 'Store name is required.');
    setErrOwner(on ? '' : 'Owner name is required.');
    setErrContact(contactMsg);
    setErrSignupPass(pw ? '' : 'Password is required.');

    if (!sn || !on || contactMsg || !pw) {
      // Focus the first bad field, as v18 does.
      if (!sn) signupStoreRef.current?.focus();
      else if (!on) document.getElementById('signupName')?.focus();
      else if (contactMsg) document.getElementById('signupContact')?.focus();
      else document.getElementById('signupPass')?.focus();
      return;
    }

    setBusy(true);
    try {
      if (!demoMode) {
        // Live backend: create the owner account, then sign in with it.
        await authApi.setupOwner({ username: ct, password: pw });
      }
      // Demo mode (backend unreachable): the demo login below signs the
      // new account in locally; nothing is sent to a server.
      await login(ct, pw);
      showToast(`Account created — welcome to ${sn}`);
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setAlert(
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Could not create the account. Please try again.',
      );
    } finally {
      setBusy(false);
    }
  }

  function showPane(signup: boolean) {
    setPane(signup ? 'signup' : 'login');
    setAlert('');
    if (signup) {
      setTimeout(() => signupStoreRef.current?.focus(), 60);
    } else {
      setTimeout(() => pinRef.current?.focus(), 60);
    }
  }

  return (
    <div className="login-overlay" id="loginOverlay">
      <Leaf style={{ top: -34, left: -24, transform: 'rotate(28deg)' }} />
      <Leaf style={{ bottom: -40, right: -28, transform: 'rotate(208deg)' }} />
      <div className="lg-brand-top">
        <span className="lg-brand-tile" aria-hidden="true">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M6 7h12l1.5 13a1 1 0 0 1-1 1h-13a1 1 0 0 1-1-1z" />
            <path d="M9 7a3 3 0 0 1 6 0" />
          </svg>
        </span>
        <span className="lg-brand-txt">
          <b>SMART TAJIR</b>
          <span>RETAIL WORKSPACE</span>
        </span>
      </div>
      <div className="lg-panel">
        <div className="lg-form">
          <div className="lg-welcome">
            <p className="lg-eyebrow">— Welcome back</p>
            <h1 className="lg-hero">
              Let&rsquo;s get your shop
              <br />
              ready for today.
            </h1>
            <p className="lg-sub">Sign in to check stock, make bills, and keep the day moving.</p>
          </div>

          {pane === 'login' ? (
            <div id="loginPane">
              <div className={`lg-alert${alert ? ' show' : ''}`} id="loginAlert" role="alert">
                {alert}
              </div>
              <form onSubmit={handleLogin} noValidate>
                <div className="lg-field">
                  <label htmlFor="loginName">Email or username</label>
                  <div className={`lg-input${errName ? ' error' : ''}`} id="wrapName">
                    <span className="lg-ic">
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                        <circle cx="12" cy="8" r="3.6" />
                        <path d="M5 19.5c.8-3.2 3.6-5 7-5s6.2 1.8 7 5" />
                      </svg>
                    </span>
                    <input
                      type="text"
                      id="loginName"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      autoComplete="username"
                      aria-describedby="errName"
                      aria-invalid={!!errName}
                    />
                  </div>
                  <p className={`lg-err${errName ? ' show' : ''}`} id="errName">
                    {errName}
                  </p>
                </div>
                <div className="lg-field">
                  <div className="lg-label-row">
                    <label htmlFor="loginPin">Password</label>
                    <a
                      id="forgotLink"
                      onClick={() => setForgotOpen((v) => !v)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setForgotOpen((v) => !v);
                        }
                      }}
                      tabIndex={0}
                      role="button"
                    >
                      Forgot password?
                    </a>
                  </div>
                  <div className={`lg-input${errPass ? ' error' : ''}`} id="wrapPass">
                    <span className="lg-ic">
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                        <rect x="5" y="10.5" width="14" height="9.5" rx="2" />
                        <path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" />
                        <circle cx="12" cy="15.2" r="1.3" fill="currentColor" stroke="none" />
                      </svg>
                    </span>
                    <input
                      ref={pinRef}
                      type={showPassword ? 'text' : 'password'}
                      id="loginPin"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      onKeyDown={capsCheck}
                      onKeyUp={capsCheck}
                      autoComplete="current-password"
                      aria-describedby="errPass"
                      aria-invalid={!!errPass}
                    />
                    <button
                      type="button"
                      className="lg-eye"
                      id="pwToggle"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      aria-pressed={showPassword}
                      onClick={() => {
                        setShowPassword((v) => !v);
                        pinRef.current?.focus();
                      }}
                    >
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
                        <circle cx="12" cy="12" r="3" />
                        {!showPassword && <line className="slash" x1="4" y1="20" x2="20" y2="4" />}
                      </svg>
                    </button>
                  </div>
                  <p className={`lg-caps${capsOn ? ' show' : ''}`} id="capsHint">
                    Caps Lock is on.
                  </p>
                  <p className={`lg-err${errPass ? ' show' : ''}`} id="errPass">
                    {errPass}
                  </p>
                  <p className={`lg-note${forgotOpen ? ' show' : ''}`} id="forgotNote">
                    Ask the shop owner to reset your password from Employees &amp; Roles.
                  </p>
                </div>
                <button className="lg-submit" id="loginBtn" type="submit" disabled={busy} aria-busy={busy}>
                  <span className={`lg-spin${busy ? ' on' : ''}`} id="loginSpin" />
                  <span id="loginBtnText">{busy ? 'Signing in…' : 'Sign in to my store →'}</span>
                </button>
              </form>
              <div className="lg-under">
                <a
                  className="lg-quiet-link"
                  id="roleMenuLink"
                  onClick={() => setRoleMenuOpen((v) => !v)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setRoleMenuOpen((v) => !v);
                    }
                  }}
                  tabIndex={0}
                  role="button"
                >
                  Role menu (only if your shop login asks for a role)
                </a>
                <div className={`lg-rolemenu${roleMenuOpen ? ' open' : ''}`} id="roleMenu" role="listbox" aria-label="Role menu">
                  {ROLES.map((r) => (
                    <button
                      key={r}
                      type="button"
                      data-rolepick={r}
                      className={role === r ? 'picked' : undefined}
                      role="option"
                      aria-selected={role === r}
                      onClick={() => {
                        setRole(r);
                        setRoleMenuOpen(false);
                      }}
                    >
                      {r}
                      {role === r && (
                        <span className="tick" aria-hidden="true">
                          ✓
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              </div>
              <div className="lg-setup-row">
                Don&rsquo;t have an account?{' '}
                <a className="lg-quiet-link" id="signupLink" onClick={() => showPane(true)} tabIndex={0} role="button">
                  Sign up
                </a>
              </div>
              {demoMode && (
                <p className="hint" style={{ marginTop: 12 }}>
                  Demo mode — the backend is unreachable. Any email/username and password
                  signs you in locally to explore the prototype; nothing is sent to a server.
                </p>
              )}
            </div>
          ) : (
            <div id="signupPane">
              <h1 className="lg-h">Sign up</h1>
              <p className="hint" style={{ marginBottom: 16 }}>
                Create your shop account — add your store details and set up your owner login.
                You can change them later in Store settings.
              </p>
              <div className={`lg-alert${alert ? ' show' : ''}`} role="alert">
                {alert}
              </div>
              <form onSubmit={handleSignup} noValidate>
                <div className="lg-field">
                  <label htmlFor="signupStoreName">Store name *</label>
                  <div className={`lg-input${errStore ? ' error' : ''}`} id="wrapSignupStore">
                    <span className="lg-ic">
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M3 9h18v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                        <path d="M3 9l2.5-5h13L21 9" />
                        <path d="M9 21v-6h6v6" />
                      </svg>
                    </span>
                    <input
                      ref={signupStoreRef}
                      type="text"
                      id="signupStoreName"
                      placeholder="Enter your store name"
                      autoComplete="organization"
                      value={storeName}
                      onChange={(e) => setStoreName(e.target.value)}
                      aria-invalid={!!errStore}
                    />
                  </div>
                  <p className={`lg-err${errStore ? ' show' : ''}`} id="errSignupStore">
                    {errStore}
                  </p>
                </div>
                <div className="lg-field">
                  <label htmlFor="signupName">Owner name *</label>
                  <div className={`lg-input${errOwner ? ' error' : ''}`} id="wrapSignupName">
                    <span className="lg-ic">
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                        <circle cx="12" cy="8" r="3.6" />
                        <path d="M5 19.5c.8-3.2 3.6-5 7-5s6.2 1.8 7 5" />
                      </svg>
                    </span>
                    <input
                      type="text"
                      id="signupName"
                      placeholder="Full name"
                      autoComplete="name"
                      value={ownerName}
                      onChange={(e) => setOwnerName(e.target.value)}
                      aria-invalid={!!errOwner}
                    />
                  </div>
                  <p className={`lg-err${errOwner ? ' show' : ''}`} id="errSignupName">
                    {errOwner}
                  </p>
                </div>
                <div className="lg-field">
                  <label htmlFor="signupContact">Email or phone *</label>
                  <div className={`lg-input${errContact ? ' error' : ''}`} id="wrapSignupContact">
                    <span className="lg-ic">
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                        <rect x="3" y="5" width="18" height="14" rx="2" />
                        <path d="m3 7 9 6 9-6" />
                      </svg>
                    </span>
                    <input
                      type="text"
                      id="signupContact"
                      placeholder="Email address or phone number"
                      autoComplete="email"
                      value={contact}
                      onChange={(e) => setContact(e.target.value)}
                      aria-invalid={!!errContact}
                    />
                  </div>
                  <p className={`lg-err${errContact ? ' show' : ''}`} id="errSignupContact">
                    {errContact}
                  </p>
                </div>
                <div className="lg-field">
                  <label htmlFor="signupPass">Password *</label>
                  <div className={`lg-input${errSignupPass ? ' error' : ''}`} id="wrapSignupPass">
                    <span className="lg-ic">
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                        <rect x="5" y="10.5" width="14" height="9.5" rx="2" />
                        <path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" />
                        <circle cx="12" cy="15.2" r="1.3" fill="currentColor" stroke="none" />
                      </svg>
                    </span>
                    <input
                      type="password"
                      id="signupPass"
                      placeholder="Set a strong password"
                      autoComplete="new-password"
                      value={signupPass}
                      onChange={(e) => setSignupPass(e.target.value)}
                      aria-invalid={!!errSignupPass}
                    />
                  </div>
                  <p className={`lg-err${errSignupPass ? ' show' : ''}`} id="errSignupPass">
                    {errSignupPass}
                  </p>
                </div>
                <button className="lg-submit" id="signupBtn" type="submit" disabled={busy}>
                  {busy ? 'Creating account…' : 'Create account'}
                </button>
              </form>
              <div className="lg-setup-row">
                Already have an account?{' '}
                <a className="lg-quiet-link" id="backToLogin" onClick={() => showPane(false)} tabIndex={0} role="button">
                  Sign in
                </a>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
