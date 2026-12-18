import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { onlineManager } from '@tanstack/react-query';
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { ApiError } from '../api/client';
import { renderWithProviders } from '../test-utils';
import { CalendarPage } from './CalendarPage';
import { DashboardPage } from './DashboardPage';
import { RequestsPage } from './RequestsPage';

const listRequestsMock = vi.fn();
const getRequestMock = vi.fn();
const getRequestEventsMock = vi.fn();
const updateDraftRequestMock = vi.fn();
const resubmitRequestMock = vi.fn();
const employeeDirectoryMock = vi.fn();
const employeesMock = vi.fn();
const createVacationRequestMock = vi.fn();
const createRequestMock = vi.fn();
const targetsMock = vi.fn();
const requestAuditMock = vi.fn();
const cancelRequestMock = vi.fn();
const vacationBalanceMock = vi.fn();
const fullBalance = {
  employeeId: 'requester',
  year: 2026,
  baseDays: 30,
  carryOverDays: 0,
  adjustmentDays: 0,
  totalEntitlement: 30,
  remainingDays: 30,
  approvedDays: 0,
  pendingDays: 0,
  carryOverExpiresOn: null,
  adjustmentReason: null,
};

vi.mock('../api/client', async (importOriginal) => ({
  ApiError: (await importOriginal<typeof import('../api/client')>()).ApiError,
  api: {
    createRequest: (...args: unknown[]) => createRequestMock(...args),
    timeAdjustmentTargets: (...args: unknown[]) => targetsMock(...args),
    requestTimeEntryAudit: (...args: unknown[]) => requestAuditMock(...args),
    cancelRequest: (...args: unknown[]) => cancelRequestMock(...args),
    listRequests: (...args: unknown[]) => listRequestsMock(...args),
    getRequest: (...args: unknown[]) => getRequestMock(...args),
    getRequestEvents: (...args: unknown[]) => getRequestEventsMock(...args),
    updateDraftRequest: (...args: unknown[]) => updateDraftRequestMock(...args),
    resubmitRequest: (...args: unknown[]) => resubmitRequestMock(...args),
    employeeDirectory: (...args: unknown[]) => employeeDirectoryMock(...args),
    employees: (...args: unknown[]) => employeesMock(...args),
    vacationBalance: (...args: unknown[]) => vacationBalanceMock(...args),
    account: vi
      .fn()
      .mockResolvedValue({ overtimeMinutes: 0, asOf: '2026-05-01T12:00:00Z' }),
    absences: vi.fn().mockResolvedValue([]),
    violations: vi.fn().mockResolvedValue([]),
    timeEntries: vi.fn().mockResolvedValue([]),
    createVacationRequest: (...args: unknown[]) =>
      createVacationRequestMock(...args),
  },
}));

vi.mock('../app/installation', () => ({
  useInstallation: () => ({ data: { timeZone: 'Europe/Berlin' } }),
}));

vi.mock('../app/auth', () => ({
  useCurrentUser: () => ({
    id: 'requester',
    firstName: 'Anna',
    lastName: 'Example',
    role: 'Employee',
  }),
}));

