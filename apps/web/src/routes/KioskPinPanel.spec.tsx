import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { vi } from 'vitest';
import { ApiError } from '../api/client';
import type { KioskActivityState } from '../api/terminal-device';
import { renderWithProviders } from '../test-utils';
import { KioskPinPanel } from './KioskPinPanel';

const challenge = vi.fn();
const identify = vi.fn();
const book = vi.fn();
const activityState = vi.fn();
const selectActivity = vi.fn();
vi.mock('../api/terminal-device', () => ({
  createKioskChallenge: (...args: unknown[]) => challenge(...args),
  identifyAtKiosk: (...args: unknown[]) => identify(...args),
  bookAtKiosk: (...args: unknown[]) => book(...args),
  loadKioskActivityState: (...args: unknown[]) => activityState(...args),
  selectKioskActivity: (...args: unknown[]) => selectActivity(...args),
}));
const onDeviceRevoked = vi.fn();
const props = {
  deviceToken: 'device-only',
  online: true,
  serverOffsetMs: 0,
  onDeviceRevoked,
};
const receipt = {
  code: 'TERMINAL_BOOKED',
  action: 'clock-in',
  bookedAt: '2026-09-30T08:00:00Z',
  receiptId: 'receipt',
};
const catalog = {
  enabled: true,
  activities: [
    {
      id: 'sorting',
      name: 'Sortieren',
      projectId: 'warehouse',
      projectName: 'Lager',
    },
    {
      id: 'packing',
      name: 'Verpacken',
      projectId: 'warehouse',
      projectName: 'Lager',
    },
  ],
  selectedActivityId: 'packing',
} satisfies KioskActivityState;

