import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { REFRESH_STORAGE_KEY, TOKEN_STORAGE_KEY, request } from './client';

describe('cross-tab refresh rotation', () => {
  const originalLocks = Object.getOwnPropertyDescriptor(navigator, 'locks');
  const originalStorage = Object.getOwnPropertyDescriptor(
    window,
    'localStorage',
  );
  const storedValues = new Map<string, string>();
  const storage: Storage = {
    get length() {
      return storedValues.size;
    },
    clear: () => storedValues.clear(),
    getItem: (key) => storedValues.get(key) ?? null,
    key: (index) => Array.from(storedValues.keys())[index] ?? null,
    removeItem: (key) => storedValues.delete(key),
    setItem: (key, value) => storedValues.set(key, value),
  };
  const token = (sub: string, sid: string, nonce: string) => {
    const payload = btoa(JSON.stringify({ sub, sid, nonce }))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '');
    return `header.${payload}.signature`;
  };

  beforeEach(() => {
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: storage,
    });
  });

  afterEach(() => {
    storage.clear();
    vi.unstubAllGlobals();
    if (originalLocks) {
      Object.defineProperty(navigator, 'locks', originalLocks);
    } else {
      Reflect.deleteProperty(navigator, 'locks');
    }
    if (originalStorage) {
      Object.defineProperty(window, 'localStorage', originalStorage);
    }
  });

  it('reuses tokens rotated by another tab while waiting for the Web Lock', async () => {
    const oldAccess = token('employee-1', 'session-1', 'old-access');
    const oldRefresh = token('employee-1', 'session-1', 'old-refresh');
    const newAccess = token('employee-1', 'session-1', 'new-access');
    const newRefresh = token('employee-1', 'session-1', 'new-refresh');
    storage.setItem(TOKEN_STORAGE_KEY, oldAccess);
    storage.setItem(REFRESH_STORAGE_KEY, oldRefresh);
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ message: 'expired' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    vi.stubGlobal('fetch', fetchMock);
    const lockRequest = vi.fn(
      async (_name: string, callback: () => Promise<string | null>) => {
        storage.setItem(TOKEN_STORAGE_KEY, newAccess);
        storage.setItem(REFRESH_STORAGE_KEY, newRefresh);
        return callback();
      },
    );
    Object.defineProperty(navigator, 'locks', {
      configurable: true,
      value: { request: lockRequest },
    });

    await expect(request<{ ok: boolean }>('/api/protected')).resolves.toEqual({
      ok: true,
    });

    expect(lockRequest).toHaveBeenCalledWith(
      'openclockwork:refresh-token',
      expect.any(Function),
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][0]).toBe('/api/protected');
    expect(fetchMock.mock.calls[1][0]).toBe('/api/protected');
    expect(fetchMock.mock.calls[1][1]?.headers).toMatchObject({
      Authorization: `Bearer ${newAccess}`,
    });
  });

  it('does not retry an old request under a different newly logged-in identity', async () => {
    const oldAccess = token('employee-1', 'session-1', 'old-access');
    const oldRefresh = token('employee-1', 'session-1', 'old-refresh');
    const otherAccess = token('employee-2', 'session-2', 'new-access');
    const otherRefresh = token('employee-2', 'session-2', 'new-refresh');
    storage.setItem(TOKEN_STORAGE_KEY, oldAccess);
    storage.setItem(REFRESH_STORAGE_KEY, oldRefresh);
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ message: 'expired' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    Object.defineProperty(navigator, 'locks', {
      configurable: true,
      value: {
        request: async (
          _name: string,
          callback: () => Promise<string | null>,
        ) => {
          storage.setItem(TOKEN_STORAGE_KEY, otherAccess);
          storage.setItem(REFRESH_STORAGE_KEY, otherRefresh);
          return callback();
        },
      },
    });

    await expect(request('/api/protected')).rejects.toMatchObject({
      status: 401,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(storage.getItem(TOKEN_STORAGE_KEY)).toBe(otherAccess);
    expect(storage.getItem(REFRESH_STORAGE_KEY)).toBe(otherRefresh);
  });
});
