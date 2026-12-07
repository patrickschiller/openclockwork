import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { renderWithProviders } from '../test-utils';
import { AdminEmployeesPage } from './AdminEmployeesPage';

const createEmployee = vi.fn();
const updateEmployee = vi.fn();
const employees = vi.fn();
const employeeDetail = vi.fn();
const contractPeriods = vi.fn();
const createContractPeriod = vi.fn();
vi.mock('../api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/client')>()),
  api: {
    employees: (...args: unknown[]) => employees(...args),
    employee: (...args: unknown[]) => employeeDetail(...args),
    workSchedules: async () => [],
    contractPeriods: (...args: unknown[]) => contractPeriods(...args),
    createContractPeriod: (...args: unknown[]) => createContractPeriod(...args),
    createEmployee: (...args: unknown[]) => createEmployee(...args),
    updateEmployee: (...args: unknown[]) => updateEmployee(...args),
  },
}));
vi.mock('../app/auth', () => ({ useCurrentUser: () => ({ role: 'HRAdmin' }) }));

const employee = {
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
  workScheduleId: null,
  workScheduleName: null,
  allowWebTimeBooking: true,
  allowDailyBlockBooking: false,
};

beforeEach(() => {
  employees.mockReset().mockResolvedValue([]);
  employeeDetail.mockReset().mockResolvedValue({
    ...employee,
    birthDate: '1990-05-15',
    workScheduleName: null,
  });
  contractPeriods.mockReset().mockResolvedValue([]);
  createContractPeriod.mockReset();
  createEmployee.mockReset().mockResolvedValue(employee);
  updateEmployee.mockReset().mockResolvedValue(employee);
});

