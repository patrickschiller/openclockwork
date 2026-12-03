import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '../test-utils';
import { AdminSchedulesPage } from './AdminSchedulesPage';

const createWorkSchedule = vi.fn();
const updateWorkSchedule = vi.fn();
const workSchedules = vi.fn();
const bulkAssignSchedule = vi.fn();
vi.mock('../api/client', () => ({
  api: {
    employees: async () => [],
    bulkAssignSchedule: (...args: unknown[]) => bulkAssignSchedule(...args),
    workSchedules: (...args: unknown[]) => workSchedules(...args),
    createWorkSchedule: (...args: unknown[]) => createWorkSchedule(...args),
    updateWorkSchedule: (...args: unknown[]) => updateWorkSchedule(...args),
  },
}));
vi.mock('../app/auth', () => ({ useCurrentUser: () => ({ role: 'HRAdmin' }) }));

beforeEach(() => {
  workSchedules.mockResolvedValue([]);
  bulkAssignSchedule.mockReset().mockResolvedValue({ assigned: 1, skipped: 0 });
  createWorkSchedule.mockReset().mockResolvedValue({});
  updateWorkSchedule.mockReset().mockResolvedValue({});
});

afterEach(() => vi.restoreAllMocks());

it('creates schedules with no mandatory automatic break policy', async () => {
  renderWithProviders(<AdminSchedulesPage />);
  fireEvent.click(screen.getByRole('button', { name: 'Neuer Plan' }));
  fireEvent.change(screen.getByLabelText('Name'), {
    target: { value: 'Flexible schedule' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
  await waitFor(() =>
    expect(createWorkSchedule).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Flexible schedule', breakRules: [] }),
    ),
  );
});

it('saves explicitly enabled terminal rules with fixed and short break settings', async () => {
  renderWithProviders(<AdminSchedulesPage />);
  fireEvent.click(screen.getByRole('button', { name: 'Neuer Plan' }));
  fireEvent.change(screen.getByLabelText('Name'), {
    target: { value: 'Terminal schedule' },
  });
  fireEvent.click(
    screen.getByRole('checkbox', { name: 'Pausen am Terminal stempeln' }),
  );
  fireEvent.change(screen.getByLabelText('Sollstarts'), {
    target: { value: '07:00, 09:30' },
  });
  fireEvent.click(
    screen.getByRole('button', { name: 'Pausenfenster hinzufügen' }),
  );
  fireEvent.change(screen.getByLabelText('Kurzpause in Minuten (0 = aus)'), {
    target: { value: '15' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
  await waitFor(() =>
    expect(createWorkSchedule).toHaveBeenCalledWith(
      expect.objectContaining({
        terminalRules: {
          startTimes: ['07:00', '09:30'],
          fixedBreaks: [{ start: '13:00', end: '13:30' }],
          earlyStartMinutes: 15,
          breakStartToleranceMinutes: 3,
          breakEndToleranceMinutes: 2,
          shortBreakMinutes: 15,
        },
      }),
    ),
  );
});

it('saves scheduled workday hours and deductions separately from the approval frame', async () => {
  renderWithProviders(<AdminSchedulesPage />);
  fireEvent.click(screen.getByRole('button', { name: 'Neuer Plan' }));
  fireEvent.change(screen.getByLabelText('Name'), {
    target: { value: 'Fixed schedule' },
  });
  fireEvent.change(screen.getByLabelText('Rahmen Ende'), {
    target: { value: '23:00' },
  });
  const terminal = screen.getByRole<HTMLInputElement>('checkbox', {
    name: 'Pausen am Terminal stempeln',
  });
  const scheduled = screen.getByRole<HTMLInputElement>('checkbox', {
    name: 'Regulären Arbeitstag berechnen',
  });
  fireEvent.click(terminal);
  expect(scheduled.disabled).toBe(true);
  fireEvent.click(terminal);
  fireEvent.click(scheduled);
  expect(terminal.disabled).toBe(true);
  expect(screen.getByText(/ab dem nächsten Kalendertag/)).toBeTruthy();

  const regularEnd = screen.getByLabelText('Reguläres Ende');
  const save = screen.getByRole<HTMLButtonElement>('button', {
    name: 'Speichern',
  });
  fireEvent.change(regularEnd, { target: { value: '06:00' } });
  expect(save.disabled).toBe(true);
  fireEvent.change(regularEnd, { target: { value: '16:00' } });

  const dayRules = within(
    screen.getByRole('group', { name: 'Pausenabzug pro Arbeitstag' }),
  );
  fireEvent.click(
    dayRules.getByRole('button', { name: 'Pausenregel hinzufügen' }),
  );
  fireEvent.change(dayRules.getByLabelText('Ab Anwesenheit (Minuten)'), {
    target: { value: '30' },
  });
  fireEvent.change(dayRules.getByLabelText('Gesamtabzug (Minuten)'), {
    target: { value: '30' },
  });
  fireEvent.click(save);

  await waitFor(() =>
    expect(createWorkSchedule).toHaveBeenCalledWith(
      expect.objectContaining({
        frameEnd: '23:00',
        breakRules: [],
        scheduledWorkday: {
          regularStart: '07:00',
          regularEnd: '16:00',
          breakRules: [{ afterMinutes: 30, breakMinutes: 30 }],
        },
        terminalRules: null,
      }),
    ),
  );
});

it('explicitly clears the scheduled workday policy when switching modes', async () => {
  workSchedules.mockResolvedValue([
    {
      id: 'schedule-1',
      name: 'Fixed schedule',
      frameStart: '06:00',
      frameEnd: '23:00',
      workingDays: 31,
      coreTimes: [],
      isDefault: false,
      employeeCount: 0,
      breakRules: [{ afterMinutes: 360, breakMinutes: 30 }],
      scheduledWorkday: {
        regularStart: '07:00',
        regularEnd: '16:00',
        breakRules: [{ afterMinutes: 30, breakMinutes: 30 }],
      },
    },
  ]);
  renderWithProviders(<AdminSchedulesPage />);
  fireEvent.click(await screen.findByRole('button', { name: 'Bearbeiten' }));
  expect(
    screen.getByLabelText<HTMLInputElement>('Regulärer Beginn').value,
  ).toBe('07:00');
  fireEvent.click(
    screen.getByRole('checkbox', { name: 'Regulären Arbeitstag berechnen' }),
  );
  fireEvent.click(
    screen.getByRole('checkbox', { name: 'Pausen am Terminal stempeln' }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
  await waitFor(() =>
    expect(updateWorkSchedule).toHaveBeenCalledWith(
      'schedule-1',
      expect.objectContaining({
        breakRules: [{ afterMinutes: 360, breakMinutes: 30 }],
        scheduledWorkday: null,
        terminalRules: expect.objectContaining({ startTimes: [] }),
      }),
    ),
  );
});

it('preserves existing break rules when editing and allows adding a contract-specific rule', async () => {
  workSchedules.mockResolvedValue([
    {
      id: 'schedule-1',
      name: 'Custom schedule',
      frameStart: '08:00',
      frameEnd: '18:00',
      workingDays: 31,
      coreTimes: [],
      isDefault: false,
      employeeCount: 0,
      breakRules: [{ afterMinutes: 300, breakMinutes: 20 }],
    },
  ]);
  renderWithProviders(<AdminSchedulesPage />);
  fireEvent.click(await screen.findByRole('button', { name: 'Bearbeiten' }));
  expect(
    (screen.getByLabelText('Ab Anwesenheit (Minuten)') as HTMLInputElement)
      .value,
  ).toBe('300');
  fireEvent.click(
    screen.getByRole('button', { name: 'Pausenregel hinzufügen' }),
  );
  fireEvent.change(screen.getAllByLabelText('Ab Anwesenheit (Minuten)')[1], {
    target: { value: '600' },
  });
  fireEvent.change(screen.getAllByLabelText('Gesamtabzug (Minuten)')[1], {
    target: { value: '60' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
  await waitFor(() =>
    expect(updateWorkSchedule).toHaveBeenCalledWith(
      'schedule-1',
      expect.objectContaining({
        breakRules: [
          { afterMinutes: 300, breakMinutes: 20 },
          { afterMinutes: 600, breakMinutes: 60 },
        ],
      }),
    ),
  );
});

it('sends stable time model values when bulk-assigning in English', async () => {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en-GB']);
  vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
    throw new Error('No test storage');
  });
  workSchedules.mockResolvedValue([
    {
      id: 'schedule-1',
      name: 'Custom schedule',
      frameStart: '08:00',
      frameEnd: '18:00',
      workingDays: 31,
      coreTimes: [],
      isDefault: false,
      employeeCount: 0,
      breakRules: [],
    },
  ]);
  renderWithProviders(<AdminSchedulesPage />);
  const select = await screen.findByLabelText('Time model');
  expect((select as HTMLSelectElement).value).toBe('Vollzeit');
  expect(
    (screen.getByRole('option', { name: 'Part-time' }) as HTMLOptionElement)
      .value,
  ).toBe('Teilzeit');
  fireEvent.change(select, { target: { value: 'Teilzeit' } });
  fireEvent.click(screen.getByRole('button', { name: 'Assign in bulk' }));
  await waitFor(() =>
    expect(bulkAssignSchedule).toHaveBeenCalledWith(
      'schedule-1',
      'Teilzeit',
      false,
    ),
  );
});

it('allows editing all valid API break policies while rejecting out-of-range thresholds', async () => {
  const breakRules = [
    { afterMinutes: 0, breakMinutes: 0 },
    { afterMinutes: 300, breakMinutes: 300 },
    { afterMinutes: 300, breakMinutes: 20 },
  ];
  workSchedules.mockResolvedValue([
    {
      id: 'schedule-1',
      name: 'Custom schedule',
      frameStart: '08:00',
      frameEnd: '18:00',
      workingDays: 0,
      coreTimes: [],
      isDefault: false,
      employeeCount: 0,
      breakRules,
    },
  ]);
  renderWithProviders(<AdminSchedulesPage />);
  fireEvent.click(await screen.findByRole('button', { name: 'Bearbeiten' }));
  fireEvent.change(screen.getByLabelText('Name'), {
    target: { value: 'Renamed schedule' },
  });
  const threshold = screen.getAllByLabelText('Ab Anwesenheit (Minuten)')[0];
  fireEvent.change(threshold, { target: { value: '1441' } });
  expect(
    screen.getByRole('button', { name: 'Speichern' }).hasAttribute('disabled'),
  ).toBe(true);
  fireEvent.change(threshold, { target: { value: '0' } });
  fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
  await waitFor(() =>
    expect(updateWorkSchedule).toHaveBeenCalledWith(
      'schedule-1',
      expect.objectContaining({ name: 'Renamed schedule', breakRules }),
    ),
  );
});
