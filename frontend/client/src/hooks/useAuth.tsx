import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { ApiError, authApi, isApiAvailable } from '../services/api';
import type { User } from '../types';

interface AuthContextValue {
  user: User | null;
  /** True while the initial /auth/me check is running. */
  loading: boolean;
  /** True when the app is running against demo data (backend unreachable). */
  demoMode: boolean;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/**
 * Auth state. Real flow: POST /auth/login (session cookie), GET /auth/me on
 * load, POST /auth/logout.
 *
 * DEMO-LOGIN FALLBACK (clearly labelled): when the backend is unreachable
 * (`isApiAvailable` false), signing in with any non-empty username/password
 * signs the user in locally as a DEMO user so the prototype can be explored
 * offline. Demo logins are stored only in sessionStorage and never touch the
 * API. The UI must show demo mode whenever `demoMode` is true.
 */
const DEMO_USER_KEY = 'smartTajirDemoUser';

function readDemoUser(): User | null {
  try {
    const raw = sessionStorage.getItem(DEMO_USER_KEY);
    return raw ? (JSON.parse(raw) as User) : null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [demoMode, setDemoMode] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const available = await isApiAvailable();
      if (cancelled) return;
      setDemoMode(!available);
      if (!available) {
        // Offline prototype: restore a demo session if one exists.
        setUser(readDemoUser());
        setLoading(false);
        return;
      }
      try {
        const me = await authApi.me();
        if (!cancelled) setUser(me);
      } catch (err) {
        // 401 = simply not signed in; anything else also means "not signed in"
        // here — the login screen will surface API errors on submit.
        if (!(err instanceof ApiError && err.status === 401)) {
          // Backend answered but /me failed: stay signed-out, not demo mode.
        }
        if (!cancelled) setUser(null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const login = useCallback(async (username: string, password: string) => {
    const available = await isApiAvailable();
    setDemoMode(!available);
    if (!available) {
      // DEMO LOGIN — offline prototype only, no server involved.
      if (!username.trim() || !password) {
        throw new Error('Enter your email or username and password.');
      }
      const demoUser: User = { username: username.trim(), name: username.trim(), role: 'owner' };
      try {
        sessionStorage.setItem(DEMO_USER_KEY, JSON.stringify(demoUser));
      } catch {
        // Ignore storage failures.
      }
      setUser(demoUser);
      return;
    }
    const me = await authApi.login({ username: username.trim(), password });
    setUser(me);
  }, []);

  const logout = useCallback(async () => {
    try {
      sessionStorage.removeItem(DEMO_USER_KEY);
    } catch {
      // Ignore.
    }
    if (!demoMode) {
      try {
        await authApi.logout();
      } catch {
        // Log out locally even if the server call fails.
      }
    }
    setUser(null);
  }, [demoMode]);

  const value = useMemo(
    () => ({ user, loading, demoMode, login, logout }),
    [user, loading, demoMode, login, logout],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
