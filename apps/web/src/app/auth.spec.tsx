import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AUTH_SESSION_EXPIRED_EVENT,
  REFRESH_STORAGE_KEY,
  TOKEN_STORAGE_KEY,
} from '../api/client';
import { AuthProvider, useAuth } from './auth';

const login = vi.fn();
vi.mock('../api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/client')>()),
  api: {
    ...((await importOriginal<typeof import('../api/client')>()).api),
    login: (...args: unknown[]) => login(...args),
  },
}));

const USER_STORAGE_KEY = 'openclockwork.user';
const storedValues = new Map<string, string>();
const localStorageMock: Storage = {
  get length() {
    return storedValues.size;
  },
  clear: () => storedValues.clear(),
  getItem: (key) => storedValues.get(key) ?? null,
  key: (index) => Array.from(storedValues.keys())[index] ?? null,
  removeItem: (key) => storedValues.delete(key),
  setItem: (key, value) => storedValues.set(key, value),
};

Object.defineProperty(window, 'localStorage', {
  configurable: true,
  value: localStorageMock,
});

function AuthStateProbe() {
  const { user, login, logout, birthdayGreeting } = useAuth();
  return (
    <div>
      <span>{user?.email ?? 'logged-out'}</span>
      <span data-testid="greeting">{birthdayGreeting ? 'on' : 'off'}</span>
      <button type="button" onClick={() => login('employee@example.test', 'secret')}>
        login
      </button>
      <button type="button" onClick={logout}>
        logout
      </button>
    </div>
  );
}

function authUser(id: string, email: string) {
  return {
    id,
    email,
    firstName: 'Employee',
    lastName: 'Example',
    role: 'Employee' as const,
    themePreference: 'System' as const,
  };
}

