import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { vi } from 'vitest';
import { ApiError } from '../api/client';
import type {
  KioskActivityState,
  TerminalIdentifyResult,
} from '../api/terminal-device';
import { renderWithProviders } from '../test-utils';
import { KioskPinPanel } from './KioskPinPanel';

const challenge = vi.fn();
const identify = vi.fn();
const book = vi.fn();
const activityState = vi.fn();
const selectActivity = vi.fn();
const submitQuantity = vi.fn();
vi.mock('../api/terminal-device', () => ({
  createKioskChallenge: (...args: unknown[]) => challenge(...args),
  identifyAtKiosk: (...args: unknown[]) => identify(...args),
  bookAtKiosk: (...args: unknown[]) => book(...args),
  loadKioskActivityState: (...args: unknown[]) => activityState(...args),
  selectKioskActivity: (...args: unknown[]) => selectActivity(...args),
  submitKioskQuantity: (...args: unknown[]) => submitQuantity(...args),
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
const warehouse = {
  id: 'warehouse',
  code: 'LAGER-A',
  name: 'Lager',
  unavailableReason: null,
};
const catalog = {
  enabled: true,
  projects: [warehouse],
  activities: [
    {
      id: 'sorting',
      name: 'Sortieren',
      projectId: 'warehouse',
      projectCode: 'LAGER-A',
      projectName: 'Lager',
    },
    {
      id: 'packing',
      name: 'Verpacken',
      projectId: 'warehouse',
      projectCode: 'LAGER-A',
      projectName: 'Lager',
    },
  ],
  selectedActivityId: 'packing',
} satisfies KioskActivityState;

const multiProjectCatalog = {
  ...catalog,
  projects: [
    {
      id: 'assembly',
      code: 'ARBEIT',
      name: 'Montage',
      unavailableReason: null,
    },
    {
      id: 'warehouse-annex',
      code: 'LAGER-B',
      name: 'Lager',
      unavailableReason: null,
    },
    warehouse,
  ],
  activities: [
    {
      id: 'assemble',
      name: 'Montieren',
      projectId: 'assembly',
      projectCode: 'ARBEIT',
      projectName: 'Montage',
    },
    {
      id: 'sorting-annex',
      name: 'Sortieren',
      projectId: 'warehouse-annex',
      projectCode: 'LAGER-B',
      projectName: 'Lager',
    },
    ...catalog.activities,
  ],
} satisfies KioskActivityState;

const projectList = () =>
  screen.findByRole('group', { name: 'Projekt auswählen' });
const openWarehouse = async () =>
  fireEvent.click(
    within(await projectList()).getByRole('button', { name: 'LAGER-A Lager' }),
  );
const backToProjects = () =>
  fireEvent.click(
    screen.getByRole('button', { name: 'Zurück zur Projektauswahl' }),
  );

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
    projects: [],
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

function identifyForClockOut(
  grant = 'clock-out-grant',
  pauseAction?: TerminalIdentifyResult['pauseAction'],
) {
  identify.mockResolvedValueOnce({
    grant,
    expiresAt: new Date(Date.now() + 30_000).toISOString(),
    displayName: 'Alex E.',
    action: 'clock-out',
    pauseAction,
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

it('offers pause end and clock-out during an active pause and confirms the break receipt', async () => {
  identifyForClockOut('pause-grant', 'pause-end');
  activityState.mockResolvedValueOnce(catalog);
  book.mockResolvedValue({ ...receipt, action: 'pause-end' });
  renderWithProviders(<KioskPinPanel {...props} />);
  enterPin();
  const end = await screen.findByRole('button', { name: 'Pause beenden' });
  expect(
    screen.getByRole('button', { name: 'Jetzt ausstempeln' }),
  ).toBeTruthy();
  expect(screen.queryByRole('group', { name: /Tätigkeit/ })).toBeNull();
  expect(activityState).not.toHaveBeenCalled();
  expect(book).not.toHaveBeenCalled();
  fireEvent.click(end);
  await screen.findByText('Pausenende erfasst');
  expect(book).toHaveBeenCalledWith(
    'device-only',
    { grant: 'pause-grant', action: 'pause-end' },
    expect.any(AbortSignal),
  );
});

it('retries only the original booking after a lost response, without another identification', async () => {
  activityState.mockResolvedValueOnce(catalog);
  book.mockRejectedValueOnce(new TypeError('network failed'));
  renderWithProviders(<KioskPinPanel {...props} />);
  enterPin();
  await openWarehouse();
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

it('opens even a lone project explicitly and preselects only within that project', async () => {
  activityState.mockResolvedValueOnce(catalog);
  renderWithProviders(<KioskPinPanel {...props} />);
  enterPin();
  await projectList();
  expect(screen.queryByRole('button', { name: 'Verpacken Lager' })).toBeNull();
  await openWarehouse();
  expect(
    screen.getByRole('button', { name: 'Verpacken Lager', pressed: true }),
  ).toBeTruthy();
  backToProjects();
  await openWarehouse();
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

it('shows assigned projects with service orders as disabled and still allows plain clock-in', async () => {
  activityState.mockResolvedValueOnce({
    ...catalog,
    projects: [
      ...catalog.projects,
      {
        id: 'website',
        code: 'PRJ-001',
        name: 'Website Relaunch',
        unavailableReason: 'SERVICE_ORDERS',
      },
    ],
  } satisfies KioskActivityState);
  renderWithProviders(<KioskPinPanel {...props} />);
  enterPin();

  const projects = within(await projectList());
  const blocked = projects.getByRole<HTMLButtonElement>('button', {
    name: 'PRJ-001 Website Relaunch',
    description: 'Service-Aufträge vorhanden',
  });
  expect(blocked.disabled).toBe(true);
  expect(projects.getByText('Service-Aufträge vorhanden')).toBeTruthy();
  expect(
    projects.getByRole<HTMLButtonElement>('button', { name: 'LAGER-A Lager' })
      .disabled,
  ).toBe(false);
  fireEvent.click(blocked);
  expect(screen.queryByRole('button', { name: 'Sortieren Lager' })).toBeNull();
  expect(selectActivity).not.toHaveBeenCalled();
  expect(book).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: 'Jetzt einstempeln' }));
  await screen.findByText('Einstempeln bestätigt');
  expect(book).toHaveBeenCalledExactlyOnceWith(
    'device-only',
    { grant: 'secret-grant', action: 'clock-in' },
    expect.any(AbortSignal),
  );
});

it('lists every project by name then code and books the chosen project activity in three taps', async () => {
  activityState.mockResolvedValueOnce(multiProjectCatalog);
  renderWithProviders(<KioskPinPanel {...props} />);
  enterPin();
  const projects = within(await projectList());
  const projectButtons = projects
    .getAllByRole('button')
    .filter((button) => button.textContent !== 'Ohne Tätigkeit');
  expect(projectButtons).toEqual([
    projects.getByRole('button', { name: 'LAGER-A Lager' }),
    projects.getByRole('button', { name: 'LAGER-B Lager' }),
    projects.getByRole('button', { name: 'ARBEIT Montage' }),
  ]);
  expect(screen.queryByRole('button', { name: 'Sortieren Lager' })).toBeNull();

  fireEvent.click(projects.getByRole('button', { name: 'LAGER-B Lager' }));
  expect(screen.getByText('LAGER-B · Lager')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Verpacken Lager' })).toBeNull();
  expect(
    screen.queryByRole('button', { name: 'Montieren Montage' }),
  ).toBeNull();
  const sorting = screen.getByRole('button', {
    name: 'Sortieren Lager',
    pressed: false,
  });
  fireEvent.click(sorting);
  expect(book).not.toHaveBeenCalled();
  expect(selectActivity).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Jetzt einstempeln' }));
  await screen.findByText('Einstempeln bestätigt');
  expect(book).toHaveBeenCalledExactlyOnceWith(
    'device-only',
    { grant: 'secret-grant', action: 'clock-in', activityId: 'sorting-annex' },
    expect.any(AbortSignal),
  );
});

it('limits remembered and unconfirmed choices to the open project and resets them on cancellation', async () => {
  activityState.mockResolvedValue(multiProjectCatalog);
  renderWithProviders(<KioskPinPanel {...props} />);
  enterPin();

  fireEvent.click(
    within(await projectList()).getByRole('button', { name: 'LAGER-B Lager' }),
  );
  fireEvent.click(
    screen.getByRole('button', { name: 'Sortieren Lager', pressed: false }),
  );
  backToProjects();
  fireEvent.click(screen.getByRole('button', { name: 'LAGER-A Lager' }));
  expect(
    screen.getByRole('button', { name: 'Verpacken Lager', pressed: true }),
  ).toBeTruthy();
  fireEvent.click(
    screen.getByRole('button', { name: 'Sortieren Lager', pressed: false }),
  );

  backToProjects();
  fireEvent.click(screen.getByRole('button', { name: 'LAGER-B Lager' }));
  expect(
    screen.getByRole('button', { name: 'Sortieren Lager', pressed: false }),
  ).toBeTruthy();
  expect(
    screen.queryByRole('button', { name: 'Tätigkeitswahl übernehmen' }),
  ).toBeNull();
  expect(book).not.toHaveBeenCalled();
  expect(selectActivity).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: 'Sortieren Lager' }));
  fireEvent.click(screen.getByRole('button', { name: 'Vorgang beenden' }));
  enterPin();
  await projectList();
  fireEvent.click(screen.getByRole('button', { name: 'Jetzt einstempeln' }));
  await screen.findByText('Einstempeln bestätigt');
  expect(book).toHaveBeenCalledExactlyOnceWith(
    'device-only',
    { grant: 'secret-grant', action: 'clock-in' },
    expect.any(AbortSignal),
  );
  expect(selectActivity).not.toHaveBeenCalled();
});

it('keeps the plain clock-out path to one tap before choosing a project', async () => {
  identifyForClockOut();
  activityState.mockResolvedValueOnce(multiProjectCatalog);
  renderWithProviders(<KioskPinPanel {...props} />);
  enterPin();
  await projectList();
  fireEvent.click(screen.getByRole('button', { name: 'Jetzt ausstempeln' }));
  await screen.findByText('Ausstempeln bestätigt');
  expect(book).toHaveBeenCalledExactlyOnceWith(
    'device-only',
    { grant: 'clock-out-grant', action: 'clock-out' },
    expect.any(AbortSignal),
  );
  expect(selectActivity).not.toHaveBeenCalled();
});

it('allows an explicit clock-in without activity instead of the preselection', async () => {
  activityState.mockResolvedValueOnce(catalog);
  renderWithProviders(<KioskPinPanel {...props} />);
  enterPin();
  await openWarehouse();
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
      projects: activities.length ? catalog.projects : [],
      activities,
      selectedActivityId: 'no-longer-eligible',
    });
    renderWithProviders(<KioskPinPanel {...props} />);
    enterPin();
    if (activities.length) await openWarehouse();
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

it('puts clock-in with the chosen activity before the no-booking preset', async () => {
  activityState.mockResolvedValueOnce(catalog);
  renderWithProviders(<KioskPinPanel {...props} />);
  enterPin();
  await openWarehouse();
  const choice = await screen.findByRole('button', { name: 'Sortieren Lager' });
  fireEvent.click(choice);
  const start = screen.getByRole('button', {
    name: 'Jetzt einstempeln',
    description: 'LAGER-A · Sortieren',
  });
  const preset = screen.getByRole('button', {
    name: 'Tätigkeitswahl übernehmen',
    description: 'Nur vormerken – ohne Einstempeln',
  });
  const buttons = screen.getAllByRole('button');
  expect(buttons.indexOf(choice)).toBeLessThan(buttons.indexOf(start));
  expect(buttons.indexOf(start)).toBeLessThan(buttons.indexOf(preset));
  expect(book).not.toHaveBeenCalled();
  fireEvent.click(start);
  await screen.findByText('Einstempeln bestätigt');
  expect(book).toHaveBeenCalledExactlyOnceWith(
    'device-only',
    { grant: 'secret-grant', action: 'clock-in', activityId: 'sorting' },
    expect.any(AbortSignal),
  );
  expect(selectActivity).not.toHaveBeenCalled();
});

it('makes a preset-only receipt distinguishable from a clock-in', async () => {
  activityState.mockResolvedValueOnce(catalog);
  selectActivity.mockResolvedValueOnce({ outcome: 'remembered' });
  renderWithProviders(<KioskPinPanel {...props} />);
  enterPin();
  await openWarehouse();
  fireEvent.click(
    await screen.findByRole('button', { name: 'Sortieren Lager' }),
  );
  fireEvent.click(
    screen.getByRole('button', { name: 'Tätigkeitswahl übernehmen' }),
  );
  await screen.findByText(/Nicht eingestempelt.*Jetzt einstempeln/);
  expect(book).not.toHaveBeenCalled();
  expect(screen.queryByText('Einstempeln bestätigt')).toBeNull();
  expect(screen.queryByText('Sortieren')).toBeNull();
});

it('can remember an explicitly chosen activity without clocking in', async () => {
  activityState.mockResolvedValueOnce(catalog);
  selectActivity.mockResolvedValueOnce({ outcome: 'remembered' });
  renderWithProviders(<KioskPinPanel {...props} />);
  enterPin();
  await openWarehouse();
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

it('offers pause start and an activity switch while working, then permits one-tap clock-out', async () => {
  identifyForClockOut('clock-out-grant', 'pause-start');
  activityState
    .mockResolvedValueOnce(catalog)
    .mockResolvedValueOnce({ ...catalog, selectedActivityId: 'sorting' });
  renderWithProviders(<KioskPinPanel {...props} />);
  enterPin();
  await openWarehouse();
  fireEvent.click(
    await screen.findByRole('button', { name: 'Sortieren Lager' }),
  );
  expect(selectActivity).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Pause beginnen' })).toBeTruthy();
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
  await openWarehouse();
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

it('refreshes available projects after a rejected activity and requires explicit confirmation', async () => {
  activityState
    .mockResolvedValueOnce(multiProjectCatalog)
    .mockResolvedValueOnce({
      ...multiProjectCatalog,
      projects: multiProjectCatalog.projects.map((project) =>
        project.id === 'warehouse-annex'
          ? { ...project, unavailableReason: 'NO_ACTIVE_ACTIVITIES' }
          : project,
      ),
      activities: multiProjectCatalog.activities.filter(
        ({ projectId }) => projectId !== 'warehouse-annex',
      ),
      selectedActivityId: 'packing',
    });
  book.mockRejectedValueOnce(
    new ApiError(409, 'stale', 'TERMINAL_ACTIVITY_UNAVAILABLE'),
  );
  renderWithProviders(<KioskPinPanel {...props} />);
  enterPin();
  fireEvent.click(
    within(await projectList()).getByRole('button', { name: 'LAGER-B Lager' }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Sortieren Lager' }));
  fireEvent.click(screen.getByRole('button', { name: 'Jetzt einstempeln' }));
  await screen.findByText(/Die Tätigkeit ist nicht mehr verfügbar/);
  const projects = within(await projectList());
  expect(
    projects.getByRole<HTMLButtonElement>('button', {
      name: 'LAGER-B Lager',
      description: 'Keine aktiven Tätigkeiten',
    }).disabled,
  ).toBe(true);
  expect(activityState).toHaveBeenCalledTimes(2);
  expect(activityState.mock.calls[1][1]).toBe('secret-grant');
  expect(book).toHaveBeenCalledTimes(1);

  fireEvent.click(projects.getByRole('button', { name: 'ARBEIT Montage' }));
  fireEvent.click(screen.getByRole('button', { name: 'Montieren Montage' }));
  fireEvent.click(screen.getByRole('button', { name: 'Jetzt einstempeln' }));
  await screen.findByText('Einstempeln bestätigt');
  expect(book.mock.calls.map(([, payload]) => payload)).toEqual([
    { grant: 'secret-grant', action: 'clock-in', activityId: 'sorting-annex' },
    { grant: 'secret-grant', action: 'clock-in', activityId: 'assemble' },
  ]);
});

it('keeps direct clock-in available during an activity refresh', async () => {
  activityState
    .mockResolvedValueOnce(catalog)
    .mockImplementationOnce(() => new Promise(() => undefined));
  book.mockRejectedValueOnce(
    new ApiError(409, 'stale', 'TERMINAL_ACTIVITY_UNAVAILABLE'),
  );
  renderWithProviders(<KioskPinPanel {...props} />);
  enterPin();
  await openWarehouse();
  await screen.findByRole('button', { name: 'Verpacken Lager', pressed: true });
  fireEvent.click(screen.getByRole('button', { name: 'Jetzt einstempeln' }));
  await screen.findByText('Tätigkeiten werden geladen …');
  expect(screen.queryByRole('button', { name: 'Verpacken Lager' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Jetzt einstempeln' }));
  await screen.findByText('Einstempeln bestätigt');
  expect(book.mock.calls[1][1]).toEqual({
    grant: 'secret-grant',
    action: 'clock-in',
  });
  expect(activityState.mock.calls[1][2].aborted).toBe(true);
});

it('requires a new PIN after the server expires the grant during activity refresh', async () => {
  activityState
    .mockResolvedValueOnce(catalog)
    .mockRejectedValueOnce(
      new ApiError(409, 'expired', 'TERMINAL_GRANT_EXPIRED'),
    );
  book.mockRejectedValueOnce(
    new ApiError(409, 'stale', 'TERMINAL_ACTIVITY_UNAVAILABLE'),
  );
  renderWithProviders(<KioskPinPanel {...props} />);
  enterPin();
  await openWarehouse();
  await screen.findByRole('button', { name: 'Verpacken Lager', pressed: true });
  fireEvent.click(screen.getByRole('button', { name: 'Jetzt einstempeln' }));
  await screen.findByRole('button', { name: 'Mit PIN anmelden' });
  expect(
    screen.queryByRole('button', { name: 'Jetzt einstempeln' }),
  ).toBeNull();
  expect(screen.queryByRole('button', { name: 'Verpacken Lager' })).toBeNull();
  expect(book).toHaveBeenCalledTimes(1);
});

it('clears personal state and offers no booking replay when the switch outcome is uncertain', async () => {
  identifyForClockOut();
  activityState.mockResolvedValueOnce(catalog);
  selectActivity.mockRejectedValueOnce(new TypeError('network failed'));
  renderWithProviders(<KioskPinPanel {...props} />);
  enterPin();
  await openWarehouse();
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
    finish(multiProjectCatalog);
  });
  expect(activityState.mock.calls[0][2].aborted).toBe(true);
  expect(screen.queryByRole('group', { name: 'Projekt auswählen' })).toBeNull();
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

it('clears the opened project and unconfirmed activity when the PIN grant expires', async () => {
  activityState.mockResolvedValue(multiProjectCatalog);
  renderWithProviders(<KioskPinPanel {...props} />);
  enterPin();
  fireEvent.click(
    within(await projectList()).getByRole('button', { name: 'LAGER-B Lager' }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Sortieren Lager' }));
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(Date.now() + 30_500));

  await screen.findByRole('button', { name: 'Mit PIN anmelden' });
  expect(screen.queryByRole('button', { name: 'Sortieren Lager' })).toBeNull();
  expect(
    screen.queryByRole('button', { name: 'Jetzt einstempeln' }),
  ).toBeNull();
  expect(book).not.toHaveBeenCalled();
  expect(selectActivity).not.toHaveBeenCalled();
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

const quantityPrompt = () => ({
  permission: 'once-only-private',
  activity: 'Verpacken',
  unit: 'Kisten',
  clockIn: '2026-09-30T06:00:00Z',
  clockOut: '2026-09-30T08:00:00Z',
  expiresAt: new Date(Date.now() + 30000).toISOString(),
});
const tap = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name }));
async function stopWithQuantity() {
  identifyForClockOut();
  book.mockResolvedValueOnce({
    ...receipt,
    action: 'clock-out',
    quantityPrompt: quantityPrompt(),
  });
  const rendered = renderWithProviders(
    <KioskPinPanel {...props} timeZone="Europe/Berlin" />,
  );
  enterPin();
  fireEvent.click(
    await screen.findByRole('button', { name: 'Jetzt ausstempeln' }),
  );
  await screen.findByText('Ausstempeln bestätigt');
  return rendered;
}

it('shows only the finished activity after a change, and saves once without a new PIN, booking or browser keyboard', async () => {
  identifyForClockOut();
  activityState.mockResolvedValueOnce(catalog);
  selectActivity.mockResolvedValueOnce({
    outcome: 'switched',
    quantityPrompt: quantityPrompt(),
  });
  // Observe both stores explicitly: the Node test environment may not
  // implement web storage, even though a kiosk browser always exposes it.
  const writes = vi.fn();
  for (const name of ['localStorage', 'sessionStorage']) {
    vi.stubGlobal(name, {
      getItem: () => null,
      setItem: writes,
      removeItem: vi.fn(),
    });
  }
  submitQuantity.mockResolvedValueOnce(undefined);
  renderWithProviders(<KioskPinPanel {...props} />);
  enterPin();
  await openWarehouse();
  tap('Sortieren Lager');
  tap('Tätigkeit wechseln');
  await screen.findByText('Tätigkeit gewechselt');
  expect(screen.getByText('Verpacken')).toBeTruthy();
  expect(screen.queryByText(/Alex E\./)).toBeNull();
  expect(document.querySelector('input')).toBeNull();
  expect(document.body.innerHTML).not.toContain('once-only-private');
  expect(JSON.stringify(writes.mock.calls)).not.toContain('once-only-private');
  const save = screen.getByRole('button', {
    name: 'Menge speichern',
  }) as HTMLButtonElement;
  expect(save.disabled).toBe(true);
  tap('0');
  expect(save.disabled).toBe(true);
  tap('3');
  tap('4');
  tap('Letzte Ziffer löschen');
  tap('6');
  expect(screen.getByText('36 Kisten')).toBeTruthy();
  fireEvent.click(save);
  fireEvent.click(save);
  await screen.findByText('Menge gespeichert');
  expect(submitQuantity).toHaveBeenCalledExactlyOnceWith(
    'device-only',
    { permission: 'once-only-private', quantity: 36 },
    expect.any(AbortSignal),
  );
  expect(identify).toHaveBeenCalledTimes(1);
  expect(book).not.toHaveBeenCalled();
  expect(selectActivity).toHaveBeenCalledTimes(1);
  expect(screen.queryByText('36 Kisten')).toBeNull();
});

it('confirms one-tap clock-out before the optional number and discards a skip', async () => {
  submitQuantity.mockResolvedValueOnce(undefined);
  await stopWithQuantity();
  expect(screen.getByText(/08:00:00.*10:00:00/)).toBeTruthy();
  expect(book).toHaveBeenCalledTimes(1);
  expect(submitQuantity).not.toHaveBeenCalled();
  for (let i = 0; i < 10; i++) tap('9');
  expect(
    (
      screen.getByRole('button', {
        name: 'Menge speichern',
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);
  tap('Überspringen');
  await screen.findByRole('button', { name: 'Mit PIN anmelden' });
  expect(submitQuantity).toHaveBeenCalledExactlyOnceWith('device-only', {
    permission: 'once-only-private',
    quantity: null,
  });
  expect(screen.queryByText('Verpacken')).toBeNull();
  expect(book).toHaveBeenCalledTimes(1);
});

it.each(['timeout', 'blur', 'offline'])(
  'forgets output on %s and never submits it automatically',
  async (reason) => {
    const rendered = await stopWithQuantity();
    tap('7');
    if (reason === 'timeout') {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(Date.now() + 30_500));
    } else if (reason === 'offline')
      rendered.rerender(<KioskPinPanel {...props} online={false} />);
    else fireEvent.blur(window);
    await screen.findByRole('button', { name: 'Mit PIN anmelden' });
    expect(screen.queryByText('7 Kisten')).toBeNull();
    expect(screen.queryByText('Verpacken')).toBeNull();
    expect(book).toHaveBeenCalledTimes(1);
    expect(submitQuantity).not.toHaveBeenCalled();
  },
);

it('fails only the optional step after a network error, with no replay of the completed booking', async () => {
  submitQuantity.mockRejectedValueOnce(new Error('offline'));
  await stopWithQuantity();
  tap('8');
  tap('Menge speichern');
  await screen.findByText(/Zeit gebucht.*Eintragseditor/);
  expect(book).toHaveBeenCalledTimes(1);
  expect(screen.queryByText('Verpacken')).toBeNull();
  expect(
    screen.queryByRole('button', { name: 'Jetzt ausstempeln' }),
  ).toBeNull();
});
