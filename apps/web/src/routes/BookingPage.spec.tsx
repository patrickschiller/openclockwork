import { afterEach, describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { onlineManager } from '@tanstack/react-query';
import { ApiError, type EmployeeRole } from '../api/client';
import { renderWithProviders } from '../test-utils';

const employeeMock = vi.fn();
const timeEntriesMock = vi.fn().mockResolvedValue([]);
const timeEntryApprovalsMock = vi.fn().mockResolvedValue([]);
const approvalHistoryMock = vi.fn().mockResolvedValue([]);
const clockInMock = vi.fn();
const clockOutMock = vi.fn();
const switchProjectMock = vi.fn();
const dailyBlockOptionMock = vi.fn();
const createDailyBlockMock = vi.fn();
const bookableProjectsMock = vi.fn().mockResolvedValue([]);
const activityOptionsMock = vi.fn();
const updateTimeEntryMock = vi.fn();
const splitTimeEntryMock = vi.fn();
const bookProjectRangeMock = vi.fn();
const violationsMock = vi.fn().mockResolvedValue([]);

vi.mock('../api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/client')>()),
  api: {
    employee: (...args: unknown[]) => employeeMock(...args),
    timeEntries: (...args: unknown[]) => timeEntriesMock(...args),
    timeEntryApprovals: (...args: unknown[]) => timeEntryApprovalsMock(...args),
    timeEntryApprovalHistory: (...args: unknown[]) =>
      approvalHistoryMock(...args),
    clockIn: (...args: unknown[]) => clockInMock(...args),
    clockOut: (...args: unknown[]) => clockOutMock(...args),
    switchTimeEntryProject: (...args: unknown[]) => switchProjectMock(...args),
    dailyBlockOption: (...args: unknown[]) => dailyBlockOptionMock(...args),
    createDailyBlock: (...args: unknown[]) => createDailyBlockMock(...args),
    bookableProjects: (...args: unknown[]) => bookableProjectsMock(...args),
    timeEntryActivityOptions: (...args: unknown[]) =>
      activityOptionsMock(...args),
    updateTimeEntry: (...args: unknown[]) => updateTimeEntryMock(...args),
    splitTimeEntry: (...args: unknown[]) => splitTimeEntryMock(...args),
    bookProjectRange: (...args: unknown[]) => bookProjectRangeMock(...args),
    violations: (...args: unknown[]) => violationsMock(...args),
  },
}));

let currentRole: EmployeeRole = 'Employee';
vi.mock('../app/auth', () => ({
  useCurrentUser: () => ({
    id: 'emp-1',
    email: 'e@test',
    firstName: 'Test',
    lastName: 'User',
    role: currentRole,
  }),
  useAuth: () => ({
    user: null,
    login: vi.fn(),
    logout: vi.fn(),
    loading: false,
  }),
}));

let onlineState = true;
vi.mock('../app/use-online', () => ({
  useOnline: () => onlineState,
}));

function entryFixture(overrides: Record<string, unknown> = {}) {
  return {
    id: 't-1',
    employeeId: 'emp-1',
    clockIn: new Date('2026-05-04T08:00:00Z').toISOString(),
    clockOut: new Date('2026-05-04T16:00:00Z').toISOString(),
    source: 'web',
    status: 'Pending',
    requiresApproval: false,
    latitude: null,
    longitude: null,
    accuracyMeters: null,
    projectId: null,
    projectCode: null,
    projectName: null,
    serviceOrderId: null,
    serviceOrderNo: null,
    serviceOrderTitle: null,
    activity: null,
    activityId: null,
    catalogActivityName: null,
    summary: { grossMinutes: 480, breakMinutes: 30, netMinutes: 450 },
    ...overrides,
  };
}

const PROJECTS = [
  { id: 'p-1', code: 'PRJ-001', name: 'Website Relaunch', serviceOrders: [] },
  {
    id: 'p-2',
    code: 'PRJ-002',
    name: 'ERP-Einführung',
    serviceOrders: [
      { id: 'so-1', orderNo: 'SA-1', title: 'Datenmigration' },
      { id: 'so-2', orderNo: 'SA-2', title: 'Schulung' },
    ],
  },
];