describe('AuthProvider', () => {
  beforeEach(() => {
    localStorageMock.clear();
    login.mockReset();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('clears locally first and best-effort revokes the server session on logout', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);
    localStorageMock.setItem(TOKEN_STORAGE_KEY, 'access-token');
    localStorageMock.setItem(REFRESH_STORAGE_KEY, 'refresh-token');
    localStorageMock.setItem(
      USER_STORAGE_KEY,
      JSON.stringify({
        id: 'admin-1',
        email: 'admin@example.test',
        firstName: 'Ada',
        lastName: 'Admin',
        role: 'HRAdmin',
        themePreference: 'System',
      }),
    );

    const queryClient = new QueryClient();
    render(
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <AuthStateProbe />
        </AuthProvider>
      </QueryClientProvider>,
    );

    expect(screen.getByText('admin@example.test')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'logout' }));

    expect(screen.getByText('logged-out')).toBeDefined();
    expect(localStorageMock.getItem(TOKEN_STORAGE_KEY)).toBeNull();
    expect(localStorageMock.getItem(REFRESH_STORAGE_KEY)).toBeNull();
    expect(localStorageMock.getItem(USER_STORAGE_KEY)).toBeNull();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/auth/logout',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ refreshToken: 'refresh-token' }),
      }),
    );
  });

  it('logs an admin tab out when a same-origin kiosk tab clears its access token', () => {
    localStorageMock.setItem(TOKEN_STORAGE_KEY, 'access-token');
    localStorageMock.setItem(REFRESH_STORAGE_KEY, 'refresh-token');
    localStorageMock.setItem(
      USER_STORAGE_KEY,
      JSON.stringify({
        id: 'admin-1',
        email: 'admin@example.test',
        firstName: 'Ada',
        lastName: 'Admin',
        role: 'HRAdmin',
        themePreference: 'System',
      }),
    );

    const queryClient = new QueryClient();
    queryClient.setQueryData(['terminals'], [{ id: 'terminal-1' }]);
    render(
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <AuthStateProbe />
        </AuthProvider>
      </QueryClientProvider>,
    );

    expect(screen.getByText('admin@example.test')).toBeDefined();
    localStorageMock.removeItem(TOKEN_STORAGE_KEY);
    fireEvent(
      window,
      new StorageEvent('storage', {
        key: TOKEN_STORAGE_KEY,
        oldValue: 'access-token',
        newValue: null,
      }),
    );

    expect(screen.getByText('logged-out')).toBeDefined();
    expect(localStorageMock.getItem(REFRESH_STORAGE_KEY)).toBeNull();
    expect(localStorageMock.getItem(USER_STORAGE_KEY)).toBeNull();
    expect(queryClient.getQueryData(['terminals'])).toBeUndefined();
  });

  it('clears the visible profile when refresh failure expires this tab', () => {
    localStorageMock.setItem(TOKEN_STORAGE_KEY, 'access-token');
    localStorageMock.setItem(REFRESH_STORAGE_KEY, 'refresh-token');
    localStorageMock.setItem(
      USER_STORAGE_KEY,
      JSON.stringify({
        id: 'admin-1',
        email: 'admin@example.test',
        firstName: 'Ada',
        lastName: 'Admin',
        role: 'HRAdmin',
        themePreference: 'System',
      }),
    );

    render(
      <QueryClientProvider client={new QueryClient()}>
        <AuthProvider>
          <AuthStateProbe />
        </AuthProvider>
      </QueryClientProvider>,
    );

    fireEvent(window, new Event(AUTH_SESSION_EXPIRED_EVENT));

    expect(screen.getByText('logged-out')).toBeDefined();
  });

  it('does not restore a cached profile without access or refresh tokens', () => {
    localStorageMock.setItem(
      USER_STORAGE_KEY,
      JSON.stringify({
        id: 'admin-1',
        email: 'admin@example.test',
        firstName: 'Ada',
        lastName: 'Admin',
        role: 'HRAdmin',
        themePreference: 'System',
      }),
    );

    render(
      <QueryClientProvider client={new QueryClient()}>
        <AuthProvider>
          <AuthStateProbe />
        </AuthProvider>
      </QueryClientProvider>,
    );

    expect(screen.getByText('logged-out')).toBeDefined();
  });

  it('reconciles a bfcache-restored admin document after kiosk hand-over', () => {
    localStorageMock.setItem(TOKEN_STORAGE_KEY, 'access-token');
    localStorageMock.setItem(REFRESH_STORAGE_KEY, 'refresh-token');
    localStorageMock.setItem(
      USER_STORAGE_KEY,
      JSON.stringify({
        id: 'admin-1',
        email: 'admin@example.test',
        firstName: 'Ada',
        lastName: 'Admin',
        role: 'HRAdmin',
        themePreference: 'System',
      }),
    );

    render(
      <QueryClientProvider client={new QueryClient()}>
        <AuthProvider>
          <AuthStateProbe />
        </AuthProvider>
      </QueryClientProvider>,
    );

    expect(screen.getByText('admin@example.test')).toBeDefined();
    // A frozen bfcache document does not necessarily observe the storage
    // events that occurred while another tab completed kiosk pairing.
    localStorageMock.clear();
    fireEvent(window, new Event('pageshow'));

    expect(screen.getByText('logged-out')).toBeDefined();
  });

  it('triggers the birthday greeting after a successful interactive login', async () => {
    login.mockResolvedValue({
      accessToken: 'access-token',
      refreshToken: 'refresh-token',
      expiresIn: 900,
      employee: authUser('employee-1', 'employee@example.test'),
      showBirthdayGreeting: true,
    });

    render(
      <QueryClientProvider client={new QueryClient()}>
        <AuthProvider>
          <AuthStateProbe />
        </AuthProvider>
      </QueryClientProvider>,
    );

    expect(screen.getByTestId('greeting').textContent).toBe('off');
    fireEvent.click(screen.getByRole('button', { name: 'login' }));

    await waitFor(() => {
      expect(screen.getByTestId('greeting').textContent).toBe('on');
    });
    expect(screen.getByText('employee@example.test')).toBeDefined();
  });

  it('clears the greeting on logout and does not restore it on a restored session', async () => {
    login.mockResolvedValue({
      accessToken: 'access-token',
      refreshToken: 'refresh-token',
      expiresIn: 900,
      employee: authUser('employee-1', 'employee@example.test'),
      showBirthdayGreeting: true,
    });

    render(
      <QueryClientProvider client={new QueryClient()}>
        <AuthProvider>
          <AuthStateProbe />
        </AuthProvider>
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'login' }));
    await waitFor(() => {
      expect(screen.getByTestId('greeting').textContent).toBe('on');
    });

    fireEvent.click(screen.getByRole('button', { name: 'logout' }));
    expect(screen.getByTestId('greeting').textContent).toBe('off');
    expect(screen.getByText('logged-out')).toBeDefined();

    // Simulate a restored document: tokens and user are back, but this was
    // not an interactive login, so the greeting must stay off.
    localStorageMock.setItem(TOKEN_STORAGE_KEY, 'access-token');
    localStorageMock.setItem(REFRESH_STORAGE_KEY, 'refresh-token');
    localStorageMock.setItem(
      USER_STORAGE_KEY,
      JSON.stringify(authUser('employee-1', 'employee@example.test')),
    );
    fireEvent(window, new Event('focus'));

    expect(screen.getByText('employee@example.test')).toBeDefined();
    expect(screen.getByTestId('greeting').textContent).toBe('off');
  });

  it('clears the greeting when another tab switches the account', async () => {
    login.mockResolvedValue({
      accessToken: 'access-token',
      refreshToken: 'refresh-token',
      expiresIn: 900,
      employee: authUser('employee-1', 'employee@example.test'),
      showBirthdayGreeting: true,
    });

    render(
      <QueryClientProvider client={new QueryClient()}>
        <AuthProvider>
          <AuthStateProbe />
        </AuthProvider>
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'login' }));
    await waitFor(() => {
      expect(screen.getByTestId('greeting').textContent).toBe('on');
    });

    localStorageMock.setItem(
      USER_STORAGE_KEY,
      JSON.stringify(authUser('employee-2', 'other@example.test')),
    );
    fireEvent(
      window,
      new StorageEvent('storage', {
        key: USER_STORAGE_KEY,
        oldValue: null,
        newValue: localStorageMock.getItem(USER_STORAGE_KEY),
      }),
    );

    await waitFor(() => {
      expect(screen.getByText('other@example.test')).toBeDefined();
      expect(screen.getByTestId('greeting').textContent).toBe('off');
    });
  });

  it('keeps the greeting off when the login response carries no birthday signal', async () => {
    login.mockResolvedValue({
      accessToken: 'access-token',
      refreshToken: 'refresh-token',
      expiresIn: 900,
      employee: authUser('employee-1', 'employee@example.test'),
      // An ordinary-day login omits the signal entirely.
    });

    render(
      <QueryClientProvider client={new QueryClient()}>
        <AuthProvider>
          <AuthStateProbe />
        </AuthProvider>
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'login' }));
    await waitFor(() => {
      expect(screen.getByText('employee@example.test')).toBeDefined();
    });
    expect(screen.getByTestId('greeting').textContent).toBe('off');
  });

  it('preserves kiosk query data when an already logged-out window regains focus', () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(['kiosk-state'], { terminalId: 'terminal-1' });
    render(
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <AuthStateProbe />
        </AuthProvider>
      </QueryClientProvider>,
    );

    expect(screen.getByText('logged-out')).toBeDefined();
    fireEvent(window, new Event('focus'));

    expect(queryClient.getQueryData(['kiosk-state'])).toEqual({
      terminalId: 'terminal-1',
    });
  });
});
