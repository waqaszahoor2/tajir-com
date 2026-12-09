// Auth context — cookie-session auth against the real backend, with a
// labelled DEMO fallback when the backend is unreachable.
//
// Real flow (API_INVENTORY.md §2.2):
//   POST /api/v1/auth/login {username, password} -> {csrf_token} + cookies,
//   then GET /api/v1/auth/me -> {id, username, status, roles}.
//   Logout: POST /api/v1/auth/logout (CSRF header). Session TTL is 12 h by
//   default with NO refresh/sliding expiry — after expiry the user must log
//   in again; a 401 from any API call surfaces here as sessionExpired and
//   the app shows the sign-in modal with a message.
//
// Demo mode: when the backend is unreachable (network error on login), any
// non-empty username/password signs in LOCALLY, labelled DEMO, stored in
// sessionStorage only (never localStorage — demo auth must not persist
// across browser restarts, and must never be mistaken for a real session).
// The HTML's authModal accepted any credentials with no check at all; this
// keeps that behaviour but only as an explicit, labelled fallback.
//
// Roles: Owner / Manager / Accountant / Employee — the backend's ONLY four
// roles (API_INVENTORY.md §2.5). There is NO Cashier role in the backend.
// (The HTML seed's staff list uses 'Cashier'; that is demo-only data.)

import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import type { ApiUser } from '../types';
import { ApiError, authApi } from '../services/api';

export interface DemoUser {
  username: string;
  roles: string[];
  demo: true;
}

export type AuthUser = ApiUser | DemoUser;

const DEMO_SESSION_KEY = 'smart-tajir.demo-session';

interface AuthContextValue {
  user: AuthUser | null;
  /** True when signed in via the local demo fallback (backend unreachable). */
  demoMode: boolean;
  loading: boolean;
  /** Last login error message, if any. */
  loginError: string | null;
  /** Set when a 401 says the session expired; the UI shows sign-in again. */
  sessionExpired: boolean;
  login: (username: string, password: string) => Promise<boolean>;
  setupOwner: (username: string, password: string) => Promise<boolean>;
  logout: () => Promise<void>;
  /** Mark the session expired (called when an API call returns 401). */
  handleUnauthorized: (message?: string) => void;
  clearLoginError: () => void;
  /** Auth modal state (auth is a modal over the welcome page, not a route). */
  authModalOpen: boolean;
  authModalMode: 'in' | 'up';
  openAuthModal: (mode?: 'in' | 'up') => void;
  closeAuthModal: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function readDemoSession(): DemoUser | null {
  try {
    const raw = sessionStorage.getItem(DEMO_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DemoUser;
    return parsed && parsed.demo ? parsed : null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [demoMode, setDemoMode] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'in' | 'up'>('in');

  // Restore the session on load: real session via GET /auth/me; if that
  // fails with a network error, fall back to a stored demo session.
  useEffect(() => {
    let cancelled = false;
    authApi
      .me()
      .then((me) => {
        if (cancelled) return;
        setUser(me);
        setDemoMode(false);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 0) {
          const demo = readDemoSession();
          if (demo) {
            setUser(demo);
            setDemoMode(true);
          }
        }
        // 401 = not logged in; anything else = backend unreachable. Either
        // way the app opens in demo/unauthenticated state.
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const login = useCallback(async (username: string, password: string): Promise<boolean> => {
    setLoginError(null);
    setSessionExpired(false);
    const name = username.trim();
    if (!name || !password) {
      setLoginError('Enter a username and password.');
      return false;
    }
    try {
      await authApi.login(name, password);
      const me = await authApi.me();
      setUser(me);
      setDemoMode(false);
      sessionStorage.removeItem(DEMO_SESSION_KEY);
      return true;
    } catch (err) {
      if (err instanceof ApiError && err.status === 0) {
        // Backend unreachable — demo fallback, explicitly labelled.
        const demo: DemoUser = { username: name, roles: ['Owner'], demo: true };
        sessionStorage.setItem(DEMO_SESSION_KEY, JSON.stringify(demo));
        setUser(demo);
        setDemoMode(true);
        return true;
      }
      if (err instanceof ApiError && err.status === 429) {
        setLoginError('Too many failed attempts. Try again in 15 minutes.');
      } else {
        setLoginError('Invalid username or password.');
      }
      return false;
    }
  }, []);

  const setupOwner = useCallback(
    async (username: string, password: string): Promise<boolean> => {
      setLoginError(null);
      const name = username.trim();
      if (!name || password.length < 12) {
        setLoginError('Owner password must be at least 12 characters.');
        return false;
      }
      try {
        await authApi.setupOwner(name, password);
        const me = await authApi.me();
        setUser(me);
        setDemoMode(false);
        return true;
      } catch (err) {
        if (err instanceof ApiError && err.status === 0) {
          setLoginError('Backend unreachable — owner setup needs the API server.');
        } else if (err instanceof ApiError && err.code === 'OWNER_ALREADY_CONFIGURED') {
          setLoginError('An owner already exists. Sign in instead.');
        } else if (err instanceof ApiError) {
          setLoginError(err.message);
        } else {
          setLoginError('Owner setup failed.');
        }
        return false;
      }
    },
    [],
  );

  const logout = useCallback(async () => {
    try {
      if (!demoMode) await authApi.logout();
    } catch {
      // Logout failing (e.g. session already expired) still signs out locally.
    }
    sessionStorage.removeItem(DEMO_SESSION_KEY);
    setUser(null);
    setDemoMode(false);
    setSessionExpired(false);
  }, [demoMode]);

  const handleUnauthorized = useCallback((message?: string) => {
    setUser(null);
    setDemoMode(false);
    sessionStorage.removeItem(DEMO_SESSION_KEY);
    setSessionExpired(true);
    setLoginError(message ?? 'Your session expired. Sign in again.');
    setAuthModalOpen(true);
    setAuthModalMode('in');
  }, []);

  const openAuthModal = useCallback((mode: 'in' | 'up' = 'in') => {
    setAuthModalMode(mode);
    setAuthModalOpen(true);
  }, []);
  const closeAuthModal = useCallback(() => setAuthModalOpen(false), []);
  const clearLoginError = useCallback(() => setLoginError(null), []);

  return (
    <AuthContext.Provider
      value={{
        user,
        demoMode,
        loading,
        loginError,
        sessionExpired,
        login,
        setupOwner,
        logout,
        handleUnauthorized,
        clearLoginError,
        authModalOpen,
        authModalMode,
        openAuthModal,
        closeAuthModal,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
