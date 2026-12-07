import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { Outlet, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api, type EmployeeDetailDto } from '../api/client';
import { renderWithProviders } from '../test-utils';
import App from './app';

const state = vi.hoisted(() => ({ role: 'HRAdmin', mode: 'Team' }));
vi.mock('./auth', () => ({
  useAuth: () => ({ user: { id: 'actor', role: state.role }, logout: vi.fn() }),
  useCurrentUser: () => ({ id: 'actor', role: state.role }),
}));
vi.mock('./installation', () => ({
  useInstallation: () => ({
    data: { mode: state.mode, setupCompleted: true },
    isLoading: false,
  }),
}));
vi.mock('./AppShell', () => ({ AppShell: () => <Outlet /> }));
vi.mock('../routes/solo/SoloDashboardPage', () => ({
  SoloDashboardPage: () => <h1>Personal overview</h1>,
}));
vi.mock('../api/client', async (importOriginal) => {
  const original = await importOriginal<typeof import('../api/client')>();
  return {
    ...original,
    api: {
      ...original.api,
      employees: vi.fn(),
      employee: vi.fn(),
      workSchedules: vi.fn(),
      contractPeriods: vi.fn(),
      deactivateEmployee: vi.fn(),
      reactivateEmployee: vi.fn(),
    },
  };
});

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
  holidayDates: [],
  isActive: true,
  managerId: null,
  workScheduleId: null,
  workScheduleName: null,
  allowWebTimeBooking: true,
  allowDailyBlockBooking: false,
  birthDate: null,
};

let compactTouchscreenMedia: EventTarget & { matches: boolean };

beforeEach(() => {
  vi.resetAllMocks();
  state.role = 'HRAdmin';
  state.mode = 'Team';
  compactTouchscreenMedia = Object.assign(new EventTarget(), {
    matches: false,
  });
  vi.stubGlobal('matchMedia', () => compactTouchscreenMedia);
  let isActive = true;
  vi.mocked(api.employees).mockImplementation(async (includeInactive) =>
    isActive || includeInactive ? [{ ...employee, isActive }] : [],
  );
  vi.mocked(api.employee).mockImplementation(async () => ({
    ...employee,
    isActive,
  }));
  vi.mocked(api.workSchedules).mockResolvedValue([]);
  vi.mocked(api.contractPeriods).mockResolvedValue([]);
  vi.mocked(api.deactivateEmployee).mockImplementation(async () => {
    isActive = false;
    return { ...employee, isActive };
  });
  vi.mocked(api.reactivateEmployee).mockImplementation(async () => {
    isActive = true;
    return { ...employee, isActive };
  });
});

afterEach(() => vi.unstubAllGlobals());

function changeCompactTouchscreen(matches: boolean) {
  act(() => {
    compactTouchscreenMedia.matches = matches;
    compactTouchscreenMedia.dispatchEvent(new Event('change'));
  });
}

function BackInHistory() {
  const navigate = useNavigate();
  return <button onClick={() => navigate(-1)}>History back</button>;
}

const directoryPath = '/admin/employees';
const profilePath = `${directoryPath}/${employee.id}`;
const searchLabel = 'Name, Personalnummer oder E-Mail';
const statusLabel = 'Kontostatus';
const employeeLink = { name: /Example, Alex/ };
const backLink = { name: 'Zurück zu Mitarbeitern' };
const desktopNotice = { name: 'Am Desktop öffnen' };

it.each(['History back', 'Zurück zu Mitarbeitern'])(
  'restores list state and focuses the employee with %s',
  async (returnControl) => {
    renderWithProviders(
      <>
        <BackInHistory />
        <App />
      </>,
      { initialPath: directoryPath },
    );
    fireEvent.change(await screen.findByLabelText(searchLabel), {
      target: { value: 'alex@example.test' },
    });
    fireEvent.change(screen.getByLabelText(statusLabel), {
      target: { value: 'all' },
    });
    fireEvent.click(await screen.findByRole('link', employeeLink));
    const visibleReturn = await screen.findByRole('link', backLink);
    await waitFor(() => expect(api.employee).toHaveBeenCalledWith(employee.id));
    fireEvent.click(
      returnControl === 'History back'
        ? screen.getByRole('button', { name: returnControl })
        : visibleReturn,
    );

    const link = await screen.findByRole('link', employeeLink);
    expect(screen.getByLabelText(searchLabel)).toHaveProperty(
      'value',
      'alex@example.test',
    );
    expect(screen.getByLabelText(statusLabel)).toHaveProperty('value', 'all');
    await waitFor(() => expect(document.activeElement).toBe(link));
  },
);

