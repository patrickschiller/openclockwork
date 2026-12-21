import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import {
  ApiError,
  type ContractPeriodDto,
  type EmployeeDetailDto,
  type EmployeeDto,
  type UpdateEmployeePayload,
  type WorkScheduleDto,
} from '../api/client';
import { renderWithProviders } from '../test-utils';
import {
  AdminEmployeeCreatePage,
  AdminEmployeeProfilePage,
} from './AdminEmployeeProfilePage';

const createEmployee = vi.fn();
const updateEmployee = vi.fn();
const employees = vi.fn();
const employeeDetail = vi.fn();
const contractPeriods = vi.fn();
const createContractPeriod = vi.fn();
const workSchedules = vi.fn();
const deactivateEmployee = vi.fn();
const reactivateEmployee = vi.fn();
const changeEmployeeLogin = vi.fn();
const setEmployeePassword = vi.fn();
vi.mock('../api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/client')>()),
  api: {
    employees: (...args: unknown[]) => employees(...args),
    employee: (...args: unknown[]) => employeeDetail(...args),
    workSchedules: () => workSchedules(),
    contractPeriods: (...args: unknown[]) => contractPeriods(...args),
    createContractPeriod: (...args: unknown[]) => createContractPeriod(...args),
    createEmployee: (...args: unknown[]) => createEmployee(...args),
    updateEmployee: (...args: unknown[]) => updateEmployee(...args),
    deactivateEmployee: (...args: unknown[]) => deactivateEmployee(...args),
    reactivateEmployee: (...args: unknown[]) => reactivateEmployee(...args),
    changeEmployeeLogin: (...args: unknown[]) => changeEmployeeLogin(...args),
    setEmployeePassword: (...args: unknown[]) => setEmployeePassword(...args),
  },
}));
vi.mock('../app/auth', () => ({ useCurrentUser: () => ({ role: 'HRAdmin' }) }));

const employee: EmployeeDetailDto = {
  id: 'employee-1',
  personalNo: '1001',
  firstName: 'Alex',
  lastName: 'Example',
  email: 'alex@example.test',
  role: 'Employee',
  timeModel: 'Vollzeit',
  weeklyHours: 40,
  annualLeaveDays: 20,
  startDate: '2026-01-01',
  overtimeOpeningBalanceMinutes: 0,
  holidayCalendar: 'NONE',
  holidayDates: ['2026-07-01'],
  isActive: true,
  managerId: null,
  workScheduleId: 'schedule-1',
  workScheduleName: 'Team A',
  allowWebTimeBooking: false,
  allowDailyBlockBooking: false,
  terminalScheduledStart: '07:00',
  terminalExactStart: true,
  birthDate: '1990-05-15',
};
const schedule: WorkScheduleDto = {
  id: 'schedule-1',
  name: 'Team A',
  description: null,
  frameStart: '07:00',
  frameEnd: '18:00',
  isDefault: true,
  workingDays: 31,
  breakRules: [],
  coreTimes: [],
  employeeCount: 1,
  updatedAt: '2026-01-01T00:00:00Z',
  terminalRules: {
    startTimes: ['07:00', '09:30'],
    fixedBreaks: [{ start: '13:00', end: '13:30' }],
    earlyStartMinutes: 15,
    breakStartToleranceMinutes: 3,
    breakEndToleranceMinutes: 2,
    shortBreakMinutes: 15,
  },
};
const period: ContractPeriodDto = {
  id: 'period-1',
  employeeId: employee.id,
  effectiveFrom: '2026-01-01',
  effectiveTo: null,
  employmentStart: '2026-01-01',
  employmentEnd: null,
  weeklyHours: 20,
  timeModel: 'Teilzeit',
  workingDays: 31,
  holidayCalendar: 'DE-BY',
  holidayDates: ['2026-08-08'],
  scheduleLabel: 'Historical plan',
  confirmationNote: 'Verified synthetic agreement',
  confirmedById: 'hr-1',
  revision: 3,
  createdAt: '2026-02-01T12:00:00Z',
};

let currentRecord: EmployeeDetailDto;
function employeeProjection(): EmployeeDto {
  const projection = { ...currentRecord };
  delete (projection as Partial<EmployeeDetailDto>).birthDate;
  return projection;
}

