import { vi } from 'vitest';
import {
  bookAtKiosk,
  identifyAtKiosk,
  loadKioskActivityState,
  readTerminalDeviceToken,
  selectKioskActivity,
  storeTerminalDeviceToken,
} from './terminal-device';

const fetchMock = vi.fn();
beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset();
});
afterEach(() => vi.unstubAllGlobals());

it('sends kiosk credentials only with the device bearer and never refreshes an employee login', async () => {
  fetchMock.mockResolvedValue(
    new Response(
      JSON.stringify({ code: 'TERMINAL_AUTH_FAILED', message: 'Denied' }),
      { status: 401 },
    ),
  );
  await expect(
    identifyAtKiosk('device', {
      method: 'PIN',
      challengePayload: 'challenge',
      personalNo: '0012',
      pin: '00123456',
    }),
  ).rejects.toMatchObject({ code: 'TERMINAL_AUTH_FAILED' });
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(fetchMock).toHaveBeenCalledWith(
    '/api/terminals/kiosk/identify',
    expect.objectContaining({
      credentials: 'omit',
      cache: 'no-store',
      headers: expect.objectContaining({ Authorization: 'Bearer device' }),
    }),
  );
});

it('reads optional activity state without sending the PIN grant in the URL', async () => {
  fetchMock.mockResolvedValue(
    new Response(
      JSON.stringify({
        enabled: true,
        projects: [],
        activities: [],
        selectedActivityId: null,
      }),
    ),
  );
  const { signal } = new AbortController();
  await expect(
    loadKioskActivityState('device', 'grant', signal),
  ).resolves.toMatchObject({
    enabled: true,
    selectedActivityId: null,
  });
  expect(fetchMock).toHaveBeenCalledWith(
    '/api/terminals/kiosk/activity-state',
    expect.objectContaining({
      method: 'POST',
      credentials: 'omit',
      cache: 'no-store',
      headers: expect.objectContaining({ Authorization: 'Bearer device' }),
      body: JSON.stringify({ grant: 'grant' }),
      signal,
    }),
  );
});

it('selects an activity through the device-only action, not the booking endpoint', async () => {
  fetchMock.mockResolvedValue(
    new Response(JSON.stringify({ outcome: 'switched' })),
  );
  const payload = {
    grant: 'grant',
    activityId: 'c6a70bd1-744f-4d1c-bcef-5a38ce6c1c2c',
  };
  const { signal } = new AbortController();
  await expect(selectKioskActivity('device', payload, signal)).resolves.toEqual(
    {
      outcome: 'switched',
    },
  );
  expect(fetchMock).toHaveBeenCalledWith(
    '/api/terminals/kiosk/activity',
    expect.objectContaining({
      method: 'POST',
      credentials: 'omit',
      cache: 'no-store',
      headers: expect.objectContaining({ Authorization: 'Bearer device' }),
      body: JSON.stringify(payload),
      signal,
    }),
  );
});

it('preserves pairing for incorrect PINs but clears a confirmed device revocation', async () => {
  const values = new Map<string, string>();
  vi.spyOn(window, 'localStorage', 'get').mockReturnValue({
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  } as unknown as Storage);
  storeTerminalDeviceToken('device');
  fetchMock.mockResolvedValueOnce(
    new Response(JSON.stringify({ code: 'TERMINAL_AUTH_FAILED' }), {
      status: 401,
    }),
  );
  await expect(
    bookAtKiosk('device', { grant: 'grant', action: 'clock-in' }),
  ).rejects.toBeDefined();
  expect(readTerminalDeviceToken()).toBe('device');
  fetchMock.mockResolvedValueOnce(
    new Response(JSON.stringify({ code: 'TERMINAL_DEVICE_REVOKED' }), {
      status: 401,
    }),
  );
  await expect(
    bookAtKiosk('device', { grant: 'grant', action: 'clock-in' }),
  ).rejects.toBeDefined();
  expect(readTerminalDeviceToken()).toBeNull();
  vi.restoreAllMocks();
});