describe('BookingPage', () => {
  beforeEach(() => {
    currentRole = 'Employee';
    employeeMock.mockReset().mockResolvedValue({ allowWebTimeBooking: true });
    timeEntriesMock.mockClear().mockResolvedValue([]);
    timeEntryApprovalsMock.mockClear().mockResolvedValue([]);
    approvalHistoryMock.mockClear().mockResolvedValue([]);
    clockInMock
      .mockClear()
      .mockResolvedValue(entryFixture({ clockOut: null, status: 'Open' }));
    clockOutMock.mockClear();
    switchProjectMock.mockReset();
    dailyBlockOptionMock.mockClear().mockResolvedValue({
      enabled: false,
      dailyNetMinutes: 480,
      grossMinutes: 510,
      breakMinutes: 30,
      workdayCount: 5,
    });
    createDailyBlockMock
      .mockClear()
      .mockResolvedValue(
        entryFixture({ source: 'DailyBlock', status: 'Approved' }),
      );
    bookableProjectsMock.mockClear().mockResolvedValue([]);
    activityOptionsMock.mockReset().mockResolvedValue([]);
    updateTimeEntryMock.mockReset().mockResolvedValue(entryFixture());
    splitTimeEntryMock.mockClear();
    bookProjectRangeMock.mockClear();
    violationsMock.mockClear().mockResolvedValue([]);
    onlineState = true;
  });

  afterEach(() => vi.restoreAllMocks());

  it('makes own approval status, next reviewer and history discoverable beside bookings', async () => {
    timeEntryApprovalsMock.mockResolvedValue([
      {
        entry: entryFixture({ requiresApproval: true }),
        revision: 4,
        employeeName: 'Test User',
        managerId: 'manager-1',
        managerName: 'Maria Manager',
        state: 'PendingManager',
        canDecide: false,
      },
    ]);
    approvalHistoryMock.mockResolvedValue([
      {
        id: 'history-1',
        actorId: 'manager-1',
        actorName: 'Maria Manager',
        action: 'FrameApprovalInvalidated',
        reason: 'Zeitraum geändert',
        occurredAt: '2026-05-04T16:00:00Z',
      },
    ]);
    const { BookingPage } = await import('./BookingPage');
    renderWithProviders(<BookingPage />);
    expect(
      await screen.findByText(
        'Rahmenzeit-Genehmigungen für meine Zeitbuchungen',
      ),
    ).toBeDefined();
    expect(await screen.findByText('Wartet auf Führungskraft')).toBeDefined();
    expect(
      screen.getByText(/Nächster Schritt: Maria Manager/).textContent,
    ).toContain('Genehmigungen → Zeitbuchungen');
    expect(timeEntryApprovalsMock).toHaveBeenCalledWith('own');
    expect(
      screen.queryByRole('button', { name: 'Als Führungskraft genehmigen' }),
    ).toBeNull();
    fireEvent.click(
      screen.getByRole('button', { name: 'Genehmigungsverlauf' }),
    );
    expect(await screen.findByText('Zeitraum geändert')).toBeDefined();
  });

  it('renders the "not clocked in" state when there is no open entry', async () => {
    const { BookingPage } = await import('./BookingPage');
    renderWithProviders(<BookingPage />);
    await waitFor(() => {
      expect(screen.getByText(/Nicht eingestempelt/i)).toBeDefined();
    });
  });

  it('renders the open entry state when there is one', async () => {
    timeEntriesMock.mockResolvedValueOnce([
      entryFixture({ clockOut: null, status: 'Open', summary: null }),
    ]);
    const { BookingPage } = await import('./BookingPage');
    renderWithProviders(<BookingPage />);
    await waitFor(() => {
      expect(screen.getAllByText(/Eingestempelt/i).length).toBeGreaterThan(0);
    });
  });

  it('shows the offline banner and disables both buttons when offline', async () => {
    onlineState = false;
    const { BookingPage } = await import('./BookingPage');
    renderWithProviders(<BookingPage />);
    expect(screen.getByText(/Offline/i)).toBeDefined();
    expect(
      screen.getByText(/Buchungen sind aktuell deaktiviert/i),
    ).toBeDefined();
    const buttons = screen.getAllByRole('button');
    const kommen = buttons.find((b) => /Kommen/.test(b.textContent ?? ''));
    const gehen = buttons.find((b) => /Gehen/.test(b.textContent ?? ''));
    expect(kommen?.hasAttribute('disabled')).toBe(true);
    expect(gehen?.hasAttribute('disabled')).toBe(true);
  });

  it('shows the terminal link and keeps booking history available with direct booking disabled', async () => {
    employeeMock.mockResolvedValue({ allowWebTimeBooking: false });
    timeEntriesMock.mockResolvedValue([
      entryFixture({ source: 'Terminal', activity: 'Abnahme vorbereitet' }),
    ]);
    const { BookingPage } = await import('./BookingPage');
    renderWithProviders(<BookingPage />);

    expect(await screen.findByText('Zeitbuchung am Terminal')).toBeDefined();
    expect(
      screen.getByRole('link', { name: 'Terminal' }).getAttribute('href'),
    ).toBe('/terminal');
    expect(screen.queryByRole('button', { name: 'Kommen' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Gehen' })).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Tagesblock buchen' }),
    ).toBeNull();
    expect(await screen.findByText('Abnahme vorbereitet')).toBeDefined();
  });

  it.each([
    {
      action: 'Kommen',
      entries: [],
      status: 'Nicht eingestempelt',
      request: clockInMock,
    },
    {
      action: 'Gehen',
      entries: [
        entryFixture({ clockOut: null, status: 'Open', summary: null }),
      ],
      status: 'Eingestempelt',
      request: clockOutMock,
    },
  ])(
    'rolls back $action and reloads the setting if HR requires terminal booking during the session',
    async ({ action, entries, status, request }) => {
      timeEntriesMock.mockResolvedValue(entries);
      request.mockRejectedValueOnce(
        new ApiError(
          403,
          'Web time booking is disabled',
          'WEB_TIME_BOOKING_DISABLED',
        ),
      );
      const { BookingPage } = await import('./BookingPage');
      renderWithProviders(<BookingPage />);
      const actionButton = await screen.findByRole('button', { name: action });
      await waitFor(() =>
        expect(actionButton.hasAttribute('disabled')).toBe(false),
      );

      employeeMock.mockResolvedValue({ allowWebTimeBooking: false });
      fireEvent.click(actionButton);

      expect(await screen.findByText('Zeitbuchung am Terminal')).toBeDefined();
      expect(screen.getByText(status, { exact: true })).toBeDefined();
      expect(screen.queryByRole('button', { name: action })).toBeNull();
      await waitFor(() => expect(employeeMock).toHaveBeenCalledTimes(2));
    },
  );

  it('displays the running project and switches it with a required order and optional description', async () => {
    const originallyRunning = entryFixture({
      revision: 3,
      clockOut: null,
      status: 'Open',
      projectId: 'p-1',
      projectCode: 'PRJ-001',
      projectName: 'Website Relaunch',
      summary: null,
    });
    timeEntriesMock.mockResolvedValue([originallyRunning]);
    bookableProjectsMock.mockResolvedValue(PROJECTS);
    switchProjectMock.mockImplementation(async () => {
      const first = {
        ...originallyRunning,
        clockOut: '2026-05-04T10:00:00.000Z',
      };
      const second = entryFixture({
        id: 't-2',
        revision: 0,
        clockIn: first.clockOut,
        clockOut: null,
        status: 'Open',
        projectId: 'p-2',
        projectCode: 'PRJ-002',
        projectName: 'ERP-Einführung',
        serviceOrderId: 'so-1',
        serviceOrderNo: 'SA-1',
        serviceOrderTitle: 'Datenmigration',
        activity: 'Daten importieren',
        summary: null,
      });
      timeEntriesMock.mockResolvedValue([second, first]);
      return { first, second };
    });
    const { BookingPage } = await import('./BookingPage');
    renderWithProviders(<BookingPage />);

    expect(
      await screen.findByText('Aktuelles Projekt: PRJ-001 · Website Relaunch'),
    ).toBeDefined();
    fireEvent.click(
      await screen.findByRole('button', { name: 'Projekt wechseln' }),
    );
    const dialog = within(screen.getByRole('dialog'));
    fireEvent.change(dialog.getByLabelText('Projekt'), {
      target: { value: 'p-2' },
    });
    const confirm = dialog.getByRole('button', { name: 'Projekt wechseln' });
    expect(confirm.hasAttribute('disabled')).toBe(true);
    fireEvent.change(dialog.getByLabelText(/Service-Auftrag/i), {
      target: { value: 'so-1' },
    });
    fireEvent.change(dialog.getByLabelText(/Tätigkeit/i), {
      target: { value: '  Daten importieren  ' },
    });
    fireEvent.click(confirm);

    expect(
      await screen.findByText(
        'Aktuelles Projekt: PRJ-002 · ERP-Einführung / SA-1 · Datenmigration',
      ),
    ).toBeDefined();
    expect(
      screen.getByText('Aktuelle Tätigkeit: Daten importieren'),
    ).toBeDefined();
    expect(switchProjectMock).toHaveBeenCalledWith('t-1', {
      revision: 3,
      projectId: 'p-2',
      serviceOrderId: 'so-1',
      activity: 'Daten importieren',
    });
    expect(clockInMock).not.toHaveBeenCalled();
    expect(clockOutMock).not.toHaveBeenCalled();
  });

  it('does not queue a project switch when the connection drops before dispatch', async () => {
    timeEntriesMock.mockResolvedValue([
      entryFixture({ revision: 3, clockOut: null, status: 'Open' }),
    ]);
    bookableProjectsMock.mockResolvedValue(PROJECTS);
    switchProjectMock.mockRejectedValue(new TypeError('Network unavailable'));
    const { BookingPage } = await import('./BookingPage');
    renderWithProviders(<BookingPage />);

    fireEvent.click(
      await screen.findByRole('button', { name: 'Projekt wechseln' }),
    );
    const dialog = within(screen.getByRole('dialog'));
    fireEvent.change(dialog.getByLabelText('Projekt'), {
      target: { value: 'p-1' },
    });
    const confirm = dialog.getByRole('button', { name: 'Projekt wechseln' });
    const previousOnlineState = onlineManager.isOnline();
    onlineManager.setOnline(false);
    try {
      fireEvent.click(confirm);
      await dialog.findByRole('alert');
      expect(confirm.hasAttribute('disabled')).toBe(false);
      expect(switchProjectMock).toHaveBeenCalledTimes(1);
    } finally {
      onlineManager.setOnline(previousOnlineState);
    }
  });

  it('sends project, service order, and activity with clock-in', async () => {
    bookableProjectsMock.mockResolvedValue(PROJECTS);
    const { BookingPage } = await import('./BookingPage');
    renderWithProviders(<BookingPage />);

    const projectSelect = await screen.findByLabelText('Projekt');
    fireEvent.change(projectSelect, { target: { value: 'p-2' } });
    const orderSelect = await screen.findByLabelText(/Service-Auftrag/i);
    fireEvent.change(orderSelect, { target: { value: 'so-1' } });
    fireEvent.change(screen.getByLabelText(/Tätigkeit/i), {
      target: { value: 'Daten migriert' },
    });
    expect(screen.queryByLabelText('Tätigkeit aus dem Katalog')).toBeNull();
    expect(activityOptionsMock).not.toHaveBeenCalled();

    const kommen = screen
      .getAllByRole('button')
      .find((b) => /Kommen/.test(b.textContent ?? ''));
    fireEvent.click(kommen as HTMLElement);

    await waitFor(() => {
      expect(clockInMock).toHaveBeenCalledWith(
        expect.objectContaining({
          employeeId: 'emp-1',
          projectId: 'p-2',
          serviceOrderId: 'so-1',
          activity: 'Daten migriert',
        }),
      );
    });
    expect(clockInMock.mock.calls[0][0]).not.toHaveProperty('activityId');
  });

  it('disables "Kommen" until the mandatory service order is chosen', async () => {
    bookableProjectsMock.mockResolvedValue(PROJECTS);
    const { BookingPage } = await import('./BookingPage');
    renderWithProviders(<BookingPage />);

    const projectSelect = await screen.findByLabelText('Projekt');
    fireEvent.change(projectSelect, { target: { value: 'p-2' } });

    const kommen = screen
      .getAllByRole('button')
      .find((b) => /Kommen/.test(b.textContent ?? ''));
    expect(kommen?.hasAttribute('disabled')).toBe(true);
    expect(
      screen.getByText(/erfordert die Auswahl eines Service-Auftrags/i),
    ).toBeDefined();

    fireEvent.change(screen.getByLabelText(/Service-Auftrag/i), {
      target: { value: 'so-2' },
    });
    await waitFor(() => {
      expect(kommen?.hasAttribute('disabled')).toBe(false);
    });
  });

  it('hides the project selector when no bookable projects exist', async () => {
    const { BookingPage } = await import('./BookingPage');
    renderWithProviders(<BookingPage />);
    await waitFor(() => {
      expect(screen.getByText(/Nicht eingestempelt/i)).toBeDefined();
    });
    expect(screen.queryByLabelText('Projekt')).toBeNull();
  });

  it('shows badge and activity on booked entries', async () => {
    timeEntriesMock.mockResolvedValue([
      entryFixture({
        projectId: 'p-2',
        projectCode: 'PRJ-002',
        projectName: 'ERP-Einführung',
        serviceOrderId: 'so-1',
        serviceOrderNo: 'SA-1',
        serviceOrderTitle: 'Datenmigration',
        activity: 'Importskripte getestet',
      }),
    ]);
    const { BookingPage } = await import('./BookingPage');
    renderWithProviders(<BookingPage />);
    await waitFor(() => {
      expect(screen.getByText('PRJ-002 · SA-1')).toBeDefined();
      expect(screen.getByText('Importskripte getestet')).toBeDefined();
    });
  });

  it('books the configured daily target without an approval request', async () => {
    dailyBlockOptionMock.mockResolvedValue({
      enabled: true,
      dailyNetMinutes: 495,
      grossMinutes: 525,
      breakMinutes: 30,
      workdayCount: 4,
    });
    const { BookingPage } = await import('./BookingPage');
    renderWithProviders(<BookingPage />);

    fireEvent.click(
      await screen.findByRole('button', { name: 'Tagesblock buchen' }),
    );
    expect(screen.getByText(/8h 45min Anwesenheit/i)).toBeDefined();
    fireEvent.click(
      screen.getByRole('button', { name: 'Block verbindlich buchen' }),
    );

    await waitFor(() => {
      expect(createDailyBlockMock).toHaveBeenCalledWith({
        date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
        start: '08:00',
        projectId: null,
        serviceOrderId: null,
        activity: null,
      });
    });
  });

  it('closes the daily-block dialog and shows the terminal hint after a booking setting change', async () => {
    dailyBlockOptionMock.mockResolvedValue({
      enabled: true,
      dailyNetMinutes: 480,
      grossMinutes: 510,
      breakMinutes: 30,
      workdayCount: 5,
    });
    createDailyBlockMock.mockRejectedValueOnce(
      new ApiError(
        403,
        'Web time booking is disabled',
        'WEB_TIME_BOOKING_DISABLED',
      ),
    );
    const { BookingPage } = await import('./BookingPage');
    renderWithProviders(<BookingPage />);

    fireEvent.click(
      await screen.findByRole('button', { name: 'Tagesblock buchen' }),
    );
    employeeMock.mockResolvedValue({ allowWebTimeBooking: false });
    fireEvent.click(
      screen.getByRole('button', { name: 'Block verbindlich buchen' }),
    );

    expect(await screen.findByText('Zeitbuchung am Terminal')).toBeDefined();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Tagesblock buchen' }),
    ).toBeNull();
    await waitFor(() => expect(employeeMock).toHaveBeenCalledTimes(2));
  });

  it('shows an existing-entry conflict in German', async () => {
    dailyBlockOptionMock.mockResolvedValue({
      enabled: true,
      dailyNetMinutes: 480,
      grossMinutes: 510,
      breakMinutes: 30,
      workdayCount: 5,
    });
    createDailyBlockMock.mockRejectedValue(
      Object.assign(new Error('Selected day already contains a time entry'), {
        code: 'DAILY_BLOCK_TIME_ENTRY_CONFLICT',
      }),
    );
    const { BookingPage } = await import('./BookingPage');
    renderWithProviders(<BookingPage />);

    fireEvent.click(
      await screen.findByRole('button', { name: 'Tagesblock buchen' }),
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Block verbindlich buchen' }),
    );

    expect(
      await screen.findByText(
        /Für den ausgewählten Tag ist bereits eine Zeitbuchung vorhanden/i,
      ),
    ).toBeDefined();
    expect(
      screen.queryByText('Selected day already contains a time entry'),
    ).toBeNull();
  });

  it('marks daily-block entries in the booking history', async () => {
    timeEntriesMock.mockResolvedValue([
      entryFixture({ source: 'DailyBlock', status: 'Approved' }),
    ]);
    const { BookingPage } = await import('./BookingPage');
    renderWithProviders(<BookingPage />);

    expect(await screen.findByText('Tagesblock')).toBeDefined();
  });

  it('shows core-time violation details for the current year', async () => {
    violationsMock.mockResolvedValue([
      {
        employeeId: 'emp-1',
        date: '2026-06-12',
        kind: 'LateArrival',
        boundary: '10:00–11:00',
        deltaMinutes: 60,
        windowLabel: 'Vormittag',
      },
    ]);
    const { BookingPage } = await import('./BookingPage');
    renderWithProviders(<BookingPage />);

    expect(
      await screen.findByText(/Kernzeitverstöße im laufenden Jahr \(1\)/i),
    ).toBeDefined();
    expect(
      screen.getByText(/12\.6\.2026 · Vormittag 10:00–11:00/i),
    ).toBeDefined();
    expect(
      screen.getByText(/Kernzeit zu spät begonnen · 60 Minuten/i),
    ).toBeDefined();
  });

  it('splits a closed entry via the dialog (object payload)', async () => {
    bookableProjectsMock.mockResolvedValue(PROJECTS);
    timeEntriesMock.mockResolvedValue([entryFixture()]);
    splitTimeEntryMock.mockResolvedValue({
      first: entryFixture(),
      second: entryFixture({ id: 't-2' }),
    });
    const { BookingPage } = await import('./BookingPage');
    renderWithProviders(<BookingPage />);

    const splitButton = await screen.findByRole('button', {
      name: 'Aufteilen',
    });
    fireEvent.click(splitButton);
    const confirm = await screen.findByRole('button', { name: /^Aufteilen$/ });
    fireEvent.click(confirm);

    await waitFor(() => {
      expect(splitTimeEntryMock).toHaveBeenCalledWith('t-1', {
        at: expect.any(String),
      });
    });
  });

  it('offers project/split actions on approved entries too (lock removed)', async () => {
    timeEntriesMock.mockResolvedValue([entryFixture({ status: 'Approved' })]);
    const { BookingPage } = await import('./BookingPage');
    renderWithProviders(<BookingPage />);
    await waitFor(() => {
      expect(screen.getByText('Genehmigt')).toBeDefined();
    });
    expect(screen.getByRole('button', { name: 'Projekt' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Aufteilen' })).toBeDefined();
  });

  it('changes only the catalog reference on an approved booking with a historical missing service order', async () => {
    const original = entryFixture({
      status: 'Approved',
      requiresApproval: true,
      projectId: 'p-2',
      projectCode: 'PRJ-002',
      projectName: 'ERP-Einführung',
      activityId: 'old',
      catalogActivityName: 'Pflügen',
      activity: '  Historisch erfasster Text  ',
    });
    bookableProjectsMock.mockResolvedValue(PROJECTS);
    timeEntriesMock.mockResolvedValue([original]);
    activityOptionsMock.mockResolvedValue([{ id: 'new', name: 'Sortieren' }]);
    updateTimeEntryMock.mockImplementation(async () => {
      const corrected = {
        ...original,
        activityId: 'new',
        catalogActivityName: 'Sortieren',
      };
      timeEntriesMock.mockResolvedValue([corrected]);
      return corrected;
    });
    const { BookingPage } = await import('./BookingPage');
    renderWithProviders(<BookingPage />);
    const row = (await screen.findByText('Genehmigt')).closest('li');
    const before = row?.textContent;
    fireEvent.click(await screen.findByRole('button', { name: 'Projekt' }));
    const dialog = within(
      screen.getByRole('dialog', { name: 'Buchung bearbeiten' }),
    );
    const picker = dialog.getByLabelText<HTMLSelectElement>(
      'Tätigkeit aus dem Katalog',
    );
    expect(picker.value).toBe('old');
    expect(
      dialog.getByLabelText<HTMLInputElement>(
        'Tätigkeit (für die Kundenauswertung)',
      ).value,
    ).toBe(original.activity);
    expect(
      dialog.getByLabelText<HTMLSelectElement>('Service-Auftrag').value,
    ).toBe('');
    expect(
      screen.getByRole('dialog').querySelector('input[type="datetime-local"]'),
    ).toBeNull();
    expect(
      (dialog.getByRole('button', { name: 'Speichern' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    await dialog.findByRole('option', { name: 'Sortieren' });
    expect(activityOptionsMock).toHaveBeenCalledExactlyOnceWith('t-1', 'p-2');
    fireEvent.change(picker, { target: { value: 'new' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Speichern' }));

    await waitFor(() =>
      expect(updateTimeEntryMock).toHaveBeenCalledExactlyOnceWith('t-1', {
        activityId: 'new',
      }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(
      (await screen.findByText('Genehmigt')).closest('li')?.textContent,
    ).toBe(before);
  });

  it('scopes the English picker to the new project without carrying the old activity or bypassing its required order', async () => {
    vi.spyOn(window, 'localStorage', 'get').mockReturnValue({
      length: 1,
      clear: vi.fn(),
      getItem: (key) => (key === 'openclockwork.locale' ? 'en' : null),
      key: () => 'openclockwork.locale',
      removeItem: vi.fn(),
      setItem: vi.fn(),
    });
    bookableProjectsMock.mockResolvedValue(PROJECTS);
    timeEntriesMock.mockResolvedValue([
      entryFixture({
        projectId: 'p-1',
        projectCode: 'PRJ-001',
        activityId: 'old',
        catalogActivityName: 'Old project activity',
      }),
    ]);
    activityOptionsMock.mockImplementation(async (_id, projectId) =>
      projectId === 'p-1'
        ? [{ id: 'old', name: 'Old project activity' }]
        : [{ id: 'new-project-activity', name: 'Rollout' }],
    );
    const { BookingPage } = await import('./BookingPage');
    renderWithProviders(<BookingPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Project' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Edit booking' }));
    await dialog.findByRole('option', { name: 'Old project activity' });

    fireEvent.change(dialog.getByLabelText('Project'), {
      target: { value: 'p-2' },
    });
    await dialog.findByRole('option', { name: 'Rollout' });
    expect(
      dialog.queryByRole('option', { name: 'Old project activity' }),
    ).toBeNull();
    const picker = dialog.getByLabelText<HTMLSelectElement>('Catalog activity');
    expect(picker.value).toBe('');
    fireEvent.change(picker, { target: { value: 'new-project-activity' } });
    const save = dialog.getByRole<HTMLButtonElement>('button', {
      name: 'Save',
    });
    expect(save.disabled).toBe(true);
    fireEvent.change(dialog.getByLabelText('Service order (required)'), {
      target: { value: 'so-1' },
    });
    expect(save.disabled).toBe(false);
    fireEvent.click(save);

    expect(activityOptionsMock.mock.calls).toEqual([
      ['t-1', 'p-1'],
      ['t-1', 'p-2'],
    ]);
    await waitFor(() =>
      expect(updateTimeEntryMock).toHaveBeenCalledExactlyOnceWith('t-1', {
        projectId: 'p-2',
        serviceOrderId: 'so-1',
        activityId: 'new-project-activity',
      }),
    );
  });

  it('shows a historical activity and allows explicitly removing it if the catalog fails to load', async () => {
    timeEntriesMock.mockResolvedValue([
      entryFixture({
        projectId: 'historical-project',
        projectName: 'Altes Projekt',
        activityId: 'archived',
        catalogActivityName: 'Archivierte Tätigkeit',
        activity: 'Freier Text',
      }),
    ]);
    activityOptionsMock.mockRejectedValue(new Error('network error'));
    const { BookingPage } = await import('./BookingPage');
    renderWithProviders(<BookingPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Projekt' }));
    const dialog = within(
      screen.getByRole('dialog', { name: 'Buchung bearbeiten' }),
    );
    expect(
      await dialog.findByText(
        'Katalogtätigkeiten konnten nicht geladen werden.',
      ),
    ).toBeDefined();
    expect(dialog.getByLabelText<HTMLSelectElement>('Projekt').value).toBe(
      'historical-project',
    );
    const picker = dialog.getByLabelText<HTMLSelectElement>(
      'Tätigkeit aus dem Katalog',
    );
    expect(picker.value).toBe('archived');
    expect(
      dialog.getByRole('option', { name: 'Archivierte Tätigkeit (aktuell)' }),
    ).toBeDefined();
    fireEvent.change(picker, { target: { value: '' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Speichern' }));

    await waitFor(() =>
      expect(updateTimeEntryMock).toHaveBeenCalledExactlyOnceWith('t-1', {
        activityId: null,
      }),
    );
  });

  it('does not offer the editor or load catalog options for another employee’s entry as an employee', async () => {
    timeEntriesMock.mockResolvedValue([
      entryFixture({ employeeId: 'someone-else' }),
    ]);
    const { BookingPage } = await import('./BookingPage');
    renderWithProviders(<BookingPage />);

    await screen.findByText(/8h 00min/);
    expect(screen.queryByRole('button', { name: 'Projekt' })).toBeNull();
    expect(activityOptionsMock).not.toHaveBeenCalled();
  });

  it.each(['Manager', 'HRAdmin'] as const)(
    'uses the entry-scoped catalog when a %s edits a supplied foreign entry',
    async (role) => {
      currentRole = role;
      timeEntriesMock.mockResolvedValue([
        entryFixture({
          employeeId: 'someone-else',
          projectId: 'owner-project',
        }),
      ]);
      activityOptionsMock.mockResolvedValue([
        { id: 'owner-activity', name: 'Tätigkeit des Projekts' },
      ]);
      const { BookingPage } = await import('./BookingPage');
      renderWithProviders(<BookingPage />);
      fireEvent.click(await screen.findByRole('button', { name: 'Projekt' }));
      const dialog = within(
        screen.getByRole('dialog', { name: 'Buchung bearbeiten' }),
      );
      await dialog.findByRole('option', { name: 'Tätigkeit des Projekts' });
      fireEvent.change(dialog.getByLabelText('Tätigkeit aus dem Katalog'), {
        target: { value: 'owner-activity' },
      });
      fireEvent.click(dialog.getByRole('button', { name: 'Speichern' }));

      expect(activityOptionsMock).toHaveBeenCalledExactlyOnceWith(
        't-1',
        'owner-project',
      );
      await waitFor(() =>
        expect(updateTimeEntryMock).toHaveBeenCalledExactlyOnceWith('t-1', {
          activityId: 'owner-activity',
        }),
      );
    },
  );

  it('books a retroactive range through the Nachtrag dialog', async () => {
    bookableProjectsMock.mockResolvedValue(PROJECTS);
    bookProjectRangeMock.mockResolvedValue({ entries: [entryFixture()] });
    const { BookingPage } = await import('./BookingPage');
    renderWithProviders(<BookingPage />);

    fireEvent.click(await screen.findByRole('button', { name: 'Nachtragen' }));
    // Two "Projekt" selects exist now (clock-in card + dialog) — pick the dialog's.
    const projectSelects = await screen.findAllByLabelText('Projekt');
    const dialogSelect = projectSelects.find((el) => el.id === 'range-project');
    fireEvent.change(dialogSelect as HTMLElement, { target: { value: 'p-1' } });
    fireEvent.change(screen.getByLabelText(/Tätigkeit/i), {
      target: { value: 'Review nachgetragen' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Nachtragen$/ }));

    await waitFor(() => {
      expect(bookProjectRangeMock).toHaveBeenCalledWith(
        expect.objectContaining({
          employeeId: 'emp-1',
          projectId: 'p-1',
          serviceOrderId: null,
          activity: 'Review nachgetragen',
          from: expect.any(String),
          to: expect.any(String),
        }),
      );
    });
  });
});