beforeEach(() => {
  currentRecord = { ...employee };
  employees
    .mockReset()
    .mockImplementation(async (includeInactive) =>
      includeInactive || currentRecord.isActive ? [employeeProjection()] : [],
    );
  employeeDetail.mockReset().mockImplementation(async (id) => {
    if (id !== employee.id) throw new ApiError(404, 'Employee missing');
    return { ...currentRecord };
  });
  workSchedules.mockReset().mockResolvedValue([schedule]);
  contractPeriods.mockReset().mockResolvedValue([]);
  createContractPeriod.mockReset();
  createEmployee.mockReset().mockResolvedValue(employee);
  updateEmployee
    .mockReset()
    .mockImplementation(async (_id, payload: UpdateEmployeePayload) => {
      currentRecord = { ...currentRecord, ...payload };
      return employeeProjection();
    });
  deactivateEmployee.mockReset().mockImplementation(async () => {
    currentRecord.isActive = false;
    return employeeProjection();
  });
  reactivateEmployee.mockReset().mockImplementation(async () => {
    currentRecord.isActive = true;
    return employeeProjection();
  });
  setEmployeePassword.mockReset().mockResolvedValue(undefined);
});

function renderProfile(initialPath = `/admin/employees/${employee.id}`) {
  return renderWithProviders(
    <Routes>
      <Route
        path="/admin/employees/new"
        element={<AdminEmployeeCreatePage />}
      />
      <Route
        path="/admin/employees/:employeeId"
        element={<AdminEmployeeProfilePage />}
      />
    </Routes>,
    { initialPath },
  );
}

function readValue(field: HTMLElement) {
  return (field as HTMLInputElement | HTMLSelectElement).value;
}

function change(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

async function saveMasterData() {
  fireEvent.click(
    await screen.findByRole('button', { name: 'Stammdaten speichern' }),
  );
  await screen.findByText('Änderungen gespeichert.');
}

function fillCreateForm() {
  for (const [label, value] of [
    ['Personal-Nr', '1001'],
    ['Vorname', 'Alex'],
    ['Nachname', 'Example'],
    ['E-Mail', 'alex@example.test'],
    ['Initial-Passwort (≥ 8 Zeichen)', 'synthetic-password'],
  ])
    change(label, value);
}

it.each(['', '1990-05-15'])(
  'creates an employee with optional birth date %s and opens the new profile',
  async (date) => {
    renderProfile('/admin/employees/new');
    expect(
      screen.queryByRole('region', { name: 'Vertragsverlauf' }),
    ).toBeNull();
    const work = within(screen.getByRole('region', { name: 'Arbeitszeit' }));
    expect(readValue(work.getByLabelText('Feiertagskalender'))).toBe('NONE');
    expect(readValue(work.getByLabelText('Jahresurlaub (Tage)'))).toBe('0');
    expect(
      (
        work.getByRole('checkbox', {
          name: /Direkte Web-Zeitbuchung erlauben/,
        }) as HTMLInputElement
      ).checked,
    ).toBe(true);
    fillCreateForm();
    if (date) change('Geburtsdatum', date);
    change('Zusätzliche Feiertage', '2026-07-01, 2026-12-25\n2026-07-01');
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));

    await screen.findByRole('heading', { name: 'Alex Example' });
    expect(createEmployee).toHaveBeenCalledWith(
      expect.objectContaining({
        holidayCalendar: 'NONE',
        holidayDates: ['2026-07-01', '2026-12-25'],
        annualLeaveDays: 0,
        allowWebTimeBooking: true,
      }),
    );
    const [payload] = createEmployee.mock.calls[0];
    if (date) expect(payload).toHaveProperty('birthDate', date);
    else expect(payload).not.toHaveProperty('birthDate');
    expect(createContractPeriod).not.toHaveBeenCalled();
  },
);

