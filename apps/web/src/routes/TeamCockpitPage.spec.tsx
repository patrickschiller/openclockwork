import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../test-utils';
import { TeamCockpitPage, cockpitRefreshDelay } from './TeamCockpitPage';
import { ApiError, type TeamCockpitDto } from '../api/client';
const mocks = vi.hoisted(() => ({
  user: { id: 'manager', role: 'Manager' },
  overview: vi.fn(),
  setTimeApproval: vi.fn(),
  requests: vi.fn(),
  absenceRequests: vi.fn(),
  entries: vi.fn(),
  account: vi.fn(),
  vacation: vi.fn(),
  employee: vi.fn(),
  allowances: vi.fn(),
  updateEmployee: vi.fn(),
  upsertLeaveAllowance: vi.fn(),
  liveBooking: vi.fn(),
  bookingTargets: vi.fn(),
  activityOptions: vi.fn(),
  updateBooking: vi.fn(),
}));
vi.mock('../api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/client')>()),
  api: {
    teamCockpit: mocks.overview,
    setTimeApproval: mocks.setTimeApproval,
    teamCockpitApprovalRequests: mocks.requests,
    listRequests: mocks.absenceRequests,
    timeEntryApprovals: mocks.entries,
    account: mocks.account,
    vacationBalance: mocks.vacation,
    employee: mocks.employee,
    leaveAllowances: mocks.allowances,
    updateEmployee: mocks.updateEmployee,
    upsertLeaveAllowance: mocks.upsertLeaveAllowance,
    timeEntries: mocks.liveBooking,
    teamCockpitBookingTargets: mocks.bookingTargets,
    timeEntryActivityOptions: mocks.activityOptions,
    updateTimeEntry: mocks.updateBooking,
  },
}));
vi.mock('../app/auth', () => ({ useCurrentUser: () => mocks.user }));
vi.mock('../components/team-cockpit/CockpitHistory', () => ({
  CockpitHistory: ({ employeeId }: { employeeId: string }) => (
    <p>History {employeeId}</p>
  ),
}));
vi.mock('../components/team-cockpit/CockpitProxyForms', () => ({
  CockpitProxyForms: ({
    employee,
    timeZone,
  }: {
    employee: { id: string };
    timeZone: string;
  }) => (
    <p>
      Proxy {employee.id} {timeZone}
    </p>
  ),
}));
function fixture(overrides: Partial<TeamCockpitDto> = {}): TeamCockpitDto {
  return {
    generatedAt: '2026-11-07T08:00:00Z',
    nextRefreshAt: '2026-11-07T09:00:00Z',
    today: '2026-11-07',
    timeZone: 'Europe/Berlin',
    scope: 'Team',
    employees: [
      {
        id: 'employee',
        firstName: 'Anna',
        lastName: 'Example',
        isActive: true,
        status: 'Missing',
        obligation: 'RequiredNow',
        contractKnown: true,
        scheduleName: null,
        openEntry: null,
        coreWindows: [],
        absences: [],
      },
    ],
    ...overrides,
  };
}
beforeEach(() => {
  mocks.user.id = 'manager';
  mocks.user.role = 'Manager';
  mocks.overview.mockReset().mockResolvedValue(fixture());
  mocks.requests.mockReset().mockResolvedValue([]);
  mocks.absenceRequests.mockReset().mockResolvedValue([]);
  mocks.entries.mockReset().mockResolvedValue([]);
  mocks.account.mockReset().mockImplementation(async (id) => ({
    employeeId: id,
    overtimeMinutes: id === 'employee' ? 125 : -60,
    asOf: '2026-11-07T08:00:00Z',
  }));
  mocks.vacation.mockReset().mockImplementation(async (id, year) => ({
    employeeId: id,
    year,
    remainingDays: id === 'employee' ? 19.5 : 22,
    approvedDays: 4,
    pendingDays: 1,
  }));
  mocks.employee.mockReset().mockResolvedValue({
    annualLeaveDays: 25,
    overtimeOpeningBalanceMinutes: -20,
  });
  mocks.allowances.mockReset().mockResolvedValue([]);
  mocks.updateEmployee.mockReset().mockResolvedValue({});
  mocks.upsertLeaveAllowance.mockReset().mockResolvedValue({});
  mocks.liveBooking.mockReset().mockResolvedValue([]);
  mocks.bookingTargets.mockReset().mockResolvedValue([]);
  mocks.activityOptions.mockReset().mockResolvedValue([]);
  mocks.updateBooking.mockReset().mockResolvedValue({});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
describe('Team cockpit overview', () => {
  it('uses only authoritative current status and selects the scoped employee for both full workflows', async () => {
    renderWithProviders(<TeamCockpitPage />);
    expect(
      await screen.findByText('Keine Buchung während erforderlicher Kernzeit'),
    ).toBeTruthy();
    expect(
      screen.getByText(/kein Nachweis physischer Anwesenheit/),
    ).toBeTruthy();
    fireEvent.change(
      screen.getByLabelText('Person für Details und Vertretungsaktionen'),
      { target: { value: 'employee' } },
    );
    expect(await screen.findByText('19,5 Tage')).toBeTruthy();
    fireEvent.click(
      screen.getByRole('button', { name: 'Verlauf und Vertretungsaktionen' }),
    );
    expect(screen.getByText('Proxy employee Europe/Berlin')).toBeTruthy();
    expect(screen.getByText('History employee')).toBeTruthy();
  });
  it.each([
    'PartialAbsenceUnknown',
    'UnknownContract',
    'UnknownSchedule',
    'Flexible',
    'Booked',
  ] as const)('does not invent Missing for %s', async (status) => {
    const data = fixture();
    data.employees[0].status = status;
    mocks.overview.mockResolvedValue(data);
    renderWithProviders(<TeamCockpitPage />);
    await screen.findByRole('button', { name: 'Anna Example' });
    expect(
      screen.queryByText('Keine Buchung während erforderlicher Kernzeit'),
    ).toBeNull();
  });
  it('shows the scoped start preview instead of a missing-contract warning, without a manager setting', async () => {
    const data = fixture({
      trackingStart: {
        date: '2027-01-01',
        monthEnd: '2027-01-31',
        coverage: [
          {
            employeeId: 'employee',
            employeeName: 'Anna Example',
            unknownDates: ['2027-01-05'],
          },
        ],
      },
    });
    data.employees[0].status = 'NotStarted';
    mocks.overview.mockResolvedValue(data);
    renderWithProviders(<TeamCockpitPage />);
    expect(await screen.findByText(/Zeiterfassung beginnt am/)).toBeTruthy();
    expect(screen.getByText(/Vertragsabdeckung bis/).textContent).toContain(
      'Vertragslücke',
    );
    expect(screen.queryByLabelText('Starttag der Zeiterfassung')).toBeNull();
    expect(screen.queryByText(/Vertragsdaten fehlen/)).toBeNull();
  });
  it('requires an explicit HR save for the direct approval route', async () => {
    mocks.user.role = 'HRAdmin';
    mocks.overview.mockResolvedValue(
      fixture({ hrDirect: false, scope: 'Organisation' }),
    );
    mocks.setTimeApproval.mockResolvedValue({ hrDirect: true });
    renderWithProviders(<TeamCockpitPage />);
    fireEvent.click(await screen.findByText('Team-Einstellungen'));
    const select = screen.getByLabelText('Freigabe von Arbeitszeiten');
    fireEvent.change(select, { target: { value: 'hr' } });
    expect(mocks.setTimeApproval).not.toHaveBeenCalled();
    fireEvent.click(
      within(select.closest('form')!).getByRole('button', {
        name: 'Speichern',
      }),
    );
    await waitFor(() =>
      expect(mocks.setTimeApproval.mock.calls[0][0]).toBe(true),
    );
  });
  it('keeps an open booking fact separate from a known holiday without inventing a duty', async () => {
    const data = fixture();
    data.employees[0] = {
      ...data.employees[0],
      status: 'Booked',
      obligation: 'NotRequiredNow',
      obligationReason: 'Holiday',
      openEntry: {
        id: 'entry',
        clockIn: data.generatedAt,
        requiresApproval: false,
        projectName: null,
        serviceOrderTitle: null,
      },
    };
    mocks.overview.mockResolvedValue(data);
    renderWithProviders(<TeamCockpitPage />);
    expect(
      await screen.findByText(
        'Feiertag laut bestätigtem Vertragskalender – keine Buchungspflicht.',
      ),
    ).toBeTruthy();
    expect(
      screen.queryByText('Keine Buchung während erforderlicher Kernzeit'),
    ).toBeNull();
  });
  it('uses the selected live booking revision and blocks edits after a concurrent close', async () => {
    const data = fixture();
    const clockIn = '2026-11-07T07:00:00.123Z';
    data.employees[0].status = 'Booked';
    data.employees[0].openEntry = {
      id: 'current-booking',
      clockIn,
      requiresApproval: false,
      projectName: null,
      serviceOrderTitle: null,
    };
    mocks.overview.mockResolvedValue(data);
    mocks.liveBooking.mockResolvedValue([
      {
        id: 'current-booking',
        employeeId: 'employee',
        clockIn,
        clockOut: null,
        status: 'Open',
        revision: 5,
      },
    ]);
    mocks.bookingTargets.mockResolvedValue([
      {
        id: 'site',
        code: 'SITE',
        name: 'Baustelle',
        serviceOrders: [{ id: 'order', orderNo: '01', title: 'Montage' }],
      },
    ]);
    mocks.updateBooking.mockRejectedValueOnce(
      new ApiError(409, 'Time entry changed'),
    );
    renderWithProviders(<TeamCockpitPage />);
    const person = await screen.findByRole('button', { name: 'Anna Example' });
    expect(
      screen.queryByRole('button', { name: 'Laufende Buchung zuordnen' }),
    ).toBeNull();
    fireEvent.click(person);
    fireEvent.click(
      screen.getByRole('button', { name: 'Laufende Buchung zuordnen' }),
    );
    const dialog = within(screen.getByRole('dialog'));
    fireEvent.change(await dialog.findByLabelText('Projekt'), {
      target: { value: 'site' },
    });
    const save = dialog.getByRole('button', { name: 'Speichern' });
    expect(save).toHaveProperty('disabled', true);
    fireEvent.change(dialog.getByLabelText('Service-Auftrag'), {
      target: { value: 'order' },
    });
    fireEvent.change(
      dialog.getByLabelText(/Tätigkeit \(für die Kundenauswertung\)/),
      { target: { value: '  Testmontage  ' } },
    );
    fireEvent.click(save);

    expect(await dialog.findByRole('alert')).toHaveProperty(
      'textContent',
      expect.stringContaining('wurde geändert'),
    );
    expect(dialog.queryByRole('button', { name: 'Speichern' })).toBeNull();
    expect(mocks.liveBooking).toHaveBeenCalledWith(
      'employee',
      clockIn,
      clockIn,
    );
    expect(mocks.bookingTargets).toHaveBeenCalledWith('employee');
    expect(mocks.updateBooking).toHaveBeenCalledExactlyOnceWith(
      'current-booking',
      {
        revision: 5,
        projectId: 'site',
        serviceOrderId: 'order',
        activity: 'Testmontage',
      },
    );
  });
  it('removes a revoked selection and never offers self as a proxy beneficiary', async () => {
    const data = fixture();
    data.employees.push({
      ...data.employees[0],
      id: 'manager',
      firstName: 'Self',
    });
    mocks.overview.mockResolvedValue(data);
    const view = renderWithProviders(<TeamCockpitPage />);
    await screen.findByRole('button', { name: 'Anna Example' });
    expect(screen.queryByRole('option', { name: 'Self Example' })).toBeNull();
    fireEvent.change(
      screen.getByLabelText('Person für Details und Vertretungsaktionen'),
      { target: { value: 'employee' } },
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Verlauf und Vertretungsaktionen' }),
    );
    expect(screen.getByText('History employee')).toBeTruthy();
    mocks.overview.mockResolvedValue(fixture({ employees: [] }));
    await act(async () => {
      await view.queryClient.invalidateQueries({ queryKey: ['team-cockpit'] });
    });
    await waitFor(() =>
      expect(screen.queryByText('History employee')).toBeNull(),
    );
  });
  it('isolates overview caches across actor and role changes', async () => {
    const view = renderWithProviders(<TeamCockpitPage />);
    await screen.findByRole('button', { name: 'Anna Example' });
    expect(
      view.queryClient.getQueryData([
        'team-cockpit',
        'manager',
        'Manager',
        'overview',
      ]),
    ).toBeTruthy();
    mocks.user.id = 'hr';
    mocks.user.role = 'HRAdmin';
    mocks.overview.mockResolvedValue(
      fixture({ scope: 'Organisation', employees: [] }),
    );
    view.rerender(<TeamCockpitPage />);
    expect(
      await screen.findByText('Aktive Personen der Organisation'),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Anna Example' })).toBeNull();
    expect(
      view.queryClient.getQueryData([
        'team-cockpit',
        'hr',
        'HRAdmin',
        'overview',
      ]),
    ).toBeTruthy();
  });
  it('blocks Employee at component boundary without loading privileged data', () => {
    mocks.user.role = 'Employee';
    renderWithProviders(<TeamCockpitPage />);
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(mocks.overview).not.toHaveBeenCalled();
    expect(mocks.requests).not.toHaveBeenCalled();
  });
  it('refreshes automatically at the server boundary and marks failed cached status unconfirmed', async () => {
    vi.useFakeTimers();
    mocks.overview.mockResolvedValue(
      fixture({ nextRefreshAt: '2026-11-07T08:00:01Z' }),
    );
    renderWithProviders(<TeamCockpitPage />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(
      screen.getByText('Keine Buchung während erforderlicher Kernzeit'),
    ).toBeTruthy();
    mocks.overview.mockRejectedValue(new Error('Offline'));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1200);
    });
    expect(mocks.overview.mock.calls.length).toBeGreaterThan(1);
    expect(
      screen.queryByText('Keine Buchung während erforderlicher Kernzeit'),
    ).toBeNull();
    expect(screen.getByText('Aktueller Status nicht bestätigt')).toBeTruthy();
    expect(screen.getByText(/keine aktuelle Fehlend-Aussage/)).toBeTruthy();
  });
  it('keeps fallback polling without user interaction', async () => {
    vi.useFakeTimers();
    renderWithProviders(<TeamCockpitPage />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    mocks.overview.mockResolvedValue(fixture({ employees: [] }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_010);
    });
    expect(mocks.overview.mock.calls.length).toBeGreaterThan(1);
    expect(
      screen.getByText('Keine berechtigten Teammitglieder vorhanden.'),
    ).toBeTruthy();
  });
  it('uses relative generatedAt offset with a 30-second fallback', () => {
    expect(
      cockpitRefreshDelay(fixture({ nextRefreshAt: '2026-11-07T08:00:02Z' })),
    ).toBe(2100);
    expect(cockpitRefreshDelay(fixture())).toBe(30_000);
    expect(cockpitRefreshDelay(fixture({ nextRefreshAt: 'invalid' }))).toBe(
      30_000,
    );
    expect(
      cockpitRefreshDelay(fixture({ nextRefreshAt: '2026-11-07T07:00:00Z' })),
    ).toBe(100);
  });
});

describe('employee-focused cockpit', () => {
  it('filters attendance and correction decisions and resets the personal balances when selection changes', async () => {
    const data = fixture();
    data.employees.push({
      ...data.employees[0],
      id: 'employee2',
      firstName: 'Ben',
    });
    mocks.overview.mockResolvedValue(data);
    mocks.requests.mockResolvedValue(
      ['employee', 'employee2'].map((employeeId, index) => ({
        id: `correction-${index}`,
        employeeId,
        employeeName: index === 0 ? 'Anna Example' : 'Ben Example',
        type: 'TimeAdjustment',
        workflowState: 'PendingManager',
        currentApproverId: 'manager',
        from: data.generatedAt,
        to: data.nextRefreshAt,
      })),
    );
    renderWithProviders(<TeamCockpitPage />);
    const employee = await screen.findByLabelText(
      'Person für Details und Vertretungsaktionen',
    );
    expect(mocks.account).not.toHaveBeenCalled();
    fireEvent.change(employee, { target: { value: 'employee' } });
    const balances = screen.getByRole('region', {
      name: 'Zeit- und Urlaubskonten',
    });
    expect(await within(balances).findByText('2h 05min')).toBeTruthy();
    expect(within(balances).getByText('19,5 Tage')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Ben Example' })).toBeNull();
    expect(screen.queryByText('Kontoeinstellungen bearbeiten')).toBeNull();
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Korrekturanträge für Zeitbuchungen',
      }),
    );
    expect(
      await screen.findByText('Anna Example · Zeitkorrektur'),
    ).toBeTruthy();
    expect(screen.queryByText('Ben Example · Zeitkorrektur')).toBeNull();
    fireEvent.change(employee, { target: { value: 'employee2' } });
    expect(await screen.findByText('Ben Example · Zeitkorrektur')).toBeTruthy();
    expect(screen.queryByText('Anna Example · Zeitkorrektur')).toBeNull();
    fireEvent.click(
      screen.getByRole('button', { name: 'Heutiger Buchungsstatus' }),
    );
    expect(await screen.findByText('22 Tage')).toBeTruthy();
    expect(screen.queryByText('19,5 Tage')).toBeNull();
  });

  it('shows only the selected person’s open absence requests and the actions of the assigned reviewer', async () => {
    mocks.absenceRequests.mockResolvedValue([
      {
        id: 'mine',
        employeeId: 'employee',
        employeeName: 'Anna Example',
        type: 'Vacation',
        workflowState: 'PendingManager',
        currentApproverId: 'manager',
        from: '2026-11-08',
        to: '2026-11-08',
        calculatedDays: 1,
      },
      {
        id: 'waiting',
        employeeId: 'employee',
        employeeName: 'Anna Example',
        type: 'HomeOffice',
        workflowState: 'PendingManager',
        currentApproverId: 'another-manager',
        from: '2026-11-09',
        to: '2026-11-09',
        calculatedDays: 1,
      },
      {
        id: 'foreign',
        employeeId: 'foreign',
        employeeName: 'Foreign Example',
        type: 'Vacation',
        workflowState: 'PendingManager',
        currentApproverId: 'manager',
        from: '2026-11-08',
        to: '2026-11-08',
        calculatedDays: 1,
      },
    ]);
    renderWithProviders(<TeamCockpitPage />);
    fireEvent.change(
      await screen.findByLabelText(
        'Person für Details und Vertretungsaktionen',
      ),
      { target: { value: 'employee' } },
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Offene Abwesenheitsanträge' }),
    );
    expect(await screen.findByText(/Anna Example · Urlaub/)).toBeTruthy();
    expect(screen.getByText(/Anna Example · Home-Office/i)).toBeTruthy();
    expect(screen.queryByText(/Foreign Example/)).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Genehmigen' })).toHaveLength(
      1,
    );
    expect(mocks.absenceRequests).toHaveBeenCalledWith({
      employeeId: 'employee',
      status: 'Submitted',
    });
  });

  it('shows HR the pre-start notice alongside the selected opening balance', async () => {
    mocks.user.role = 'HRAdmin';
    mocks.account.mockImplementation(async (id) => ({
      employeeId: id,
      overtimeMinutes: -75,
      trackingNotStarted: true,
      asOf: '2026-12-31T12:00:00Z',
    }));
    renderWithProviders(<TeamCockpitPage />);
    fireEvent.change(
      await screen.findByLabelText(
        'Person für Details und Vertretungsaktionen',
      ),
      { target: { value: 'employee' } },
    );
    expect(
      await screen.findByText('Zeiterfassung noch nicht begonnen'),
    ).toBeTruthy();
    expect(screen.getByText('−1h 15min')).toBeTruthy();
  });

  it('offers HR the standard allowance and opening balance writes for the selected employee', async () => {
    mocks.user.role = 'HRAdmin';
    renderWithProviders(<TeamCockpitPage />);
    fireEvent.change(
      await screen.findByLabelText(
        'Person für Details und Vertretungsaktionen',
      ),
      { target: { value: 'employee' } },
    );
    fireEvent.click(await screen.findByText('Kontoeinstellungen bearbeiten'));
    const saveAllowance = await screen.findByRole('button', {
      name: 'Urlaubsanspruch speichern',
    });
    fireEvent.change(screen.getByLabelText('Grundanspruch'), {
      target: { value: '28.5' },
    });
    fireEvent.click(saveAllowance);
    await waitFor(() =>
      expect(mocks.upsertLeaveAllowance).toHaveBeenCalledWith(
        'employee',
        2026,
        {
          baseDays: 28.5,
          carryOverDays: 0,
          carryOverExpiresOn: null,
          adjustmentDays: 0,
          adjustmentReason: null,
        },
      ),
    );
    const balanceInput = screen.getByRole('spinbutton', {
      name: /Übertrag Überstunden/,
    });
    fireEvent.change(balanceInput, { target: { value: '-45' } });
    fireEvent.click(
      screen.getByRole('button', { name: 'Anfangssaldo speichern' }),
    );
    await waitFor(() =>
      expect(mocks.updateEmployee).toHaveBeenCalledWith('employee', {
        overtimeOpeningBalanceMinutes: -45,
      }),
    );
  });
});
