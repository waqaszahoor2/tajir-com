// AuthModal — sign in / sign up modal over the welcome page.
// Matches the HTML's authModal(mode) (.auth-modal): brand mark, Welcome back
// / Create your account, Sign In / Sign Up segment, Google + Microsoft
// social row (opens the demo-account chooser), "or continue with email",
// email + password (eye toggle), full-width submit, footer
// "Demo only. Use sample details."
//
// Real behaviour (the HTML's submit just closed the modal and went to the
// dashboard — no account was created, no password saved):
//  - Sign In calls authApi.login, then GET /auth/me.
//  - Sign Up first tries sign-in (existing user); if that fails it tries
//    setupOwner (first-run bootstrap — 409 once an owner exists).
//  - When the backend is unreachable, useAuth falls back to the labelled
//    DEMO login (any non-empty credentials, sessionStorage only).

import { useState } from 'react';
import type { FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { useToast } from '../hooks/useToast';
import { Icon } from './Icon';
import { Modal } from './Modal';

export function AuthModal() {
  const { authModalOpen, authModalMode, openAuthModal, closeAuthModal, login, setupOwner, loginError, clearLoginError } =
    useAuth();
  const { notify } = useToast();
  const navigate = useNavigate();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [social, setSocial] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const mode = authModalMode;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    clearLoginError();
    setBusy(true);
    try {
      let ok: boolean;
      if (mode === 'up') {
        // Try sign-in first (returning user); otherwise bootstrap the owner.
        ok = await login(email, password);
        if (!ok) ok = await setupOwner(email, password);
      } else {
        ok = await login(email, password);
      }
      if (ok) {
        closeAuthModal();
        navigate('/dashboard');
        notify('Welcome to the demo store');
      }
    } finally {
      setBusy(false);
    }
  };

  const demoAccount = () => {
    setSocial(null);
    closeAuthModal();
    navigate('/dashboard');
    notify('Welcome to the demo store');
  };

  return (
    <>
      <Modal
        open={authModalOpen && !social}
        title={mode === 'in' ? 'Welcome back' : 'Create your account'}
        className="auth-modal"
        onClose={closeAuthModal}
      >
        <div className="segment auth-tabs">
          <button
            type="button"
            aria-pressed={mode === 'in'}
            className={mode === 'in' ? 'selected' : ''}
            onClick={() => openAuthModal('in')}
          >
            Sign In
          </button>
          <button
            type="button"
            aria-pressed={mode === 'up'}
            className={mode === 'up' ? 'selected' : ''}
            onClick={() => openAuthModal('up')}
          >
            Sign Up
          </button>
        </div>
        <div className="social-row">
          <button type="button" className="btn" onClick={() => setSocial('Google')}>
            Google
          </button>
          <button type="button" className="btn" onClick={() => setSocial('Microsoft')}>
            Microsoft
          </button>
        </div>
        <div className="separator">or continue with email</div>
        <form onSubmit={submit}>
          {mode === 'up' ? (
            <label className="field">
              <span>Full name</span>
              <input
                name="name"
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
                maxLength={35}
              />
            </label>
          ) : null}
          <label className="field">
            <span>Email address</span>
            <input
              name="email"
              type="email"
              placeholder="you@example.com"
              autoComplete="off"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </label>
          <label className="field">
            <span>Password</span>
            <span className="pass-wrap">
              <input
                name="password"
                type={showPassword ? 'text' : 'password'}
                placeholder="At least 8 characters"
                minLength={8}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
              <button
                type="button"
                className="icon-btn"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                onClick={() => setShowPassword((v) => !v)}
              >
                <Icon name={showPassword ? 'EyeOff' : 'Eye'} size={18} />
              </button>
            </span>
          </label>
          {loginError ? (
            <div className="form-error" role="alert">
              {loginError}
            </div>
          ) : (
            <div className="form-error" />
          )}
          <div className="form-actions">
            <button type="submit" className="btn primary" disabled={busy} style={{ width: '100%' }}>
              {busy ? 'Please wait…' : mode === 'in' ? 'Sign In' : 'Sign Up'}
            </button>
          </div>
        </form>
        <p className="auth-note">Demo only. Use sample details.</p>
      </Modal>

      {/* Social sign-in chooser — the HTML's socialDialog(provider).
          SOCIAL SIGN-IN — launch your provider flow here. */}
      <Modal
        open={authModalOpen && social !== null}
        title={`Continue with ${social ?? ''}`}
        className="small-modal"
        onClose={() => setSocial(null)}
      >
        <p>Choose the demo account to continue.</p>
        <button type="button" className="demo-account" onClick={demoAccount}>
          <span className="avatar violet">AK</span>
          <span>
            <b>Ahmed Khan</b>
            <small>ahmed@citymart.example</small>
          </span>
          <Icon name="ChevronRight" size={17} />
        </button>
        <button type="button" className="textlink" onClick={() => setSocial(null)}>
          Back to sign in
        </button>
      </Modal>
    </>
  );
}

export default AuthModal;
