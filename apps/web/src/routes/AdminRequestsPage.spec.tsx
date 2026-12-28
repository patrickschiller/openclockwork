import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '../test-utils';
import { AdminRequestsPage } from './AdminRequestsPage';
import { api, ApiError, type RequestDto } from '../api/client';

const actor = vi.hoisted(() => ({ role: 'Manager' }));

const request = {
  id: 'request-42',
  employeeId: 'owner',
  employeeName: 'Anna Example',
  type: 'Vacation',
  workflowState: 'PendingManager',
  status: 'Submitted',
  currentApproverId: 'manager',
  from: '2026-05-04T00:00:00.000Z',
  to: '2026-05-08T00:00:00.000Z',
  calculatedDays: 5,
  updatedAt: '2026-05-01T12:00:00.000Z',
};
vi.mock('../api/client', async (importOriginal) => ({
  ApiError: (await importOriginal<typeof import('../api/client')>()).ApiError,
  api: {
    timeEntryApprovals: vi.fn().mockResolvedValue([]),
    listRequests: vi
      .fn()
      .mockImplementation(async (filter) =>
        filter.currentApproverId ? [request] : [],
      ),
    managerApprove: vi.fn(),
    hrConfirm: vi.fn(),
    requestTimeEntryAudit: vi.fn().mockResolvedValue([]),
    employeeDirectory: vi
      .fn()
      .mockResolvedValue([
        { id: 'owner', firstName: 'Anna', lastName: 'Example' },
      ]),
    searchVacations: vi.fn(),
    cancelRequest: vi.fn(),
    getRequest: vi.fn().mockImplementation(async () => request),
    getRequestEvents: vi
      .fn()
      .mockResolvedValue([
        { id: 'event', kind: 'Resubmitted', at: '2026-05-01T12:00:00.000Z' },
      ]),
  },
}));
vi.mock('../app/auth', () => ({
  useCurrentUser: () => ({
    id: actor.role === 'HRAdmin' ? 'hr' : 'manager',
    firstName: 'Marc',
    lastName: 'Example',
    role: actor.role,
  }),
}));
vi.mock('../app/installation', () => ({
  useInstallation: () => ({ data: { timeZone: 'Europe/Berlin' } }),
}));