beforeEach(() => {
  vi.resetAllMocks();
  challenge.mockResolvedValue({
    payload: 'fresh-challenge',
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  });
  identify.mockResolvedValue({
    grant: 'secret-grant',
    expiresAt: new Date(Date.now() + 30_000).toISOString(),
    displayName: 'Alex E.',
    action: 'clock-in',
    requiresLocation: false,
  });
  book.mockResolvedValue(receipt);
  activityState.mockResolvedValue({
    enabled: false,
    activities: [],
    selectedActivityId: null,
  });
  selectActivity.mockResolvedValue({ outcome: 'switched' });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function enterPin() {
  fireEvent.click(screen.getByRole('button', { name: 'Mit PIN anmelden' }));
  fireEvent.change(screen.getByLabelText('Personalnummer'), {
    target: { value: '0012' },
  });
  fireEvent.change(screen.getByLabelText('Terminal-PIN'), {
    target: { value: '00123456' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Anmeldung prüfen' }));
}

function identifyForClockOut(grant = 'clock-out-grant') {
  identify.mockResolvedValueOnce({
    grant,
    expiresAt: new Date(Date.now() + 30_000).toISOString(),
    displayName: 'Alex E.',
    action: 'clock-out',
    requiresLocation: false,
  });
  book.mockResolvedValue({ ...receipt, action: 'clock-out' });
}

it('preserves lexical credentials and requires a separate explicit booking confirmation', async () => {
  const rendered = renderWithProviders(<KioskPinPanel {...props} />);
  expect(activityState).not.toHaveBeenCalled();
  enterPin();
  const confirm = await screen.findByRole('button', {
    name: 'Jetzt einstempeln',
  });
  expect(identify).toHaveBeenCalledWith(
    'device-only',
    {
      method: 'PIN',
      challengePayload: 'fresh-challenge',
      personalNo: '0012',
      pin: '00123456',
    },
    expect.any(AbortSignal),
  );
  expect(book).not.toHaveBeenCalled();
  expect(activityState).toHaveBeenCalledExactlyOnceWith(
    'device-only',
    'secret-grant',
    expect.any(AbortSignal),
  );
  expect(screen.queryByRole('group', { name: /Tätigkeit/ })).toBeNull();
  expect(screen.queryByLabelText('Terminal-PIN')).toBeNull();
  expect(rendered.queryClient.getMutationCache().getAll()).toHaveLength(0);
  fireEvent.click(confirm);
  fireEvent.click(confirm);
  await screen.findByText('Einstempeln bestätigt');
  expect(book).toHaveBeenCalledTimes(1);
  expect(book).toHaveBeenCalledWith(
    'device-only',
    { grant: 'secret-grant', action: 'clock-in' },
    expect.any(AbortSignal),
  );
  expect(screen.queryByText(/Alex E\./)).toBeNull();
});

it('retries only the original booking after a lost response, without another identification', async () => {
  activityState.mockResolvedValueOnce(catalog);
  book.mockRejectedValueOnce(new TypeError('network failed'));
  renderWithProviders(<KioskPinPanel {...props} />);
  enterPin();
  await screen.findByRole('button', { name: 'Verpacken Lager', pressed: true });
  fireEvent.click(
    await screen.findByRole('button', { name: 'Jetzt einstempeln' }),
  );
  const retry = await screen.findByRole('button', {
    name: 'Dieselbe Buchung erneut prüfen',
  });
  expect(screen.queryByText(/Alex E\./)).toBeNull();
  expect(screen.queryByText('Verpacken')).toBeNull();
  fireEvent.click(retry);
  await screen.findByText('Einstempeln bestätigt');
  expect(identify).toHaveBeenCalledTimes(1);
  expect(book).toHaveBeenCalledTimes(2);
  expect(book.mock.calls[0][1]).toEqual({
    grant: 'secret-grant',
    action: 'clock-in',
    activityId: 'packing',
  });
  expect(book.mock.calls[1][1]).toEqual(book.mock.calls[0][1]);
});

it('preselects the eligible remembered activity and changes it locally before a two-tap clock-in', async () => {
  activityState.mockResolvedValueOnce(catalog);
  renderWithProviders(<KioskPinPanel {...props} />);
  enterPin();
  await screen.findByRole('button', { name: 'Verpacken Lager', pressed: true });
  fireEvent.click(
    screen.getByRole('button', { name: 'Sortieren Lager', pressed: false }),
  );
  expect(
    screen.getByRole('button', { name: 'Sortieren Lager', pressed: true }),
  ).toBeDefined();
  expect(book).not.toHaveBeenCalled();
  expect(selectActivity).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Jetzt einstempeln' }));
  await screen.findByText('Einstempeln bestätigt');
  expect(book).toHaveBeenCalledExactlyOnceWith(
    'device-only',
    {
      grant: 'secret-grant',
      action: 'clock-in',
      activityId: 'sorting',
    },
    expect.any(AbortSignal),
  );
  expect(screen.queryByText('Sortieren')).toBeNull();
});

it('allows an explicit clock-in without activity instead of the preselection', async () => {
  activityState.mockResolvedValueOnce(catalog);
  renderWithProviders(<KioskPinPanel {...props} />);
  enterPin();
  const none = await screen.findByRole('button', {
    name: 'Ohne Tätigkeit',
    pressed: false,
  });
  fireEvent.click(none);
  expect(
    screen.getByRole('button', { name: 'Ohne Tätigkeit', pressed: true }),
  ).toBeDefined();
  fireEvent.click(screen.getByRole('button', { name: 'Jetzt einstempeln' }));
  await screen.findByText('Einstempeln bestätigt');
  expect(book).toHaveBeenCalledExactlyOnceWith(
    'device-only',
    {
      grant: 'secret-grant',
      action: 'clock-in',
    },
    expect.any(AbortSignal),
  );
});

it.each([
  { activities: catalog.activities, label: 'other activities exist' },
  { activities: [], label: 'no eligible activities exist' },
])(
  'leaves no activity selected when the remembered one is ineligible ($label)',
  async ({ activities }) => {
    activityState.mockResolvedValueOnce({
      ...catalog,
      activities,
      selectedActivityId: 'no-longer-eligible',
    });
    renderWithProviders(<KioskPinPanel {...props} />);
    enterPin();
    await screen.findByRole('button', {
      name: 'Ohne Tätigkeit',
      pressed: true,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Jetzt einstempeln' }));
    await screen.findByText('Einstempeln bestätigt');
    expect(book.mock.calls[0][1]).toEqual({
      grant: 'secret-grant',
      action: 'clock-in',
    });
  },
);

it('can remember an explicitly chosen activity without clocking in', async () => {
  activityState.mockResolvedValueOnce(catalog);
  selectActivity.mockResolvedValueOnce({ outcome: 'remembered' });
  renderWithProviders(<KioskPinPanel {...props} />);
  enterPin();
  fireEvent.click(
    await screen.findByRole('button', { name: 'Sortieren Lager' }),
  );
  fireEvent.click(
    screen.getByRole('button', { name: 'Tätigkeitswahl übernehmen' }),
  );
  await screen.findByText('Tätigkeit vorgemerkt');
  expect(selectActivity).toHaveBeenCalledExactlyOnceWith(
    'device-only',
    {
      grant: 'secret-grant',
      activityId: 'sorting',
    },
    expect.any(AbortSignal),
  );
  expect(book).not.toHaveBeenCalled();
  expect(screen.queryByText(/Alex E\./)).toBeNull();
});

it('switches an open booking once, then permits a one-tap clock-out on a new grant without activity', async () => {
  identifyForClockOut();
  activityState
    .mockResolvedValueOnce(catalog)
    .mockResolvedValueOnce({ ...catalog, selectedActivityId: 'sorting' });
  renderWithProviders(<KioskPinPanel {...props} />);
  enterPin();
  fireEvent.click(
    await screen.findByRole('button', { name: 'Sortieren Lager' }),
  );
  expect(selectActivity).not.toHaveBeenCalled();
  const switchButton = screen.getByRole('button', {
    name: 'Tätigkeit wechseln',
  });
  fireEvent.click(switchButton);
  fireEvent.click(switchButton);
  await screen.findByText('Tätigkeit gewechselt');
  expect(selectActivity).toHaveBeenCalledExactlyOnceWith(
    'device-only',
    {
      grant: 'clock-out-grant',
      activityId: 'sorting',
    },
    expect.any(AbortSignal),
  );
  expect(book).not.toHaveBeenCalled();
  expect(
    screen.queryByRole('button', { name: 'Jetzt ausstempeln' }),
  ).toBeNull();
  expect(screen.queryByText('Sortieren')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Vorgang beenden' }));
  identifyForClockOut('fresh-clock-out-grant');
  enterPin();
  await screen.findByRole('button', { name: 'Sortieren Lager', pressed: true });
  fireEvent.click(screen.getByRole('button', { name: 'Jetzt ausstempeln' }));
  await screen.findByText('Ausstempeln bestätigt');
  expect(book).toHaveBeenCalledExactlyOnceWith(
    'device-only',
    {
      grant: 'fresh-clock-out-grant',
      action: 'clock-out',
    },
    expect.any(AbortSignal),
  );
});

it('can clock out immediately while the catalog is still loading and discards late options', async () => {
  identifyForClockOut();
  let finish!: (value: KioskActivityState) => void;
  activityState.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  renderWithProviders(<KioskPinPanel {...props} />);
  enterPin();
  await screen.findByText('Tätigkeiten werden geladen …');
  fireEvent.click(screen.getByRole('button', { name: 'Jetzt ausstempeln' }));
  await screen.findByText('Ausstempeln bestätigt');
  expect(activityState.mock.calls[0][2].aborted).toBe(true);
  await act(async () => {
    finish(catalog);
  });
  expect(book.mock.calls[0][1]).toEqual({
    grant: 'clock-out-grant',
    action: 'clock-out',
  });
  expect(screen.queryByText('Verpacken')).toBeNull();
});

it.each([
  {
    action: 'clock-in',
    label: 'Jetzt einstempeln',
    message: 'Einstempeln bestätigt',
  },
  {
    action: 'clock-out',
    label: 'Jetzt ausstempeln',
    message: 'Ausstempeln bestätigt',
  },
])(
  'keeps ordinary $action available after an optional activity-load failure',
  async ({ action, label, message }) => {
    if (action === 'clock-out') identifyForClockOut();
    activityState.mockRejectedValueOnce(
      new ApiError(503, 'private catalog failure'),
    );
    renderWithProviders(<KioskPinPanel {...props} />);
    enterPin();
    await screen.findByText(/Stempeln ist weiterhin möglich/);
    expect(screen.queryByText('private catalog failure')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: label }));
    await screen.findByText(message);
    expect(book.mock.calls[0][1]).not.toHaveProperty('activityId');
  },
);

it('does not silently book without a stale selection, but offers another explicit plain booking', async () => {
  activityState.mockResolvedValueOnce(catalog);
  book.mockRejectedValueOnce(
    new ApiError(409, 'stale', 'TERMINAL_ACTIVITY_UNAVAILABLE'),
  );
  renderWithProviders(<KioskPinPanel {...props} />);
  enterPin();
  await screen.findByRole('button', { name: 'Verpacken Lager', pressed: true });
  fireEvent.click(screen.getByRole('button', { name: 'Jetzt einstempeln' }));
  await screen.findByText(/Stempeln ist weiterhin möglich/);
  expect(book).toHaveBeenCalledTimes(1);
  expect(screen.queryByText('Verpacken')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Jetzt einstempeln' }));
  await screen.findByText('Einstempeln bestätigt');
  expect(book.mock.calls[0][1]).toHaveProperty('activityId', 'packing');
  expect(book.mock.calls[1][1]).not.toHaveProperty('activityId');
});

it('clears personal state and offers no booking replay when the switch outcome is uncertain', async () => {
  identifyForClockOut();
  activityState.mockResolvedValueOnce(catalog);
  selectActivity.mockRejectedValueOnce(new TypeError('network failed'));
  renderWithProviders(<KioskPinPanel {...props} />);
  enterPin();
  fireEvent.click(
    await screen.findByRole('button', { name: 'Sortieren Lager' }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Tätigkeit wechseln' }));
  await screen.findByText(
    /Die Tätigkeitsänderung konnte nicht bestätigt werden/,
  );
  expect(screen.queryByText(/Alex E\./)).toBeNull();
  expect(screen.queryByText('Sortieren')).toBeNull();
  expect(
    screen.queryByRole('button', { name: 'Dieselbe Buchung erneut prüfen' }),
  ).toBeNull();
  expect(selectActivity).toHaveBeenCalledTimes(1);
  expect(book).not.toHaveBeenCalled();
});

it('discards the catalog from a cancelled grant even after a new sign-in', async () => {
  let finish!: (value: KioskActivityState) => void;
  activityState.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  renderWithProviders(<KioskPinPanel {...props} />);
  enterPin();
  await screen.findByText('Tätigkeiten werden geladen …');
  fireEvent.click(screen.getByRole('button', { name: 'Vorgang beenden' }));
  enterPin();
  await screen.findByRole('button', { name: 'Jetzt einstempeln' });
  await act(async () => {
    finish(catalog);
  });
  expect(activityState.mock.calls[0][2].aborted).toBe(true);
  expect(screen.queryByText('Verpacken')).toBeNull();
});

it('does not restore identity or a grant from an identification completed after cancellation', async () => {
  let finish!: (value: unknown) => void;
  identify.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  renderWithProviders(<KioskPinPanel {...props} />);
  enterPin();
  await waitFor(() => expect(identify).toHaveBeenCalledTimes(1));
  fireEvent.click(screen.getByRole('button', { name: 'Vorgang beenden' }));
  await act(async () => {
    finish({
      grant: 'late-secret',
      displayName: 'Late Name',
      action: 'clock-in',
      expiresAt: new Date(Date.now() + 30_000).toISOString(),
      requiresLocation: false,
    });
  });
  expect(screen.queryByText(/Late Name/)).toBeNull();
  expect(
    screen.queryByRole('button', { name: 'Jetzt einstempeln' }),
  ).toBeNull();
  expect(book).not.toHaveBeenCalled();
});

it('uses a neutral credential error without revoking the paired device', async () => {
  identify.mockRejectedValueOnce(
    new ApiError(
      401,
      'employee-sensitive-server-message',
      'TERMINAL_AUTH_FAILED',
    ),
  );
  renderWithProviders(<KioskPinPanel {...props} />);
  enterPin();
  await screen.findByText(/Anmeldung nicht möglich/);
  expect(screen.queryByText('employee-sensitive-server-message')).toBeNull();
  expect(onDeviceRevoked).not.toHaveBeenCalled();
  expect(book).not.toHaveBeenCalled();
});

it('requires a new explicit confirmation if location becomes mandatory', async () => {
  const position = vi.fn((resolve: PositionCallback) =>
    resolve({
      coords: { latitude: 49, longitude: 9, accuracy: 10 },
      timestamp: Date.now(),
    } as GeolocationPosition),
  );
  const locationNavigator = Object.create(navigator);
  Object.defineProperty(locationNavigator, 'geolocation', {
    value: { getCurrentPosition: position },
  });
  vi.stubGlobal('navigator', locationNavigator);
  book.mockRejectedValueOnce(
    new ApiError(400, 'location required', 'TERMINAL_GPS_REQUIRED'),
  );
  renderWithProviders(<KioskPinPanel {...props} />);
  enterPin();
  fireEvent.click(
    await screen.findByRole('button', { name: 'Jetzt einstempeln' }),
  );
  await screen.findByText(/Für diese Buchung ist jetzt/);
  expect(book).toHaveBeenCalledTimes(1);
  expect(position).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Jetzt einstempeln' }));
  await screen.findByText('Einstempeln bestätigt');
  expect(position).toHaveBeenCalledWith(
    expect.any(Function),
    expect.any(Function),
    { enableHighAccuracy: true, maximumAge: 0, timeout: 15_000 },
  );
  expect(book.mock.calls[1][1]).toMatchObject({
    grant: 'secret-grant',
    action: 'clock-in',
    latitude: 49,
    longitude: 9,
  });
  vi.unstubAllGlobals();
});

it('removes a pending identity when the terminal configuration changes', async () => {
  const rendered = renderWithProviders(
    <KioskPinPanel {...props} authConfigVersion={1} />,
  );
  enterPin();
  await screen.findByRole('button', { name: 'Jetzt einstempeln' });
  rendered.rerender(<KioskPinPanel {...props} authConfigVersion={2} />);
  await waitFor(() => expect(screen.queryByText(/Alex E\./)).toBeNull());
  expect(
    screen.queryByRole('button', { name: 'Jetzt einstempeln' }),
  ).toBeNull();
  expect(book).not.toHaveBeenCalled();
});

it('forgets identity and blocks a late response after the kiosk moves to the background', async () => {
  let finish!: (value: unknown) => void;
  identify.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  renderWithProviders(<KioskPinPanel {...props} />);
  enterPin();
  await waitFor(() => expect(identify).toHaveBeenCalledTimes(1));
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  fireEvent(document, new Event('visibilitychange'));
  await act(async () => {
    finish({
      grant: 'background-secret',
      displayName: 'Hidden Person',
      action: 'clock-in',
      expiresAt: new Date(Date.now() + 30_000).toISOString(),
      requiresLocation: false,
    });
  });
  expect(screen.queryByText(/Hidden Person/)).toBeNull();
  expect(screen.queryByLabelText('Terminal-PIN')).toBeNull();
  expect(book).not.toHaveBeenCalled();
});

it('treats going offline after dispatch as uncertain and safely retries after reconnecting', async () => {
  book.mockImplementationOnce(() => new Promise(() => undefined));
  const rendered = renderWithProviders(<KioskPinPanel {...props} />);
  enterPin();
  fireEvent.click(
    await screen.findByRole('button', { name: 'Jetzt einstempeln' }),
  );
  await waitFor(() => expect(book).toHaveBeenCalledTimes(1));
  rendered.rerender(<KioskPinPanel {...props} online={false} />);
  expect(
    screen
      .getByRole('button', { name: 'Dieselbe Buchung erneut prüfen' })
      .hasAttribute('disabled'),
  ).toBe(true);
  expect(screen.queryByText(/Alex E\./)).toBeNull();
  rendered.rerender(<KioskPinPanel {...props} online />);
  fireEvent.click(
    screen.getByRole('button', { name: 'Dieselbe Buchung erneut prüfen' }),
  );
  await screen.findByText('Einstempeln bestätigt');
  expect(book.mock.calls[1][1]).toEqual(book.mock.calls[0][1]);
  expect(identify).toHaveBeenCalledTimes(1);
});

it('forgets entered credentials after inactivity and never authenticates offline', async () => {
  vi.useFakeTimers();
  const rendered = renderWithProviders(<KioskPinPanel {...props} />);
  fireEvent.click(screen.getByRole('button', { name: 'Mit PIN anmelden' }));
  fireEvent.change(screen.getByLabelText('Personalnummer'), {
    target: { value: '0012' },
  });
  fireEvent.change(screen.getByLabelText('Terminal-PIN'), {
    target: { value: '00123456' },
  });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(30_500);
  });
  expect(screen.queryByLabelText('Terminal-PIN')).toBeNull();
  rendered.rerender(<KioskPinPanel {...props} online={false} />);
  expect(
    screen
      .getByRole('button', { name: 'Mit PIN anmelden' })
      .hasAttribute('disabled'),
  ).toBe(true);
  expect(identify).not.toHaveBeenCalled();
});