describe('request creation and draft revision', () => {
  const originalTimezone = process.env.TZ;
  beforeAll(() => {
    process.env.TZ = 'Europe/Berlin';
  });
  afterAll(() => {
    if (originalTimezone === undefined) delete process.env.TZ;
    else process.env.TZ = originalTimezone;
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
  beforeEach(() => {
    // Persisted locale wins over navigator.languages. Isolate it on Node 20
    // (jsdom storage) as well as newer Node versions (native localStorage).
    vi.spyOn(window, 'localStorage', 'get').mockReturnValue({
      length: 0,
      clear: vi.fn(),
      key: () => null,
      removeItem: vi.fn(),
      getItem: () => null,
      setItem: vi.fn(),
    });
    listRequestsMock.mockReset().mockResolvedValue([]);
    createRequestMock.mockReset().mockResolvedValue({});
    targetsMock.mockReset().mockResolvedValue([]);
    requestAuditMock.mockReset().mockResolvedValue([]);
    cancelRequestMock.mockReset().mockResolvedValue({});
    vacationBalanceMock.mockReset().mockResolvedValue(fullBalance);
    getRequestMock.mockReset();
    getRequestEventsMock.mockReset().mockResolvedValue([]);
    updateDraftRequestMock.mockReset().mockResolvedValue({});
    resubmitRequestMock.mockReset().mockResolvedValue({});
    employeesMock.mockClear();
    employeeDirectoryMock.mockClear().mockResolvedValue([
      { id: 'requester', firstName: 'Anna', lastName: 'Example' },
      { id: 'substitute', firstName: 'Bernd', lastName: 'Example' },
    ]);
    createVacationRequestMock.mockClear().mockResolvedValue({});
  });

  it('lets an employee select a colleague and submit without reading personnel records', async () => {
    renderWithProviders(<RequestsPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Neuer Antrag' }));

    const selection = await screen.findByLabelText('Vertretung (optional)');
    expect(
      await within(selection).findByRole('option', {
        name: 'Bernd Example',
      }),
    ).toBeDefined();
    expect(
      within(selection).queryByRole('option', {
        name: 'Anna Example',
      }),
    ).toBeNull();
    expect(employeeDirectoryMock).toHaveBeenCalled();
    expect(employeesMock).not.toHaveBeenCalled();

    fireEvent.change(selection, { target: { value: 'substitute' } });
    fireEvent.click(screen.getByRole('button', { name: 'Antrag stellen' }));

    await waitFor(() => {
      expect(createVacationRequestMock).toHaveBeenCalledWith(
        expect.objectContaining({
          employeeId: 'requester',
          substituteId: 'substitute',
        }),
      );
    });
  });
  const draft = {
    id: 'same-request',
    employeeId: 'requester',
    employeeName: 'Anna Example',
    type: 'Vacation',
    workflowState: 'Draft',
    status: 'Submitted',
    from: '2026-05-04T00:00:00.000Z',
    to: '2026-05-08T00:00:00.000Z',
    reason: 'Original reason',
    decisionNote: 'Bitte kürzen',
    substituteId: 'substitute',
    halfDayStart: true,
    halfDayEnd: false,
    calculatedDays: 4.5,
    updatedAt: '2026-05-01T12:00:00.001Z',
  };

  it.each(['PendingManager', 'Approved'])(
    'confirms and refreshes the same own vacation in state %s',
    async (workflowState) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-05-01T12:00:00Z'));
      const request = {
        ...draft,
        workflowState,
        status: workflowState === 'Approved' ? 'Approved' : 'Submitted',
      };
      let listedRequest = request;
      listRequestsMock.mockImplementation(async ({ status }) =>
        status && status !== listedRequest.status ? [] : [listedRequest],
      );
      vacationBalanceMock.mockResolvedValue({
        ...fullBalance,
        remainingDays: 25.5,
        approvedDays: workflowState === 'Approved' ? 4.5 : 0,
        pendingDays: workflowState === 'Approved' ? 0 : 4.5,
      });
      let finishCancellation!: () => void;
      cancelRequestMock.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishCancellation = () => {
              listedRequest = {
                ...request,
                workflowState: 'Cancelled',
                status: 'Cancelled',
              };
              vacationBalanceMock.mockResolvedValue(fullBalance);
              resolve(listedRequest);
            };
          }),
      );
      const { queryClient } = renderWithProviders(
        <>
          <RequestsPage />
          <DashboardPage />
          <CalendarPage />
        </>,
      );
      const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
      expect(
        (await screen.findByRole('progressbar')).getAttribute('aria-valuenow'),
      ).toBe('4.5');
      expect(await screen.findAllByTitle(/^Urlaub \(/)).toHaveLength(5);
      const action = await screen.findByRole('button', {
        name: 'Urlaub stornieren',
      });
      fireEvent.click(action);
      let dialog = screen.getByRole('dialog', { name: 'Urlaub stornieren?' });
      expect(
        within(dialog).getByText(/Anna Example · 4\.5\.2026 bis 8\.5\.2026/),
      ).toBeDefined();
      fireEvent.click(
        within(dialog).getByRole('button', { name: 'Abbrechen' }),
      );
      expect(cancelRequestMock).not.toHaveBeenCalled();

      fireEvent.click(action);
      dialog = screen.getByRole('dialog', { name: 'Urlaub stornieren?' });
      const confirm = within(dialog).getByRole('button', {
        name: 'Urlaub stornieren',
      });
      fireEvent.click(confirm);
      fireEvent.click(confirm);
      await waitFor(() => expect(cancelRequestMock).toHaveBeenCalledTimes(1));
      expect(cancelRequestMock).toHaveBeenCalledWith(
        request.id,
        'requester',
        undefined,
        request.updatedAt,
      );
      expect((confirm as HTMLButtonElement).disabled).toBe(true);
      await act(async () => finishCancellation());

      expect(await screen.findByText('Storniert')).toBeDefined();
      expect((await screen.findByRole('status')).textContent).toBe(
        'Der Urlaub wurde storniert.',
      );
      expect(
        screen.queryByRole('button', { name: 'Urlaub stornieren' }),
      ).toBeNull();
      expect(
        screen.getByRole('progressbar').getAttribute('aria-valuenow'),
      ).toBe('0');
      expect(screen.queryAllByTitle(/^Urlaub \(/)).toHaveLength(0);
      for (const key of [
        'requests',
        'vacation-balance',
        'request-events',
        'team-cockpit',
      ]) {
        expect(invalidate).toHaveBeenCalledWith({ queryKey: [key] });
      }
    },
  );

  it('hides cancellation once approved vacation begins in the installation zone, including a half day', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-05-03T22:30:00Z'));
    listRequestsMock.mockResolvedValue([
      { ...draft, workflowState: 'Approved', status: 'Approved' },
      {
        ...draft,
        id: 'foreign-request',
        employeeId: 'other',
        workflowState: 'PendingHr',
      },
      {
        ...draft,
        id: 'correct-time',
        type: 'TimeAdjustment',
        workflowState: 'PendingHr',
      },
    ]);
    renderWithProviders(<RequestsPage />);
    expect(await screen.findByText('Genehmigt')).toBeDefined();
    expect(
      screen.queryByRole('button', { name: 'Urlaub stornieren' }),
    ).toBeNull();
  });

  it('loads the changed vacation after a conflict and asks for a fresh confirmation', async () => {
    const request = { ...draft, workflowState: 'PendingHr' };
    const revised = {
      ...request,
      to: '2026-05-07T00:00:00.000Z',
      updatedAt: '2026-05-01T12:00:01.000Z',
    };
    listRequestsMock.mockResolvedValue([request]);
    cancelRequestMock.mockImplementationOnce(async () => {
      listRequestsMock.mockResolvedValue([revised]);
      throw new ApiError(409, 'Request changed');
    });
    renderWithProviders(<RequestsPage />);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Urlaub stornieren' }),
    );
    let dialog = screen.getByRole('dialog', { name: 'Urlaub stornieren?' });
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Urlaub stornieren' }),
    );
    await within(dialog).findByText(/prüfe den aktuellen Antrag/);
    expect(
      (
        within(dialog).getByRole('button', {
          name: 'Urlaub stornieren',
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    expect(cancelRequestMock).toHaveBeenCalledTimes(1);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Schließen' }));
    fireEvent.click(
      await screen.findByRole('button', { name: 'Urlaub stornieren' }),
    );
    dialog = screen.getByRole('dialog', { name: 'Urlaub stornieren?' });
    expect(within(dialog).getByText(/4\.5\.2026 bis 7\.5\.2026/)).toBeDefined();
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Urlaub stornieren' }),
    );
    await waitFor(() =>
      expect(cancelRequestMock).toHaveBeenLastCalledWith(
        request.id,
        'requester',
        undefined,
        revised.updatedAt,
      ),
    );
  });

  it('opens a draft by keyboard-accessible action with current values/name/reason and resubmits the same ID', async () => {
    listRequestsMock.mockResolvedValue([draft]);
    getRequestMock.mockResolvedValue(draft);
    renderWithProviders(<RequestsPage />);
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Entwurf · Antrag bearbeiten',
      }),
    );
    expect(
      await screen.findByText('Rückgabegrund: Bitte kürzen'),
    ).toBeDefined();
    expect(screen.getByText('Mitarbeiter/in: Anna Example')).toBeDefined();
    expect((screen.getByLabelText('Von') as HTMLInputElement).value).toBe(
      '2026-05-04',
    );
    expect((screen.getByLabelText('Bis') as HTMLInputElement).value).toBe(
      '2026-05-08',
    );
    expect(
      (
        (await screen.findByLabelText(
          'Vertretung (optional)',
        )) as HTMLSelectElement
      ).value,
    ).toBe('substitute');
    expect(
      (screen.getByLabelText('Erster Tag halb') as HTMLInputElement).checked,
    ).toBe(true);
    fireEvent.change(screen.getByLabelText('Bis'), {
      target: { value: '2026-05-07' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Erneut einreichen' }));
    await waitFor(() =>
      expect(resubmitRequestMock).toHaveBeenCalledWith(
        'same-request',
        expect.objectContaining({
          expectedUpdatedAt: draft.updatedAt,
          reason: 'Original reason',
          to: '2026-05-07T00:00:00.000Z',
          substituteId: 'substitute',
          halfDayStart: true,
        }),
      ),
    );
    expect(createVacationRequestMock).not.toHaveBeenCalled();
  });

  it('keeps stale/failed edits visible and never creates a replacement request', async () => {
    listRequestsMock.mockResolvedValue([draft]);
    getRequestMock.mockResolvedValue(draft);
    resubmitRequestMock.mockRejectedValue(
      new Error('Request changed; reload before continuing'),
    );
    renderWithProviders(<RequestsPage />);
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Entwurf · Antrag bearbeiten',
      }),
    );
    await screen.findByText('Rückgabegrund: Bitte kürzen');
    fireEvent.click(screen.getByRole('button', { name: 'Erneut einreichen' }));
    expect(
      await screen.findByText('Request changed; reload before continuing'),
    ).toBeDefined();
    expect(screen.getByRole('dialog')).toBeDefined();
    expect(createVacationRequestMock).not.toHaveBeenCalled();
  });

  it.each([
    ['unchanged revision', draft.updatedAt],
    ['newer revision', '2026-05-01T12:00:00.002Z'],
  ])(
    'preserves unsaved edits after reconnect: %s',
    async (_name, updatedAt) => {
      let finishRefetch!: (value: typeof draft) => void;
      const reconnectResponse = new Promise<typeof draft>((resolve) => {
        finishRefetch = resolve;
      });
      listRequestsMock.mockResolvedValue([draft]);
      getRequestMock
        .mockResolvedValue(draft)
        .mockResolvedValueOnce(draft)
        .mockReturnValueOnce(reconnectResponse);
      const { queryClient } = renderWithProviders(<RequestsPage />);
      const requestKey = ['request', draft.id];

      fireEvent.click(
        await screen.findByRole('button', {
          name: 'Entwurf · Antrag bearbeiten',
        }),
      );
      const reason = await screen.findByLabelText<HTMLInputElement>(
        'Begründung (optional)',
      );
      const to = screen.getByLabelText<HTMLInputElement>('Bis');
      const halfDayStart =
        screen.getByLabelText<HTMLInputElement>('Erster Tag halb');
      const substitute = await screen.findByLabelText<HTMLSelectElement>(
        'Vertretung (optional)',
      );
      fireEvent.change(reason, { target: { value: 'Unsaved reason' } });
      fireEvent.change(to, { target: { value: '2026-05-07' } });
      fireEvent.click(halfDayStart);
      fireEvent.change(substitute, { target: { value: '' } });

      await act(async () => {
        onlineManager.setOnline(false);
        onlineManager.setOnline(true);
      });
      await waitFor(() => expect(getRequestMock).toHaveBeenCalledTimes(2));
      expect(queryClient.getQueryState(requestKey)?.fetchStatus).toBe(
        'fetching',
      );
      expect(screen.getByLabelText('Begründung (optional)')).toBe(reason);

      await act(async () => {
        finishRefetch(
          updatedAt === draft.updatedAt
            ? draft
            : { ...draft, updatedAt, reason: 'Changed in another tab' },
        );
      });
      await waitFor(() =>
        expect(queryClient.getQueryState(requestKey)?.fetchStatus).toBe('idle'),
      );

      expect(screen.getByLabelText('Begründung (optional)')).toBe(reason);
      expect(reason.value).toBe('Unsaved reason');
      expect(to.value).toBe('2026-05-07');
      expect(halfDayStart.checked).toBe(false);
      expect(substitute.value).toBe('');

      const save = screen.getByRole<HTMLButtonElement>('button', {
        name: 'Entwurf speichern',
      });
      if (updatedAt === draft.updatedAt) {
        fireEvent.click(save);
        await waitFor(() =>
          expect(updateDraftRequestMock).toHaveBeenCalledWith(
            draft.id,
            expect.objectContaining({
              expectedUpdatedAt: draft.updatedAt,
              reason: 'Unsaved reason',
              to: '2026-05-07T00:00:00.000Z',
              halfDayStart: false,
              substituteId: null,
            }),
          ),
        );
      } else {
        await screen.findByText(/Der Entwurf wurde inzwischen geändert/);
        expect(save.disabled).toBe(true);
        expect(
          screen.getByRole<HTMLButtonElement>('button', {
            name: 'Erneut einreichen',
          }).disabled,
        ).toBe(true);
        expect(updateDraftRequestMock).not.toHaveBeenCalled();
        expect(resubmitRequestMock).not.toHaveBeenCalled();
      }
    },
  );

  it('can save a draft without submission and reads legacy decline reasons from the retained history', async () => {
    listRequestsMock.mockResolvedValue([draft]);
    getRequestMock.mockResolvedValue({ ...draft, decisionNote: null });
    getRequestEventsMock.mockResolvedValue([
      { kind: 'SubstituteDeclined', note: 'Bin selbst weg' },
    ]);
    renderWithProviders(<RequestsPage />);
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Entwurf · Antrag bearbeiten',
      }),
    );
    expect(
      await screen.findByText('Rückgabegrund: Bin selbst weg'),
    ).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Entwurf speichern' }));
    await waitFor(() =>
      expect(updateDraftRequestMock).toHaveBeenCalledWith(
        'same-request',
        expect.objectContaining({ expectedUpdatedAt: draft.updatedAt }),
      ),
    );
    expect(resubmitRequestMock).not.toHaveBeenCalled();
  });

  it('does not offer editing for pending requests', async () => {
    listRequestsMock.mockResolvedValue([
      { ...draft, workflowState: 'PendingManager' },
    ]);
    renderWithProviders(<RequestsPage />);
    await screen.findByText(/Anna Example · Urlaub/);
    expect(
      screen.queryByRole('button', { name: /Antrag bearbeiten/ }),
    ).toBeNull();
  });
  async function openTimeDraft(from: string, to: string) {
    const correction = { ...draft, type: 'TimeAdjustment', from, to };
    listRequestsMock.mockResolvedValue([correction]);
    getRequestMock.mockResolvedValue(correction);
    renderWithProviders(<RequestsPage />);
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Entwurf · Antrag bearbeiten',
      }),
    );
    await screen.findByLabelText('Von');
    return correction;
  }

  it.each([
    ['summer seconds', '2026-06-15T06:10:23.456Z', '2026-06-15T07:20:45.789Z'],
    [
      'first autumn occurrence',
      '2026-10-25T00:10:23.456Z',
      '2026-10-25T00:30:45.789Z',
    ],
    [
      'second autumn occurrence',
      '2026-10-25T01:10:23.456Z',
      '2026-10-25T01:30:45.789Z',
    ],
    [
      'fold crossing with locally earlier end',
      '2026-10-25T00:50:23.456Z',
      '2026-10-25T01:10:45.789Z',
    ],
  ])(
    'preserves exact instants on reason-only save and resubmit: %s',
    async (_name, from, to) => {
      const correction = await openTimeDraft(from, to);
      fireEvent.change(screen.getByLabelText('Begründung (optional)'), {
        target: { value: 'Reason only' },
      });
      const saved = {
        ...correction,
        reason: 'Reason only',
        updatedAt: '2026-05-01T12:00:00.002Z',
      };
      updateDraftRequestMock.mockResolvedValue(saved);
      getRequestMock.mockResolvedValue(saved);
      const save = screen.getByRole('button', { name: 'Entwurf speichern' });
      expect((save as HTMLButtonElement).disabled).toBe(false);
      fireEvent.click(save);
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(updateDraftRequestMock).toHaveBeenCalledWith(
        'same-request',
        expect.objectContaining({ from, to, reason: 'Reason only' }),
      );
      fireEvent.click(
        screen.getByRole('button', { name: 'Entwurf · Antrag bearbeiten' }),
      );
      await screen.findByLabelText('Von');
      const submit = screen.getByRole('button', { name: 'Erneut einreichen' });
      expect((submit as HTMLButtonElement).disabled).toBe(false);
      fireEvent.click(submit);
      await waitFor(() =>
        expect(resubmitRequestMock).toHaveBeenCalledWith(
          'same-request',
          expect.objectContaining({
            from,
            to,
            reason: 'Reason only',
            expectedUpdatedAt: saved.updatedAt,
          }),
        ),
      );
    },
  );

  it('shows seconds and the saved occurrence, and changing one field preserves the other', async () => {
    await openTimeDraft('2026-10-25T01:10:23.456Z', '2026-10-25T02:30:45.789Z');
    expect((screen.getByLabelText('Von') as HTMLInputElement).value).toBe(
      '2026-10-25T02:10:23.456',
    );
    expect(
      (screen.getByLabelText('Von – Vorkommen') as HTMLSelectElement).value,
    ).toBe('2026-10-25T01:10:23.456Z');
    fireEvent.change(screen.getByLabelText('Bis'), {
      target: { value: '2026-10-25T03:45' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Erneut einreichen' }));
    await waitFor(() =>
      expect(resubmitRequestMock).toHaveBeenCalledWith(
        'same-request',
        expect.objectContaining({
          from: '2026-10-25T01:10:23.456Z',
          to: '2026-10-25T02:45:00.000Z',
        }),
      ),
    );
  });

  it.each([
    ['2026-10-25T00:30:00.000Z', '1. Vorkommen (UTC+02:00)'],
    ['2026-10-25T01:30:00.000Z', '2. Vorkommen (UTC+01:00)'],
  ])(
    'requires an explicit occurrence for a changed ambiguous time: %s',
    async (from, label) => {
      await openTimeDraft(
        '2026-10-25T00:10:23.456Z',
        '2026-10-25T02:30:45.789Z',
      );
      fireEvent.change(screen.getByLabelText('Von'), {
        target: { value: '2026-10-25T02:30' },
      });
      const select = screen.getByLabelText('Von – Vorkommen');
      expect((select as HTMLSelectElement).value).toBe('');
      expect(
        screen.getByText(
          /Diese Ortszeit kommt bei der Zeitumstellung in Europe\/Berlin/,
        ),
      ).toBeDefined();
      for (const name of ['Entwurf speichern', 'Erneut einreichen']) {
        const button = screen.getByRole('button', { name });
        expect((button as HTMLButtonElement).disabled).toBe(true);
        fireEvent.click(button);
      }
      expect(updateDraftRequestMock).not.toHaveBeenCalled();
      expect(resubmitRequestMock).not.toHaveBeenCalled();
      expect(within(select).getByRole('option', { name: label })).toBeDefined();
      fireEvent.change(select, { target: { value: from } });
      fireEvent.click(
        screen.getByRole('button', { name: 'Erneut einreichen' }),
      );
      await waitFor(() =>
        expect(resubmitRequestMock).toHaveBeenCalledWith(
          'same-request',
          expect.objectContaining({ from, to: '2026-10-25T02:30:45.789Z' }),
        ),
      );
    },
  );

  it('validates the chosen instants, allows a fold crossing and resets a stale occurrence after another edit', async () => {
    await openTimeDraft('2026-10-25T00:30:00.000Z', '2026-10-25T01:40:00.000Z');
    fireEvent.change(screen.getByLabelText('Von'), {
      target: { value: '2026-10-25T02:50' },
    });
    fireEvent.change(screen.getByLabelText('Von – Vorkommen'), {
      target: { value: '2026-10-25T01:50:00.000Z' },
    });
    const submit = screen.getByRole('button', { name: 'Erneut einreichen' });
    expect((submit as HTMLButtonElement).disabled).toBe(true);
    // End 02:40 CET is after start 02:50 CEST, although the wall clock is earlier.
    fireEvent.change(screen.getByLabelText('Von – Vorkommen'), {
      target: { value: '2026-10-25T00:50:00.000Z' },
    });
    expect((submit as HTMLButtonElement).disabled).toBe(false);
    fireEvent.change(screen.getByLabelText('Von'), {
      target: { value: '2026-10-25T02:55' },
    });
    expect(
      (screen.getByLabelText('Von – Vorkommen') as HTMLSelectElement).value,
    ).toBe('');
    expect((submit as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Von – Vorkommen'), {
      target: { value: '2026-10-25T00:55:00.000Z' },
    });
    fireEvent.click(submit);
    await waitFor(() =>
      expect(resubmitRequestMock).toHaveBeenCalledWith(
        'same-request',
        expect.objectContaining({
          from: '2026-10-25T00:55:00.000Z',
          to: '2026-10-25T01:40:00.000Z',
        }),
      ),
    );
  });

  it('rejects nonexistent spring-forward and empty times without a request', async () => {
    await openTimeDraft('2026-03-29T00:10:23.456Z', '2026-03-29T02:30:45.789Z');
    for (const value of ['2026-03-29T02:30', '']) {
      fireEvent.change(screen.getByLabelText('Bis'), { target: { value } });
      expect(
        screen.getByText(/Bitte eine gültige Ortszeit eingeben/),
      ).toBeDefined();
      const save = screen.getByRole('button', { name: 'Entwurf speichern' });
      const submit = screen.getByRole('button', { name: 'Erneut einreichen' });
      expect((save as HTMLButtonElement).disabled).toBe(true);
      expect((submit as HTMLButtonElement).disabled).toBe(true);
      fireEvent.click(save);
      fireEvent.click(submit);
    }
    expect(updateDraftRequestMock).not.toHaveBeenCalled();
    expect(resubmitRequestMock).not.toHaveBeenCalled();
  });
  it('offers an accessible English occurrence choice for a changed end time and saves the chosen instant', async () => {
    const languageSpy = vi
      .spyOn(navigator, 'languages', 'get')
      .mockReturnValue(['en-GB']);
    try {
      const correction = {
        ...draft,
        type: 'TimeAdjustment',
        from: '2026-10-25T00:50:23.456Z',
        to: '2026-10-25T02:30:45.789Z',
      };
      listRequestsMock.mockResolvedValue([correction]);
      getRequestMock.mockResolvedValue(correction);
      renderWithProviders(<RequestsPage />);
      fireEvent.click(
        await screen.findByRole('button', { name: 'Draft · Edit request' }),
      );
      fireEvent.change(await screen.findByLabelText('To'), {
        target: { value: '2026-10-25T02:10' },
      });
      expect(screen.getAllByText(/This local time occurs twice/)).toHaveLength(
        2,
      );
      const select = screen.getByRole('combobox', { name: 'To – occurrence' });
      expect(
        within(select).getByRole('option', { name: 'Choose occurrence' }),
      ).toBeDefined();
      expect(
        within(select).getByRole('option', {
          name: 'Occurrence 1 (UTC+02:00)',
        }),
      ).toBeDefined();
      expect(
        within(select).getByRole('option', {
          name: 'Occurrence 2 (UTC+01:00)',
        }),
      ).toBeDefined();
      const save = screen.getByRole('button', { name: 'Save draft' });
      expect((save as HTMLButtonElement).disabled).toBe(true);
      fireEvent.change(select, {
        target: { value: '2026-10-25T01:10:00.000Z' },
      });
      expect((save as HTMLButtonElement).disabled).toBe(false);
      fireEvent.click(save);
      await waitFor(() =>
        expect(updateDraftRequestMock).toHaveBeenCalledWith(
          'same-request',
          expect.objectContaining({
            from: correction.from,
            to: '2026-10-25T01:10:00.000Z',
          }),
        ),
      );
    } finally {
      languageSpy.mockRestore();
    }
  });
  const target = {
    id: 'entry-to-correct',
    employeeId: 'requester',
    revision: 7,
    clockIn: '2026-10-25T00:50:23.456Z',
    clockOut: '2026-10-25T01:10:45.789Z',
    status: 'Approved',
    approvalMode: 'Team',
  };

  describe('employee correction prompts', () => {
    const prompt = {
      id: 'manager-prompt',
      employeeId: 'requester',
      employeeName: 'Anna Example',
      type: 'CorrectionPrompt',
      status: 'Submitted',
      workflowState: 'PendingEmployee',
      reason: 'Bitte Endzeit prüfen',
      from: target.clockIn,
      to: target.clockOut,
      targetTimeEntryBefore: { ...target, revision: 0 },
      targetTimeEntryId: target.id,
      expectedTargetRevision: 0,
      updatedAt: '2026-10-25T01:40:00.001Z',
    };

    async function open(extra = {}) {
      listRequestsMock.mockResolvedValue([{ ...prompt, ...extra }]);
      renderWithProviders(<RequestsPage />);
      await screen.findByText('Wartet auf Antwort');
      expect(screen.getByText('Bitte Endzeit prüfen')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Antworten' }));
      return within(await screen.findByRole('dialog'));
    }

    it('prefills an editable suggestion and submits only the employee values through the normal targeted path', async () => {
      const dialog = await open({
        suggestedFrom: target.clockIn,
        suggestedTo: '2026-10-25T02:25:00.000Z',
      });
      expect(dialog.getByText('Unverbindlicher Vorschlag:')).toBeTruthy();
      expect(dialog.queryByLabelText('Typ')).toBeNull();
      expect(dialog.queryByLabelText('Zu korrigierende Buchung')).toBeNull();
      expect(dialog.queryByLabelText('Art der Zeitkorrektur')).toBeNull();
      expect(targetsMock).not.toHaveBeenCalled();
      expect(createRequestMock).not.toHaveBeenCalled();
      expect(
        (dialog.getByLabelText('Von – Vorkommen') as HTMLSelectElement).value,
      ).toBe(target.clockIn);
      const end = dialog.getByLabelText('Bis') as HTMLInputElement;
      expect(end.value).toMatch(/^2026-10-25T03:25/);
      fireEvent.change(end, { target: { value: '2026-10-25T03:05:07.555' } });
      const reason = dialog.getByLabelText(
        'Begründung (optional)',
      ) as HTMLInputElement;
      expect(reason.value).toBe('');
      fireEvent.change(reason, { target: { value: 'Tatsächliche Endzeit' } });
      listRequestsMock.mockResolvedValue([
        { ...prompt, status: 'Answered', workflowState: 'Answered' },
      ]);
      const submit = dialog.getByRole('button', {
        name: 'Korrektur einreichen',
      });
      fireEvent.click(submit);
      fireEvent.click(submit);
      await screen.findByText('Beantwortet');
      expect(createRequestMock).toHaveBeenCalledTimes(1);
      expect(createRequestMock).toHaveBeenCalledWith({
        type: 'TimeAdjustment',
        employeeId: prompt.employeeId,
        from: target.clockIn,
        to: '2026-10-25T02:05:07.555Z',
        reason: 'Tatsächliche Endzeit',
        targetTimeEntryId: target.id,
        expectedTargetRevision: 0,
        correctionPromptId: prompt.id,
      });
      expect(updateDraftRequestMock).not.toHaveBeenCalled();
      expect(resubmitRequestMock).not.toHaveBeenCalled();
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(screen.queryByRole('button', { name: 'Antworten' })).toBeNull();
    });

    it('uses the exact original without a proposal and never refreshes a stale reply onto a different revision', async () => {
      const dialog = await open();
      expect(
        (dialog.getByLabelText('Bis – Vorkommen') as HTMLSelectElement).value,
      ).toBe(target.clockOut);
      createRequestMock.mockRejectedValue(
        new ApiError(409, 'private server message'),
      );
      listRequestsMock.mockResolvedValue([
        { ...prompt, expectedTargetRevision: 1 },
      ]);
      fireEvent.click(
        dialog.getByRole('button', { name: 'Korrektur einreichen' }),
      );
      expect(
        await dialog.findByText(/Die Buchung blieb unverändert/),
      ).toBeTruthy();
      expect(dialog.queryByText(/private server message/)).toBeNull();
      expect(createRequestMock).toHaveBeenCalledWith(
        expect.objectContaining({
          from: target.clockIn,
          to: target.clockOut,
          targetTimeEntryId: target.id,
          expectedTargetRevision: 0,
          correctionPromptId: prompt.id,
          reason: null,
        }),
      );
      expect(listRequestsMock.mock.calls.length).toBeGreaterThan(1);
      expect(cancelRequestMock).not.toHaveBeenCalled();
    });

    it('requires explicit confirmation to close a prompt without filing a correction', async () => {
      const dialog = await open();
      const close = () =>
        fireEvent.click(
          dialog.getByRole('button', {
            name: 'Anfrage ohne Änderung schließen',
          }),
        );
      close();
      expect(dialog.getByText(/Anfrage wirklich schließen/)).toBeTruthy();
      expect(cancelRequestMock).not.toHaveBeenCalled();
      listRequestsMock.mockResolvedValue([
        { ...prompt, status: 'Cancelled', workflowState: 'Cancelled' },
      ]);
      close();
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(cancelRequestMock).toHaveBeenCalledWith(
        prompt.id,
        prompt.employeeId,
        undefined,
        prompt.updatedAt,
      );
      expect(createRequestMock).not.toHaveBeenCalled();
    });

    it('offers no response for foreign, answered or cancelled prompts or a prompt without a valid target', async () => {
      listRequestsMock.mockResolvedValue([
        { ...prompt, id: 'other', employeeId: 'different-person' },
        {
          ...prompt,
          id: 'done',
          status: 'Answered',
          workflowState: 'Answered',
        },
        {
          ...prompt,
          id: 'stopped',
          status: 'Cancelled',
          workflowState: 'Cancelled',
        },
        { ...prompt, id: 'incomplete', expectedTargetRevision: null },
      ]);
      renderWithProviders(<RequestsPage />);
      await screen.findByText('Beantwortet');
      expect(screen.queryByRole('button', { name: 'Antworten' })).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Neuer Antrag' }));
      expect(
        screen.queryByRole('option', { name: 'Korrekturanfrage' }),
      ).toBeNull();
    });

    it('links pending prompts on the dashboard but never paints an absence on the calendar', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-10-26T12:00:00Z'));
      listRequestsMock.mockResolvedValue([
        prompt,
        { ...draft, workflowState: 'PendingManager' },
      ]);
      renderWithProviders(
        <>
          <DashboardPage />
          <CalendarPage />
        </>,
      );
      expect(
        (
          await screen.findByRole('link', { name: /Korrekturanfrage/ })
        ).getAttribute('href'),
      ).toBe('/requests');
      expect(
        (await screen.findAllByTitle(/Original reason/)).length,
      ).toBeGreaterThan(0);
      expect(screen.queryByTitle(/Bitte Endzeit prüfen/)).toBeNull();
    });
  });

  async function openNewCorrection() {
    renderWithProviders(<RequestsPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Neuer Antrag' }));
    fireEvent.change(screen.getByLabelText('Typ'), {
      target: { value: 'TimeAdjustment' },
    });
    fireEvent.change(screen.getByLabelText('Art der Zeitkorrektur'), {
      target: { value: 'correction' },
    });
    return screen.findByLabelText('Zu korrigierende Buchung');
  }

  it('requires a selected target, prefills exact fold-crossing instants, shows the gross diff, and sends only target ID/revision plus proposed times', async () => {
    targetsMock.mockResolvedValue([target]);
    const select = await openNewCorrection();
    await within(select).findByRole('option', { name: /entry-to-correct/ });
    // A valid proposal alone must not allow an untargeted correction.
    fireEvent.change(screen.getByLabelText('Von'), {
      target: { value: '2026-06-15T08:00:00.000' },
    });
    fireEvent.change(screen.getByLabelText('Bis'), {
      target: { value: '2026-06-15T09:00:00.000' },
    });
    expect(
      (
        screen.getByRole('button', {
          name: 'Antrag stellen',
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    fireEvent.change(select, { target: { value: target.id } });
    expect((screen.getByLabelText('Von') as HTMLInputElement).value).toBe(
      '2026-10-25T02:50:23.456',
    );
    expect(
      (screen.getByLabelText('Von – Vorkommen') as HTMLSelectElement).value,
    ).toBe(target.clockIn);
    expect(
      (screen.getByLabelText('Bis – Vorkommen') as HTMLSelectElement).value,
    ).toBe(target.clockOut);
    fireEvent.change(screen.getByLabelText('Bis'), {
      target: { value: '2026-10-25T03:10:45.789' },
    });
    expect(
      screen.getByText('Bruttodauer: 1.222,333 s → 4.822,333 s (Δ 3.600 s)'),
    ).toBeDefined();
    expect(
      screen.getByText(/Es entsteht keine doppelte Buchung/),
    ).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Antrag stellen' }));
    await waitFor(() =>
      expect(createRequestMock).toHaveBeenCalledWith({
        employeeId: 'requester',
        type: 'TimeAdjustment',
        from: target.clockIn,
        to: '2026-10-25T02:10:45.789Z',
        reason: null,
        targetTimeEntryId: target.id,
        expectedTargetRevision: 7,
      }),
    );
    expect(targetsMock).toHaveBeenCalledWith();
  });

  it('resets both values and occurrence choices when selecting another target', async () => {
    const later = {
      ...target,
      id: 'later',
      revision: 9,
      clockIn: '2026-10-25T01:20:11.123Z',
      clockOut: '2026-10-25T02:40:55.987Z',
    };
    targetsMock.mockResolvedValue([target, later]);
    const select = await openNewCorrection();
    await within(select).findByRole('option', { name: /entry-to-correct/ });
    fireEvent.change(select, { target: { value: target.id } });
    fireEvent.change(select, { target: { value: later.id } });
    expect(
      (screen.getByLabelText('Von – Vorkommen') as HTMLSelectElement).value,
    ).toBe(later.clockIn);
    expect((screen.getByLabelText('Bis') as HTMLInputElement).value).toBe(
      '2026-10-25T03:40:55.987',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Antrag stellen' }));
    await waitFor(() =>
      expect(createRequestMock).toHaveBeenCalledWith(
        expect.objectContaining({
          from: later.clockIn,
          to: later.clockOut,
          targetTimeEntryId: later.id,
          expectedTargetRevision: 9,
        }),
      ),
    );
  });

  it('leaves missing-booking creation independent from target eligibility and omits target fields', async () => {
    renderWithProviders(<RequestsPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Neuer Antrag' }));
    fireEvent.change(screen.getByLabelText('Typ'), {
      target: { value: 'TimeAdjustment' },
    });
    expect(
      (screen.getByLabelText('Art der Zeitkorrektur') as HTMLSelectElement)
        .value,
    ).toBe('missing');
    fireEvent.change(screen.getByLabelText('Von'), {
      target: { value: '2026-06-15T08:10:23.456' },
    });
    fireEvent.change(screen.getByLabelText('Bis'), {
      target: { value: '2026-06-15T09:20:45.789' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Antrag stellen' }));
    await waitFor(() =>
      expect(createRequestMock).toHaveBeenCalledWith({
        employeeId: 'requester',
        type: 'TimeAdjustment',
        from: '2026-06-15T06:10:23.456Z',
        to: '2026-06-15T07:20:45.789Z',
        reason: null,
      }),
    );
    expect(targetsMock).not.toHaveBeenCalled();
  });

  it('shows target loading and does not permit correction submission while eligibility is unknown', async () => {
    targetsMock.mockReturnValue(new Promise(() => undefined));
    await openNewCorrection();
    expect(screen.getByRole('status').textContent).toBe('Lädt …');
    expect(
      (screen.getByLabelText('Zu korrigierende Buchung') as HTMLSelectElement)
        .disabled,
    ).toBe(true);
    expect(
      (
        screen.getByRole('button', {
          name: 'Antrag stellen',
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
  });

  it.each(['empty', 'error'] as const)(
    'shows actionable target loading outcomes and prevents untargeted correction: %s',
    async (outcome) => {
      if (outcome === 'error')
        targetsMock.mockRejectedValue(new Error('Unavailable'));
      await openNewCorrection();
      await screen.findByText(
        outcome === 'empty'
          ? 'Keine abgeschlossenen Team-Buchungen für eine Korrektur verfügbar.'
          : 'Buchungen konnten nicht geladen werden.',
      );
      if (outcome === 'error')
        expect(
          screen.getByRole('button', { name: 'Erneut laden' }),
        ).toBeDefined();
      expect(
        (
          screen.getByRole('button', {
            name: 'Antrag stellen',
          }) as HTMLButtonElement
        ).disabled,
      ).toBe(true);
      expect(createRequestMock).not.toHaveBeenCalled();
    },
  );

  it('retains immutable draft target/revision and before snapshot even with newer cached target data, and offers cancellation after a stale rejection', async () => {
    const correction = {
      ...draft,
      type: 'TimeAdjustment',
      from: target.clockIn,
      to: target.clockOut,
      targetTimeEntryId: target.id,
      expectedTargetRevision: target.revision,
      targetTimeEntryBefore: target,
    };
    listRequestsMock.mockResolvedValue([correction]);
    getRequestMock.mockResolvedValue(correction);
    resubmitRequestMock.mockRejectedValue(
      new Error('Target time entry has changed'),
    );
    const { queryClient } = renderWithProviders(<RequestsPage />);
    queryClient.setQueryData(
      ['time-adjustment-targets'],
      [{ ...target, revision: 8, clockIn: '2026-10-25T01:00:00.000Z' }],
    );
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Entwurf · Antrag bearbeiten',
      }),
    );
    await screen.findByLabelText('Art der Zeitkorrektur');
    expect(
      (screen.getByLabelText('Art der Zeitkorrektur') as HTMLSelectElement)
        .disabled,
    ).toBe(true);
    expect(
      (screen.getByLabelText('Zu korrigierende Buchung') as HTMLSelectElement)
        .disabled,
    ).toBe(true);
    fireEvent.change(screen.getByLabelText('Begründung (optional)'), {
      target: { value: 'Reason only' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Erneut einreichen' }));
    await screen.findByText('Target time entry has changed');
    expect(resubmitRequestMock).toHaveBeenCalledWith(
      draft.id,
      expect.objectContaining({
        from: target.clockIn,
        to: target.clockOut,
        reason: 'Reason only',
        targetTimeEntryId: target.id,
        expectedTargetRevision: 7,
      }),
    );
    expect(
      within(screen.getByRole('dialog')).getByText(
        /Ziel und Revision dieses Entwurfs bleiben unverändert/,
      ),
    ).toBeDefined();
    expect(targetsMock).not.toHaveBeenCalled();
    expect(createRequestMock).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole('button', { name: 'Diesen Antrag stornieren' }),
    );
    await waitFor(() =>
      expect(cancelRequestMock).toHaveBeenCalledWith(draft.id, 'requester'),
    );
  });

  it('saves the persisted targeted draft revision with the unchanged exact proposal', async () => {
    const correction = {
      ...draft,
      type: 'TimeAdjustment',
      from: target.clockIn,
      to: target.clockOut,
      targetTimeEntryId: target.id,
      expectedTargetRevision: 7,
      targetTimeEntryBefore: target,
    };
    listRequestsMock.mockResolvedValue([correction]);
    getRequestMock.mockResolvedValue(correction);
    renderWithProviders(<RequestsPage />);
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Entwurf · Antrag bearbeiten',
      }),
    );
    await screen.findByLabelText('Von');
    fireEvent.click(screen.getByRole('button', { name: 'Entwurf speichern' }));
    await waitFor(() =>
      expect(updateDraftRequestMock).toHaveBeenCalledWith(
        draft.id,
        expect.objectContaining({
          from: target.clockIn,
          to: target.clockOut,
          targetTimeEntryId: target.id,
          expectedTargetRevision: 7,
        }),
      ),
    );
  });

  it('shows employee before/proposed and request-scoped applied audit after final approval', async () => {
    listRequestsMock.mockResolvedValue([
      {
        ...draft,
        type: 'TimeAdjustment',
        workflowState: 'Approved',
        from: target.clockIn,
        to: '2026-10-25T02:10:45.789Z',
        targetTimeEntryId: target.id,
        expectedTargetRevision: 7,
        targetTimeEntryBefore: target,
      },
    ]);
    requestAuditMock.mockResolvedValue([
      {
        id: 'audit',
        requestId: draft.id,
        timeEntryId: target.id,
        action: 'FrameRequestCorrected',
        before: target,
        after: { ...target, clockOut: '2026-10-25T02:10:45.789Z' },
        occurredAt: '2026-10-26T12:00:00.000Z',
        reason: 'Corrected',
      },
    ]);
    renderWithProviders(<RequestsPage />);
    expect(
      await screen.findByText(
        'Bruttodauer: 1.222,333 s → 4.822,333 s (Δ 3.600 s)',
      ),
    ).toBeDefined();
    fireEvent.click(
      screen.getByRole('button', { name: 'Buchungsänderung im Verlauf' }),
    );
    expect(
      await screen.findByText(
        'Buchung entry-to-correct durch Antrag same-request korrigiert',
      ),
    ).toBeDefined();
    expect(requestAuditMock).toHaveBeenCalledWith(draft.id);
  });

  it('translates correction selection and exact before/proposed diff into English', async () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en-GB']);
    targetsMock.mockResolvedValue([target]);
    renderWithProviders(<RequestsPage />);
    fireEvent.click(screen.getByRole('button', { name: 'New request' }));
    fireEvent.change(screen.getByLabelText('Type'), {
      target: { value: 'TimeAdjustment' },
    });
    fireEvent.change(screen.getByLabelText('Time adjustment mode'), {
      target: { value: 'correction' },
    });
    const select = await screen.findByLabelText('Booking to correct');
    await within(select).findByRole('option', { name: /entry-to-correct/ });
    fireEvent.change(select, { target: { value: target.id } });
    expect(screen.getByText('Before:')).toBeDefined();
    expect(screen.getByText('Proposed:')).toBeDefined();
    expect(
      screen.getByText('Gross duration: 1,222.333 s → 1,222.333 s (Δ 0 s)'),
    ).toBeDefined();
  });
});