it('creates an employee without a Germany-specific calendar and saves custom dates', async () => {
  renderWithProviders(<AdminEmployeesPage />);
  fireEvent.click(screen.getByRole('button', { name: 'Neu anlegen' }));
  expect(
    screen.queryByRole('region', { name: 'Bestätigte Vertragszeiträume' }),
  ).toBeNull();
  expect(contractPeriods).not.toHaveBeenCalled();
  expect(
    (
      screen.getByRole('checkbox', {
        name: /Direkte Web-Zeitbuchung erlauben/,
      }) as HTMLInputElement
    ).checked,
  ).toBe(true);
  expect(
    (screen.getByLabelText('Feiertagskalender') as HTMLSelectElement).value,
  ).toBe('NONE');
  expect(
    (screen.getByLabelText('Jahresurlaub (Tage)') as HTMLInputElement).value,
  ).toBe('0');
  for (const [label, value] of [
    ['Personal-Nr', '1001'],
    ['Vorname', 'Alex'],
    ['Nachname', 'Example'],
    ['E-Mail', 'alex@example.test'],
    ['Initial-Passwort (≥ 8 Zeichen)', 'synthetic-password'],
  ]) {
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  }
  fireEvent.change(screen.getByLabelText('Zusätzliche Feiertage'), {
    target: { value: '2026-07-01, 2026-12-25\n2026-07-01' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
  await waitFor(() =>
    expect(createEmployee).toHaveBeenCalledWith(
      expect.objectContaining({
        holidayCalendar: 'NONE',
        holidayDates: ['2026-07-01', '2026-12-25'],
        annualLeaveDays: 0,
        allowWebTimeBooking: true,
      }),
    ),
  );
  expect(createContractPeriod).not.toHaveBeenCalled();
});

it('updates both the preset calendar and custom dates instead of dropping calendar changes', async () => {
  employees.mockResolvedValue([employee]);
  renderWithProviders(<AdminEmployeesPage />);
  fireEvent.click(
    await screen.findByRole('button', { name: 'Bearbeiten Alex Example' }),
  );
  expect(
    screen.getByRole('region', { name: 'Bestätigte Vertragszeiträume' }),
  ).toBeTruthy();
  await waitFor(() =>
    expect(contractPeriods).toHaveBeenCalledWith(employee.id),
  );
  fireEvent.change(screen.getByLabelText('Feiertagskalender'), {
    target: { value: 'DE-BY' },
  });
  fireEvent.change(screen.getByLabelText('Zusätzliche Feiertage'), {
    target: { value: '2026-02-30' },
  });
  expect(
    screen.getByRole('button', { name: 'Speichern' }).hasAttribute('disabled'),
  ).toBe(true);
  fireEvent.change(screen.getByLabelText('Zusätzliche Feiertage'), {
    target: { value: '2026-08-08' },
  });
  fireEvent.click(
    screen.getByRole('checkbox', {
      name: /Direkte Web-Zeitbuchung erlauben/,
    }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
  await waitFor(() =>
    expect(updateEmployee).toHaveBeenCalledWith(
      'employee-1',
      expect.objectContaining({
        holidayCalendar: 'DE-BY',
        holidayDates: ['2026-08-08'],
        allowWebTimeBooking: false,
      }),
    ),
  );
  expect(createContractPeriod).not.toHaveBeenCalled();
});

it('loads the saved terminal requirement and lets HR re-enable direct web booking', async () => {
  employees.mockResolvedValue([{ ...employee, allowWebTimeBooking: false }]);
  renderWithProviders(<AdminEmployeesPage />);
  fireEvent.click(
    await screen.findByRole('button', { name: 'Bearbeiten Alex Example' }),
  );
  const allowWebBooking = screen.getByRole('checkbox', {
    name: /Direkte Web-Zeitbuchung erlauben/,
  }) as HTMLInputElement;
  expect(allowWebBooking.checked).toBe(false);

  fireEvent.click(allowWebBooking);
  fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));

  await waitFor(() =>
    expect(updateEmployee).toHaveBeenCalledWith(
      employee.id,
      expect.objectContaining({ allowWebTimeBooking: true }),
    ),
  );
});

it('creates an employee without a birth date when the field stays empty', async () => {
  renderWithProviders(<AdminEmployeesPage />);
  fireEvent.click(screen.getByRole('button', { name: 'Neu anlegen' }));
  for (const [label, value] of [
    ['Personal-Nr', '1001'],
    ['Vorname', 'Alex'],
    ['Nachname', 'Example'],
    ['E-Mail', 'alex@example.test'],
    ['Initial-Passwort (≥ 8 Zeichen)', 'synthetic-password'],
  ]) {
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  }
  fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
  await waitFor(() => expect(createEmployee).toHaveBeenCalled());
  expect(createEmployee.mock.calls[0][0]).not.toHaveProperty('birthDate');
});

it('prefills the birth date from the HR detail fetch and saves a correction', async () => {
  employees.mockResolvedValue([employee]);
  renderWithProviders(<AdminEmployeesPage />);
  fireEvent.click(
    await screen.findByRole('button', { name: 'Bearbeiten Alex Example' }),
  );
  const field = await screen.findByLabelText('Geburtsdatum');
  await waitFor(() =>
    expect((field as HTMLInputElement).value).toBe('1990-05-15'),
  );
  fireEvent.change(field, { target: { value: '1990-05-16' } });
  fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
  await waitFor(() =>
    expect(updateEmployee).toHaveBeenCalledWith(
      employee.id,
      expect.objectContaining({ birthDate: '1990-05-16' }),
    ),
  );
});

it('clears the stored birth date when HR empties the field', async () => {
  employees.mockResolvedValue([employee]);
  renderWithProviders(<AdminEmployeesPage />);
  fireEvent.click(
    await screen.findByRole('button', { name: 'Bearbeiten Alex Example' }),
  );
  const field = await screen.findByLabelText('Geburtsdatum');
  await waitFor(() =>
    expect((field as HTMLInputElement).value).toBe('1990-05-15'),
  );
  fireEvent.change(field, { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
  await waitFor(() =>
    expect(updateEmployee).toHaveBeenCalledWith(
      employee.id,
      expect.objectContaining({ birthDate: null }),
    ),
  );
});

it('omits the birth date when saving while the HR detail fetch is still pending', async () => {
  let resolveDetail: ((value: unknown) => void) | undefined;
  employeeDetail.mockReturnValue(
    new Promise((resolve) => {
      resolveDetail = resolve;
    }),
  );
  employees.mockResolvedValue([employee]);
  renderWithProviders(<AdminEmployeesPage />);
  fireEvent.click(
    await screen.findByRole('button', { name: 'Bearbeiten Alex Example' }),
  );
  const field = await screen.findByLabelText('Geburtsdatum');
  await waitFor(() =>
    expect(field.hasAttribute('disabled')).toBe(true),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
  await waitFor(() => expect(updateEmployee).toHaveBeenCalled());
  expect(updateEmployee.mock.calls[0][1]).not.toHaveProperty('birthDate');
  resolveDetail?.({ ...employee, birthDate: '1990-05-15' });
});

it('switches to the newly selected employee and drops the previous birth date', async () => {
  const other = {
    ...employee,
    id: 'employee-2',
    firstName: 'Bea',
    lastName: 'Berry',
    workScheduleName: null,
  };
  employees.mockResolvedValue([employee, other]);
  employeeDetail
    .mockResolvedValueOnce({ ...employee, birthDate: '1990-05-15' })
    .mockResolvedValueOnce({ ...other, birthDate: '1985-11-02' });
  renderWithProviders(<AdminEmployeesPage />);
  fireEvent.click(
    await screen.findByRole('button', { name: 'Bearbeiten Alex Example' }),
  );
  const field = await screen.findByLabelText('Geburtsdatum');
  await waitFor(() =>
    expect((field as HTMLInputElement).value).toBe('1990-05-15'),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Abbrechen' }));
  fireEvent.click(
    await screen.findByRole('button', { name: 'Bearbeiten Bea Berry' }),
  );
  const otherField = await screen.findByLabelText('Geburtsdatum');
  await waitFor(() =>
    expect((otherField as HTMLInputElement).value).toBe('1985-11-02'),
  );
  fireEvent.change(otherField, { target: { value: '1985-11-03' } });
  fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
  await waitFor(() =>
    expect(updateEmployee).toHaveBeenCalledWith(
      'employee-2',
      expect.objectContaining({ birthDate: '1985-11-03' }),
    ),
  );
});
