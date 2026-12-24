import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  acceptsPassword,
  browserLogin,
  browserLogout,
  browserPost,
  forgetAccess,
  memoryAccess,
  readAccess,
  refreshBrowser,
  securityProfile,
  sessionPending,
} from './browser-session';

const token = (sub = 'one', sid = 'family') =>
  'header.' + btoa(JSON.stringify({ sub, sid })) + '.signature';
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
const context = () =>
  reply({
    proofs: { login: 'test', refresh: 'refresh-proof', logout: 'logout-proof' },
  });
const requests = vi.fn<typeof fetch>();
function prepare() {
  requests
    .mockResolvedValueOnce(context())
    .mockResolvedValueOnce(reply({ accessToken: token(), expiresIn: 900 }))
    .mockResolvedValueOnce(context());
  return browserLogin('test@example.invalid', 'synthetic');
}
describe('protected browser contract', () => {
  beforeEach(() => {
    const storage = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      clear: () => storage.clear(),
      removeItem: (key: string) => storage.delete(key),
      toJSON: () => Object.fromEntries(storage),
    });
    localStorage.clear();
    Object.assign(securityProfile, {
      protectedBrowser: true,
      strongPasswords: true,
    });
    vi.stubGlobal('fetch', requests);
    vi.stubGlobal('navigator', {
      locks: { request: (_key: string, fn: () => unknown) => fn() },
    });
  });
  afterEach(() => {
    forgetAccess();
    localStorage.clear();
    Object.assign(securityProfile, {
      protectedBrowser: false,
      strongPasswords: false,
    });
    requests.mockReset();
    vi.unstubAllGlobals();
  });
  it('uses Unicode code points, not code units, with the selected policy', () => {
    for (const n of [14, 15, 128, 129])
      expect(acceptsPassword('🌍'.repeat(n))).toBe(n === 15 || n === 128);
    securityProfile.strongPasswords = false;
    expect(acceptsPassword('x'.repeat(8))).toBe(true);
    expect(acceptsPassword('x'.repeat(8), true)).toBe(false);
    expect(acceptsPassword('x'.repeat(72), true)).toBe(true);
    expect(acceptsPassword('x'.repeat(73), true)).toBe(false);
  });
  it('never sends a cookie mutation without a purpose-bound proof', async () => {
    requests.mockResolvedValueOnce(
      reply({ proofs: { refresh: 'wrong-purpose' } }),
    );
    await expect(
      browserPost('/api/auth/browser/login', 'login', {}),
    ).rejects.toMatchObject({ reason: 'cookie' });
    expect(requests).toHaveBeenCalledTimes(1);
  });
  it('cannot install an access token after the browser rejected its cookie', async () => {
    requests
      .mockResolvedValueOnce(context())
      .mockResolvedValueOnce(reply({ accessToken: token(), expiresIn: 900 }))
      .mockResolvedValueOnce(reply({ proofs: { login: 'x' } }));
    await expect(
      browserLogin('test@example.invalid', 'synthetic'),
    ).rejects.toMatchObject({ reason: 'cookie' });
    expect(memoryAccess()).toBeNull();
  });
  it('never resumes protected access from legacy storage and rejects a different family on rotate', async () => {
    localStorage.setItem('test-token', 'obsolete');
    expect(readAccess('test-token')).toBeNull();
    await prepare();
    expect(memoryAccess()).toBe(token());
    expect(JSON.stringify(localStorage)).not.toContain(token());
    requests
      .mockResolvedValueOnce(context())
      .mockResolvedValueOnce(
        reply({ accessToken: token('other', 'different'), expiresIn: 900 }),
      );
    expect(await refreshBrowser(token())).toBeNull();
    expect(memoryAccess()).toBeNull();
  });
  it('serializes competing refreshes; a cross-tab generation change drops local authorization', async () => {
    await prepare();
    const newer = token() + '.renewed';
    requests
      .mockResolvedValueOnce(context())
      .mockResolvedValueOnce(reply({ accessToken: newer, expiresIn: 900 }));
    expect(
      await Promise.all([refreshBrowser(token()), refreshBrowser(token())]),
    ).toEqual([newer, newer]);
    expect(requests).toHaveBeenCalledTimes(5);
    localStorage.setItem('openclockwork.sessionGeneration', 'another');
    expect(memoryAccess()).toBeNull();
    expect(await refreshBrowser(newer)).toBeNull();
    expect(requests).toHaveBeenCalledTimes(5);
  });
  it('blocks offline restoration even when the network logout cannot finish', async () => {
    await prepare();
    requests.mockRejectedValueOnce(new Error('offline'));
    browserLogout();
    await Promise.resolve();
    expect(sessionPending()).toBe(true);
    expect(memoryAccess()).toBeNull();
    expect(localStorage.getItem('openclockwork.logoutPending')).toBe('1');
  });
});
