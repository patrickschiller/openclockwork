import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  AUTH_SESSION_EXPIRED_EVENT,
  api,
  REFRESH_STORAGE_KEY,
  TOKEN_STORAGE_KEY,
  type EmployeeRole,
  type ThemePreference,
} from '../api/client';

import {
  securityProfile,
  browserLogin,
  browserLogout,
  forgetAccess,
  memoryAccess,
} from '../api/browser-session';

const USER_STORAGE_KEY = 'openclockwork.user';

export interface AuthUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: EmployeeRole;
  themePreference: ThemePreference;
}

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  login: (
    email: string,
    password: string,
    recoveryCode?: string,
    recovered?: (codes: string[]) => void,
  ) => Promise<void>;
  passwordResetRecommended?: boolean;
  logout: () => void;
  /** Patch fields of the cached user in-place, e.g. after a preferences update. */
  patchUser: (patch: Partial<AuthUser>) => void;
  /**
   * True right after an interactive login whose installation-local calendar
   * day matches the account birthday. Transient per session: cleared on
   * logout, account change and session expiry so a restored or refreshed
   * session never re-triggers the greeting.
   */
  birthdayGreeting: boolean;
  /** Dismiss the post-login birthday greeting (banner + fireworks). */
  dismissBirthdayGreeting: () => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function readStored<T>(key: string): T | null {
  try {
    const raw = window.localStorage?.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function writeStored(key: string, value: string | null): void {
  try {
    if (value === null) window.localStorage?.removeItem(key);
    else window.localStorage?.setItem(key, value);
  } catch {
    /* ignore */
  }
}

function readStoredUser(): AuthUser | null {
  if (securityProfile.protectedBrowser) return null;
  const user = readStored<AuthUser>(USER_STORAGE_KEY);
  if (!user) return null;

  // A cached profile is not an authenticated session on its own. This also
  // prevents a stale admin shell after another same-origin tab handed the
  // browser over to kiosk mode and removed the employee tokens.
  try {
    const hasToken =
      Boolean(window.localStorage?.getItem(TOKEN_STORAGE_KEY)) ||
      Boolean(window.localStorage?.getItem(REFRESH_STORAGE_KEY));
    return hasToken ? user : null;
  } catch {
    return null;
  }
}

export function AuthProvider({
  children,
  restored,
}: {
  children: ReactNode;
  restored?: AuthUser | null;
}) {
  const [passwordResetRecommended, recommendReset] = useState(false);
  const [user, setUser] = useState<AuthUser | null>(() =>
    securityProfile.protectedBrowser && memoryAccess()
      ? (restored ?? null)
      : readStoredUser(),
  );
  const [loading, setLoading] = useState(false);
  const [birthdayGreeting, setBirthdayGreeting] = useState(false);
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!securityProfile.protectedBrowser)
      writeStored(USER_STORAGE_KEY, user ? JSON.stringify(user) : null);
  }, [user]);

  const login = useCallback(
    async (
      email: string,
      password: string,
      code?: string,
      recovered?: (codes: string[]) => void,
    ) => {
      setLoading(true);
      try {
        const result = securityProfile.protectedBrowser
          ? await browserLogin(email, password, code)
          : await api.login({ email, password });
        if ('codes' in result) {
          recovered?.(result.codes);
          return;
        }
        if (
          'refreshToken' in result &&
          typeof result.refreshToken === 'string' &&
          !securityProfile.protectedBrowser
        ) {
          writeStored(TOKEN_STORAGE_KEY, result.accessToken);
          writeStored(REFRESH_STORAGE_KEY, result.refreshToken);
        }
        recommendReset(!!result.passwordResetRecommended);
        setUser(result.employee);
        // The greeting belongs to this interactive login only. A restored,
        // refreshed or re-focused session must never re-trigger it.
        setBirthdayGreeting(result.showBirthdayGreeting === true);
        queryClient.invalidateQueries();
      } finally {
        setLoading(false);
      }
    },
    [queryClient],
  );

  const clearSession = useCallback(() => {
    writeStored(TOKEN_STORAGE_KEY, null);
    writeStored(REFRESH_STORAGE_KEY, null);
    // Clear the cached profile synchronously as well. This matters when an
    // admin hands the same browser over to a shared paired kiosk and the page
    // is reloaded before React effects have a chance to run.
    writeStored(USER_STORAGE_KEY, null);
    if (securityProfile.protectedBrowser) forgetAccess();
    recommendReset(false);
    setUser(null);
    setBirthdayGreeting(false);
    queryClient.clear();
  }, [queryClient]);

  const logout = useCallback(() => {
    if (securityProfile.protectedBrowser) {
      clearSession();
      browserLogout();
      return;
    }
    let refreshToken: string | null = null;
    try {
      refreshToken = window.localStorage?.getItem(REFRESH_STORAGE_KEY) ?? null;
    } catch {
      /* localStorage may be unavailable in hardened browser contexts */
    }
    // Local logout is immediate; server revocation is deliberately best effort
    // so an offline API cannot leave a shared browser visibly signed in.
    clearSession();
    if (refreshToken) {
      void api.logout({ refreshToken }).catch(() => undefined);
    }
  }, [clearSession]);

  useEffect(() => {
    const handleStorage = (event: StorageEvent) => {
      if (securityProfile.protectedBrowser) return;
      if (event.key === USER_STORAGE_KEY) {
        const nextUser = readStoredUser();
        setUser((current) => {
          // Another tab switched the account; the pending greeting belongs
          // to the previous one and must not follow into the new session.
          if (current && nextUser && current.id !== nextUser.id) {
            setBirthdayGreeting(false);
          }
          return nextUser;
        });
        return;
      }

      if (
        (event.key === TOKEN_STORAGE_KEY ||
          event.key === REFRESH_STORAGE_KEY) &&
        event.newValue === null
      ) {
        clearSession();
      }
    };
    const handleExpiredSession = () => clearSession();
    const reconcileStoredSession = () => {
      if (securityProfile.protectedBrowser) {
        if (user && !memoryAccess()) clearSession();
        return;
      }
      const storedUser = readStoredUser();
      if (storedUser) setUser(storedUser);
      // A normal kiosk/login document has no employee user and may keep its
      // own React Query data. Only clear the cache when this React tree still
      // holds a stale authenticated profile that no longer has tokens.
      else if (user) clearSession();
    };

    window.addEventListener('storage', handleStorage);
    window.addEventListener(AUTH_SESSION_EXPIRED_EVENT, handleExpiredSession);
    // Safari can restore an older React tree from its back/forward cache.
    // Reconcile again when that document becomes active so it cannot retain
    // an editor whose tokens were cleared during a kiosk hand-over.
    window.addEventListener('pageshow', reconcileStoredSession);
    window.addEventListener('focus', reconcileStoredSession);
    return () => {
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener(
        AUTH_SESSION_EXPIRED_EVENT,
        handleExpiredSession,
      );
      window.removeEventListener('pageshow', reconcileStoredSession);
      window.removeEventListener('focus', reconcileStoredSession);
    };
  }, [clearSession, user]);

  const patchUser = useCallback((patch: Partial<AuthUser>) => {
    setUser((current) => (current ? { ...current, ...patch } : current));
  }, []);

  const dismissBirthdayGreeting = useCallback(() => {
    setBirthdayGreeting(false);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      passwordResetRecommended,
      login,
      logout,
      patchUser,
      birthdayGreeting,
      dismissBirthdayGreeting,
    }),
    [
      user,
      loading,
      passwordResetRecommended,
      login,
      logout,
      patchUser,
      birthdayGreeting,
      dismissBirthdayGreeting,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}

export function useCurrentUser(): AuthUser {
  const { user } = useAuth();
  if (!user)
    throw new Error(
      'No authenticated user (this hook must be used inside an authenticated route)',
    );
  return user;
}