it('opens an active profile directly and offers active managers from the unfiltered team list', async () => {
  employees.mockResolvedValue([
    { ...employee, role: 'HRAdmin' },
    {
      ...employee,
      id: 'manager-1',
      firstName: 'Avery',
      lastName: 'Lead',
      role: 'Manager',
    },
    {
      ...employee,
      id: 'manager-2',
      firstName: 'Inactive',
      lastName: 'Lead',
      role: 'Manager',
      isActive: false,
    },
    { ...employee, id: 'employee-2', firstName: 'Casey', lastName: 'Worker' },
  ]);
  renderProfile();
  await screen.findByRole('heading', { name: 'Alex Example' });
  expect(screen.getByText('Aktiv', { exact: true })).toBeTruthy();
  const master = within(screen.getByRole('region', { name: 'Stammdaten' }));
  expect(readValue(master.getByLabelText('E-Mail'))).toBe(employee.email);
  const manager = master.getByLabelText('Manager');
  expect(within(manager).getAllByRole('option')).toHaveLength(2);
  expect(
    within(manager).getByRole('option', { name: /Avery Lead/ }),
  ).toBeTruthy();
  expect(employees).toHaveBeenCalledWith(false);
});

it('opens an inactive account directly and allows reactivation', async () => {
  currentRecord.isActive = false;
  renderProfile();
  expect(await screen.findByText('Inaktiv', { exact: true })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Reaktivieren' }));
  expect(await screen.findByText('Aktiv', { exact: true })).toBeTruthy();
  expect(reactivateEmployee).toHaveBeenCalledWith(employee.id);
  await waitFor(() =>
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Deaktivieren' }),
    ),
  );
});

it('gives a missing profile a return link without displaying any editing actions', async () => {
  renderProfile('/admin/employees/missing');
  expect((await screen.findByRole('alert')).textContent).toContain(
    'Dieses Mitarbeiterkonto wurde nicht gefunden.',
  );
  expect(screen.getByRole('link').getAttribute('href')).toBe(
    '/admin/employees',
  );
  expect(screen.queryByRole('region', { name: 'Stammdaten' })).toBeNull();
  expect(updateEmployee).not.toHaveBeenCalled();
});

it('shows terminal break configuration from the default schedule when none is assigned', async () => {
  currentRecord.workScheduleId = null;
  currentRecord.workScheduleName = null;
  renderProfile();

  const work = within(
    await screen.findByRole('region', { name: 'Arbeitszeit' }),
  );
  expect(await work.findByText('Im Arbeitszeitplan konfiguriert')).toBeTruthy();
  expect(work.getByLabelText('Sollstart am Terminal')).toBeTruthy();
  expect(updateEmployee).not.toHaveBeenCalled();
});