it('focuses search when an account leaves the filtered results after a status change', async () => {
  renderWithProviders(<App />, { initialPath: directoryPath });
  const search = await screen.findByLabelText(searchLabel);
  fireEvent.change(search, { target: { value: '1001' } });
  fireEvent.click(await screen.findByRole('link', employeeLink));

  fireEvent.click(await screen.findByRole('button', { name: 'Deaktivieren' }));
  fireEvent.click(
    within(screen.getByRole('dialog')).getByRole('button', {
      name: 'Deaktivieren',
    }),
  );
  await screen.findByRole('button', { name: 'Reaktivieren' });
  fireEvent.click(screen.getByRole('link', backLink));

  const returnedSearch = await screen.findByLabelText(searchLabel);
  await waitFor(() => expect(document.activeElement).toBe(returnedSearch));
  expect(returnedSearch).toHaveProperty('value', '1001');
  expect(screen.queryByRole('link', employeeLink)).toBeNull();
  fireEvent.change(screen.getByLabelText(statusLabel), {
    target: { value: 'inactive' },
  });
  fireEvent.click(await screen.findByRole('link', employeeLink));
  fireEvent.click(await screen.findByRole('button', { name: 'Reaktivieren' }));
  await screen.findByRole('button', { name: 'Deaktivieren' });
  fireEvent.click(screen.getByRole('link', backLink));

  const inactiveSearch = await screen.findByLabelText(searchLabel);
  await waitFor(() => expect(document.activeElement).toBe(inactiveSearch));
  expect(screen.getByLabelText(statusLabel)).toHaveProperty(
    'value',
    'inactive',
  );
  expect(screen.queryByRole('link', employeeLink)).toBeNull();
  fireEvent.change(screen.getByLabelText(statusLabel), {
    target: { value: 'active' },
  });
  expect(await screen.findByRole('link', employeeLink)).toBeTruthy();
});

it.each([directoryPath, `${directoryPath}/new`, profilePath])(
  'shows the desktop notice on compact touchscreens at %s before loading HR data',
  async (initialPath) => {
    compactTouchscreenMedia.matches = true;
    renderWithProviders(<App />, { initialPath });

    expect(await screen.findByRole('heading', desktopNotice)).toBeTruthy();
    expect(api.employees).not.toHaveBeenCalled();
    expect(api.employee).not.toHaveBeenCalled();
    expect(api.workSchedules).not.toHaveBeenCalled();
    expect(api.contractPeriods).not.toHaveBeenCalled();
  },
);

it('opens and closes the same Team profile as the media query changes', async () => {
  compactTouchscreenMedia.matches = true;
  renderWithProviders(<App />, { initialPath: profilePath });
  expect(await screen.findByRole('heading', desktopNotice)).toBeTruthy();

  changeCompactTouchscreen(false);
  expect(
    await screen.findByRole('heading', { name: 'Alex Example' }),
  ).toBeTruthy();
  expect(api.employee).toHaveBeenCalledWith(employee.id);
  expect(screen.queryByRole('heading', desktopNotice)).toBeNull();

  changeCompactTouchscreen(true);
  expect(await screen.findByRole('heading', desktopNotice)).toBeTruthy();
  expect(screen.queryByRole('heading', { name: 'Alex Example' })).toBeNull();
});

it.each([
  ['Employee', false],
  ['Employee', true],
  ['Manager', false],
  ['Manager', true],
] as const)(
  'keeps the existing role denial for %s (compact touchscreen: %s)',
  async (role, compactTouchscreen) => {
    state.role = role;
    compactTouchscreenMedia.matches = compactTouchscreen;
    renderWithProviders(<App />, { initialPath: profilePath });
    expect((await screen.findByRole('alert')).textContent).toContain(
      'Diese Seite ist HR-Admins vorbehalten.',
    );
    expect(api.employee).not.toHaveBeenCalled();
    expect(api.employees).not.toHaveBeenCalled();
    expect(screen.queryByRole('link', backLink)).toBeNull();
    expect(screen.queryByRole('heading', desktopNotice)).toBeNull();
  },
);

it('keeps a direct Team profile private in Solo mode', async () => {
  state.mode = 'Solo';
  compactTouchscreenMedia.matches = true;
  renderWithProviders(<App />, { initialPath: profilePath });
  expect(
    await screen.findByRole('heading', { name: 'Personal overview' }),
  ).toBeTruthy();
  expect(api.employee).not.toHaveBeenCalled();
  expect(api.employees).not.toHaveBeenCalled();
  expect(screen.queryByRole('heading', desktopNotice)).toBeNull();
});