afterEach(() => {
  actor.role = 'Manager';
  vi.useRealTimers();
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

describe('request identity in approval context (#42)', () => {
  it('shows the employee name in the inbox and retained audit trail', async () => {
    renderWithProviders(<AdminRequestsPage />);
    expect(await screen.findByText(/Anna Example · Urlaub/)).toBeDefined();
    expect(await screen.findByText('Zeitbuchungen')).toBeDefined();
    expect(api.timeEntryApprovals).toHaveBeenCalledWith('review');
    expect(screen.queryByRole('heading', { name: 'Urlaubssuche' })).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Urlaub stornieren' }),
    ).toBeNull();
    expect(api.employeeDirectory).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Verlauf' }));
    expect(
      await screen.findByText(/Anna Example · Urlaub · 4.5.2026/),
    ).toBeDefined();
    expect(await screen.findByText('Erneut eingereicht')).toBeDefined();
  });
  it('keeps long corrections out of bulk selection and preserves mandatory frame approval', async () => {
    const long = {
      ...request,
      type: 'TimeAdjustment',
      requiresApproval: true,
      durationWarning: {
        timeZone: 'Europe/Berlin',
        elapsedMs: 345600000,
        confirmation: 'check-manager',
      },
    };
    vi.mocked(api.listRequests).mockImplementation(
      async (filter) => (filter?.currentApproverId ? [long] : []) as never,
    );
    renderWithProviders(<AdminRequestsPage />);
    const check = await screen.findByLabelText(/Ich habe beide Zeitpunkte/);
    expect(screen.queryByLabelText('Antrag auswählen')).toBeNull();
    expect(screen.getByText(/Außerhalb der Rahmenarbeitszeit/)).toBeDefined();
    const approve = screen.getByRole('button', {
      name: 'Genehmigen',
    }) as HTMLButtonElement;
    expect(approve.disabled).toBe(true);
    fireEvent.click(check);
    fireEvent.click(approve);
    await waitFor(() =>
      expect(api.managerApprove).toHaveBeenCalledWith(
        request.id,
        'manager',
        undefined,
        true,
        request.updatedAt,
        'check-manager',
      ),
    );
  });

  it('shows the immutable correction before/proposed diff in both inbox and audit trail, with request-scoped final audit', async () => {
    vi.stubEnv('TZ', 'Europe/Berlin');
    const before = {
      id: 'original-entry',
      revision: 4,
      clockIn: '2026-10-25T00:50:23.456Z',
      clockOut: '2026-10-25T01:10:45.789Z',
    };
    const correction = {
      ...request,
      type: 'TimeAdjustment',
      targetTimeEntryId: before.id,
      expectedTargetRevision: 4,
      targetTimeEntryBefore: before,
      from: before.clockIn,
      to: '2026-10-25T02:10:45.789Z',
    };
    vi.mocked(api.listRequests).mockImplementation(
      async (filter) =>
        (filter?.currentApproverId ? [correction] : []) as never,
    );
    vi.mocked(api.getRequest).mockResolvedValue(correction as never);
    vi.mocked(api.requestTimeEntryAudit).mockResolvedValue([
      {
        id: 'audit',
        timeEntryId: before.id,
        requestId: request.id,
        action: 'FrameRequestCorrected',
        before,
        after: { ...before, clockOut: correction.to },
        reason: 'Correction',
        occurredAt: '2026-10-26T12:00:00Z',
        actorId: 'hr',
        actorName: 'Hannah Reviewer',
      },
    ]);
    renderWithProviders(<AdminRequestsPage />);
    expect(
      await screen.findByText('Buchung original-entry · Revision 4'),
    ).toBeDefined();
    expect(
      screen.getByText('Bruttodauer: 1.222,333 s → 4.822,333 s (Δ 3.600 s)'),
    ).toBeDefined();
    expect(screen.getAllByTitle(before.clockIn)).toHaveLength(2);
    expect(screen.getAllByText(/02:50:23[,.]456.*UTC\+02:00/)).toHaveLength(2);
    expect(screen.getByTitle(before.clockOut)).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Verlauf' }));
    expect(
      await screen.findByText(
        'Buchung original-entry durch Antrag request-42 korrigiert',
      ),
    ).toBeDefined();
    expect(api.requestTimeEntryAudit).toHaveBeenCalledWith('request-42');
    expect(screen.getByText('Angewendet von Hannah Reviewer')).toBeDefined();
    expect(
      screen.getAllByText('Bruttodauer: 1.222,333 s → 4.822,333 s (Δ 3.600 s)'),
    ).toHaveLength(3);
  });
});

it('shows assigned supervisor work and HR confirmation in the same HR admin inbox', async () => {
  actor.role = 'HRAdmin';
  const assigned = { ...request, currentApproverId: 'hr' } as RequestDto;
  const forHr = {
    ...assigned,
    id: 'request-hr',
    employeeName: 'Ben Example',
    currentApproverId: null,
    workflowState: 'PendingHr',
  } as RequestDto;
  const owned = {
    ...forHr,
    id: 'request-own',
    employeeId: 'hr',
    employeeName: 'Own request',
  };
  vi.mocked(api.listRequests).mockImplementation(async (filter) => {
    if (filter?.workflowState === 'PendingManager') return [assigned];
    if (filter?.workflowState === 'PendingHr') return [forHr, owned];
    return [assigned, forHr, owned];
  });
  vi.mocked(api.managerApprove).mockResolvedValue(assigned);
  vi.mocked(api.hrConfirm).mockResolvedValue(forHr);

  renderWithProviders(<AdminRequestsPage />);
  expect(
    await screen.findAllByRole('checkbox', { name: 'Antrag auswählen' }),
  ).toHaveLength(2);
  fireEvent.click(await screen.findByRole('button', { name: 'Genehmigen' }));
  fireEvent.click(await screen.findByRole('button', { name: 'HR-bestätigen' }));
  await waitFor(() => {
    expect(api.managerApprove).toHaveBeenCalledWith(
      assigned.id,
      'hr',
      undefined,
      false,
      assigned.updatedAt,
    );
    expect(api.hrConfirm).toHaveBeenCalledWith(
      forHr.id,
      'hr',
      undefined,
      forHr.updatedAt,
    );
  });
});

describe('HR vacation search', () => {
  async function searchAsHr() {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-05-01T12:00:00Z'));
    actor.role = 'HRAdmin';
    vi.mocked(api.listRequests).mockResolvedValue([]);
    renderWithProviders(<AdminRequestsPage />);
    expect(
      await screen.findByRole('heading', { name: 'Urlaubssuche' }),
    ).toBeDefined();
    await screen.findByRole('option', { name: 'Anna Example' });
    fireEvent.change(screen.getByLabelText('Mitarbeiter:in'), {
      target: { value: 'owner' },
    });
    fireEvent.change(screen.getByLabelText('Von'), {
      target: { value: '2026-05-01' },
    });
    fireEvent.change(screen.getByLabelText('Bis'), {
      target: { value: '2026-06-01' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Urlaub suchen' }));
  }

  it.each(['PendingSubstitute', 'Approved'] as const)(
    'finds and cancels a %s vacation outside recent activity',
    async (workflowState) => {
      const found = {
        ...request,
        workflowState,
        status: workflowState === 'Approved' ? 'Approved' : 'Submitted',
      } as RequestDto;
      const recent = {
        ...found,
        id: 'recent-vacation',
        workflowState: 'Cancelled',
        status: 'Cancelled',
      } as RequestDto;
      let secondPage = found;
      vi.mocked(api.searchVacations).mockImplementation(async ({ cursor }) =>
        cursor
          ? { items: [secondPage], nextCursor: null }
          : { items: [recent], nextCursor: 'next-page' },
      );
      vi.mocked(api.cancelRequest).mockImplementation(async () => {
        secondPage = {
          ...found,
          workflowState: 'Cancelled',
          status: 'Cancelled',
        };
        return secondPage;
      });
      await searchAsHr();
      expect(
        screen.queryByRole('button', { name: 'Urlaub stornieren' }),
      ).toBeNull();
      fireEvent.click(
        await screen.findByRole('button', { name: 'Nächste Seite' }),
      );
      fireEvent.click(
        await screen.findByRole('button', { name: 'Urlaub stornieren' }),
      );
      expect(api.searchVacations).toHaveBeenLastCalledWith({
        employeeId: 'owner',
        from: '2026-05-01',
        to: '2026-06-01',
        cursor: 'next-page',
      });
      const dialog = screen.getByRole('dialog', { name: 'Urlaub stornieren?' });
      expect(
        within(dialog).getByText(/Anna Example · 4\.5\.2026 bis 8\.5\.2026/),
      ).toBeDefined();
      fireEvent.click(
        within(dialog).getByRole('button', { name: 'Urlaub stornieren' }),
      );
      expect(
        await screen.findByText('Der Urlaub wurde storniert.'),
      ).toBeDefined();
      expect(api.cancelRequest).toHaveBeenCalledWith(
        found.id,
        'hr',
        undefined,
        found.updatedAt,
      );
      expect(screen.getByText('Storniert')).toBeDefined();
      expect(screen.getByRole('button', { name: 'Verlauf' })).toBeDefined();
      expect(
        screen.queryByRole('button', { name: 'Urlaub stornieren' }),
      ).toBeNull();
    },
  );

  it('reports a rejected cancellation and keeps the vacation effective', async () => {
    vi.mocked(api.searchVacations).mockResolvedValue({
      items: [request as RequestDto],
      nextCursor: null,
    });
    vi.mocked(api.cancelRequest).mockRejectedValueOnce(
      new ApiError(403, 'Forbidden'),
    );
    await searchAsHr();
    fireEvent.click(
      await screen.findByRole('button', { name: 'Urlaub stornieren' }),
    );
    const dialog = screen.getByRole('dialog', { name: 'Urlaub stornieren?' });
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Urlaub stornieren' }),
    );
    expect((await within(dialog).findByRole('alert')).textContent).toBe(
      'Du kannst diesen Urlaub nicht stornieren.',
    );
    expect(screen.queryByText('Storniert')).toBeNull();
    expect(api.searchVacations).toHaveBeenCalledTimes(2);
  });
});