it('requires an explicit save for plan, terminal and holiday changes and preserves existing contract facts', async () => {
  workSchedules.mockResolvedValue([
    schedule,
    { ...schedule, id: 'schedule-2', name: 'Team B', isDefault: false },
    {
      ...schedule,
      id: 'schedule-3',
      name: 'Without terminal rules',
      isDefault: false,
      terminalRules: null,
    },
  ]);
  contractPeriods.mockResolvedValue([period]);
  renderProfile();
  const summary = await screen.findByText(
    /1\.1\.2026 – unbefristet · Revision 3/,
    { selector: 'summary' },
  );
  fireEvent.click(summary);
  const history = within(
    screen.getByRole('region', { name: 'Vertragsverlauf' }),
  );
  expect(history.getByText('Historical plan')).toBeTruthy();
  const work = within(screen.getByRole('region', { name: 'Arbeitszeit' }));
  expect(work.getByText('Im Arbeitszeitplan konfiguriert')).toBeTruthy();
  const scheduleInput = work.getByLabelText('Arbeitszeitplan');
  const terminalStart = work.getByLabelText('Sollstart am Terminal');
  expect(readValue(terminalStart)).toBe('07:00');
  fireEvent.change(scheduleInput, { target: { value: 'schedule-2' } });
  expect(readValue(terminalStart)).toBe('');
  fireEvent.change(terminalStart, { target: { value: '09:30' } });
  fireEvent.click(
    work.getByRole('checkbox', {
      name: 'Arbeitsbeginn minutengenau übernehmen',
    }),
  );
  fireEvent.change(work.getByLabelText('Feiertagskalender'), {
    target: { value: 'DE-BY' },
  });
  fireEvent.change(work.getByLabelText('Zusätzliche Feiertage'), {
    target: { value: '2026-02-30' },
  });
  const save = work.getByRole('button', { name: 'Arbeitszeit speichern' });
  expect((save as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(work.getByLabelText('Zusätzliche Feiertage'), {
    target: { value: '2026-08-08' },
  });
  fireEvent.click(
    work.getByRole('checkbox', { name: /Direkte Web-Zeitbuchung erlauben/ }),
  );
  expect(updateEmployee).not.toHaveBeenCalled();

  fireEvent.click(save);
  await work.findByText('Änderungen gespeichert.');
  expect(updateEmployee).toHaveBeenNthCalledWith(
    1,
    employee.id,
    expect.objectContaining({
      workScheduleId: 'schedule-2',
      terminalScheduledStart: '09:30',
      terminalExactStart: false,
      holidayCalendar: 'DE-BY',
      holidayDates: ['2026-08-08'],
      allowWebTimeBooking: true,
    }),
  );

  fireEvent.change(scheduleInput, { target: { value: 'schedule-3' } });
  expect(work.getByText('Im Arbeitszeitplan nicht konfiguriert')).toBeTruthy();
  expect(work.queryByLabelText('Sollstart am Terminal')).toBeNull();
  expect(work.queryByText('Änderungen gespeichert.')).toBeNull();
  expect(updateEmployee).toHaveBeenCalledTimes(1);
  fireEvent.click(work.getByRole('button', { name: 'Arbeitszeit speichern' }));
  await work.findByText('Änderungen gespeichert.');
  expect(updateEmployee).toHaveBeenNthCalledWith(
    2,
    employee.id,
    expect.objectContaining({
      workScheduleId: 'schedule-3',
      terminalScheduledStart: null,
    }),
  );
  expect(history.getByText('20')).toBeTruthy();
  expect(history.getByText('Historical plan')).toBeTruthy();
  expect(createContractPeriod).not.toHaveBeenCalled();
});

it.each([
  ['1990-05-16', '1990-05-16'],
  ['', null],
])(
  'saves an explicit birthday edit %s and shows it after reloading the profile',
  async (input, value) => {
    const { unmount } = renderProfile();
    const field = await screen.findByLabelText('Geburtsdatum');
    expect(readValue(field)).toBe('1990-05-15');
    fireEvent.change(field, { target: { value: input } });
    await saveMasterData();
    expect(updateEmployee).toHaveBeenCalledWith(
      employee.id,
      expect.objectContaining({ birthDate: value }),
    );
    unmount();
    renderProfile();
    expect(readValue(await screen.findByLabelText('Geburtsdatum'))).toBe(input);
  },
);

it('omits the untouched birth date even if a refetch has updated it during another edit', async () => {
  currentRecord.birthDate = null;
  const { queryClient } = renderProfile();
  const field = await screen.findByLabelText('Geburtsdatum');
  expect(readValue(field)).toBe('');
  change('Vorname', 'Avery');
  currentRecord.birthDate = '1990-05-17';
  await act(() => queryClient.invalidateQueries({ queryKey: ['employee'] }));
  expect(readValue(field)).toBe('1990-05-17');

  await saveMasterData();
  const [, payload] = updateEmployee.mock.calls[0];
  expect(payload).toHaveProperty('firstName', 'Avery');
  expect(payload).not.toHaveProperty('birthDate');
  expect(readValue(field)).toBe('1990-05-17');
});

it('does not expose a birth date or profile save action if detail is still loading', async () => {
  employeeDetail.mockReturnValue(new Promise(() => undefined));
  renderProfile();
  expect(await screen.findByRole('status')).toBeTruthy();
  expect(screen.queryByLabelText('Geburtsdatum')).toBeNull();
  expect(
    screen.queryByRole('button', { name: 'Stammdaten speichern' }),
  ).toBeNull();
  expect(updateEmployee).not.toHaveBeenCalled();
});

it('saves role changes explicitly and sets the password from Account & access', async () => {
  renderProfile();
  const account = within(
    await screen.findByRole('region', { name: 'Konto & Zugang' }),
  );
  fireEvent.change(account.getByLabelText('Rolle'), {
    target: { value: 'Manager' },
  });
  expect(updateEmployee).not.toHaveBeenCalled();
  fireEvent.click(account.getByRole('button', { name: 'Rolle speichern' }));
  await account.findByText('Änderungen gespeichert.');
  expect(updateEmployee).toHaveBeenCalledWith(employee.id, { role: 'Manager' });
  fireEvent.click(account.getByRole('button', { name: 'Passwort setzen' }));
  const passwordDialog = within(
    screen.getByRole('dialog', { name: 'Passwort setzen' }),
  );
  fireEvent.change(
    passwordDialog.getByLabelText('Neues Passwort (≥ 8 Zeichen)'),
    { target: { value: 'synthetic-password' } },
  );
  fireEvent.click(passwordDialog.getByRole('button', { name: 'Setzen' }));
  await passwordDialog.findByText('Passwort wurde aktualisiert.');
  expect(setEmployeePassword).toHaveBeenCalledWith(
    employee.id,
    'synthetic-password',
  );
});

it('lets HR cancel deactivation, reports rejection, and updates status on a successful retry', async () => {
  deactivateEmployee.mockRejectedValueOnce(
    new ApiError(403, 'Cannot remove the last active administrator'),
  );
  renderProfile();
  const account = within(
    await screen.findByRole('region', { name: 'Konto & Zugang' }),
  );
  const open = account.getByRole('button', { name: 'Deaktivieren' });
  fireEvent.click(open);
  const dialog = within(screen.getByRole('dialog', { name: /Alex Example/ }));
  expect(dialog.getByText(/kann sich danach nicht mehr anmelden/)).toBeTruthy();
  fireEvent.click(dialog.getByRole('button', { name: 'Abbrechen' }));
  expect(deactivateEmployee).not.toHaveBeenCalled();

  fireEvent.click(open);
  const reopened = within(screen.getByRole('dialog', { name: /Alex Example/ }));
  fireEvent.click(reopened.getByRole('button', { name: 'Deaktivieren' }));
  expect((await reopened.findByRole('alert')).textContent).toContain(
    'Cannot remove the last active administrator',
  );
  expect(screen.getByText('Aktiv', { exact: true })).toBeTruthy();

  fireEvent.click(reopened.getByRole('button', { name: 'Deaktivieren' }));
  expect(await screen.findByText('Inaktiv', { exact: true })).toBeTruthy();
  expect(deactivateEmployee).toHaveBeenLastCalledWith(employee.id);
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await waitFor(() =>
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Reaktivieren' }),
    ),
  );
});

it('creates a PIN-only employee without sending hidden login fields', async () => {
  renderProfile('/admin/employees/new');
  fillCreateForm();
  fireEvent.click(
    screen.getByRole('checkbox', { name: /Ohne persönlichen Login/ }),
  );
  expect(screen.queryByLabelText('E-Mail')).toBeNull();
  expect(screen.queryByLabelText(/Initial-Passwort/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
  await waitFor(() => expect(createEmployee).toHaveBeenCalledTimes(1));
  const [record] = createEmployee.mock.calls[0];
  expect(record).not.toHaveProperty('email');
  expect(record).not.toHaveProperty('password');
  expect(record.role).toBe('Employee');
});

it('keeps PIN management and profile edits available and explicitly grants and revokes login', async () => {
  currentRecord.email = null;
  changeEmployeeLogin
    .mockReset()
    .mockImplementation(async (_id, credentials) => {
      currentRecord.email = credentials?.email ?? null;
      return employeeProjection();
    });
  renderProfile();
  const enable = await screen.findByRole('button', {
    name: 'Login freischalten',
  });
  expect(screen.queryByLabelText('E-Mail')).toBeNull();
  change('Vorname', 'Alice');
  await saveMasterData();
  expect(updateEmployee.mock.calls[0][1]).not.toHaveProperty('email');
  fireEvent.click(enable);
  const grant = within(screen.getByRole('dialog'));
  change('E-Mail', 'new@example.test');
  change('Initial-Passwort (≥ 8 Zeichen)', 'synthetic-login');
  fireEvent.click(grant.getByRole('button', { name: 'Login freischalten' }));
  const revoke = await screen.findByRole('button', { name: 'Login entziehen' });
  expect(readValue(screen.getByLabelText('E-Mail'))).toBe('new@example.test');
  fireEvent.click(revoke);
  expect(changeEmployeeLogin).toHaveBeenCalledTimes(1);
  fireEvent.click(
    within(screen.getByRole('dialog')).getByRole('button', {
      name: 'Login entziehen',
    }),
  );
  await screen.findByRole('button', { name: 'Login freischalten' });
  expect(changeEmployeeLogin).toHaveBeenLastCalledWith(employee.id, null);
  expect(screen.queryByLabelText('E-Mail')).toBeNull();
});
