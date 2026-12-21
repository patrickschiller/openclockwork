import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '../test-utils';
import { api, ApiError, type ShiftPlanDto } from '../api/client';
import { ShiftPlans } from './ShiftPlans';

const normal = { employeeId: 'a', workScheduleId: 'b' };
const empty = (weekStart: string): ShiftPlanDto => ({
  weekStart,
  today: weekStart,
  name: '',
  status: 'Empty',
  revision: 0,
  assignments: [],
  events: [],
});
const draft = (week: string): ShiftPlanDto => ({
  ...empty(week),
  name: 'North',
  status: 'Draft',
  revision: 1,
  assignments: [normal],
});
const active = (week: string): ShiftPlanDto => ({
  ...draft(week),
  status: 'Active',
  revision: 2,
});
beforeEach(() => {
  vi.spyOn(api, 'shiftPlan').mockImplementation(async (week) => empty(week));
  vi.spyOn(api, 'saveShiftPlan').mockImplementation(async (week) =>
    draft(week),
  );
  vi.spyOn(api, 'confirmShiftPlan').mockImplementation(async (week) =>
    active(week),
  );
});
afterEach(() => vi.restoreAllMocks());

const button = (name: string) => screen.getByRole('button', { name });
async function open() {
  renderWithProviders(
    <ShiftPlans
      employees={[
        { id: 'a', personalNo: '007', firstName: 'Isa', lastName: 'West' },
      ]}
      schedules={[{ id: 'b', name: 'Late' }]}
    />,
  );
  expect(api.shiftPlan).not.toHaveBeenCalled();
  fireEvent.click(button('Schichtpläne'));
  return screen.findByLabelText('Name des Schichtplans');
}

it('selects a calendar week and saves a draft without activating', async () => {
  await open();
  const week = (screen.getByLabelText('Woche auswählen') as HTMLInputElement)
    .value;
  fireEvent.click(button('Nächste Woche'));
  await waitFor(() => expect(api.shiftPlan).toHaveBeenCalledTimes(2));
  const next = (await screen.findByLabelText(
    'Woche auswählen',
  )) as HTMLInputElement;
  expect(+new Date(next.value) - +new Date(week)).toBe(7 * 86400000);
  fireEvent.change(screen.getByLabelText('Name des Schichtplans'), {
    target: { value: 'North' },
  });
  fireEvent.change(screen.getByRole('combobox', { name: /West, Isa/ }), {
    target: { value: 'b' },
  });
  vi.mocked(api.shiftPlan).mockImplementation(async (week) => draft(week));
  fireEvent.click(button('Entwurf speichern'));
  await screen.findByText('Entwurf');
  expect(api.saveShiftPlan).toHaveBeenCalledWith(next.value, {
    name: 'North',
    revision: 0,
    replace: false,
    assignments: [normal],
  });
  expect(api.confirmShiftPlan).not.toHaveBeenCalled();
});

it('requires confirmation, guards duplicates and reloads the published plan', async () => {
  vi.mocked(api.shiftPlan).mockImplementation(async (week) => draft(week));
  await open();
  const week = (screen.getByLabelText('Woche auswählen') as HTMLInputElement)
    .value;
  fireEvent.click(button('Schichtplan aktivieren'));
  expect(api.confirmShiftPlan).not.toHaveBeenCalled();
  const dialog = within(await screen.findByRole('dialog'));
  const confirm = dialog.getByRole('button', {
    name: 'Schichtplan aktivieren',
  });
  vi.mocked(api.shiftPlan).mockImplementation(async (week) => active(week));
  fireEvent.click(confirm);
  fireEvent.click(confirm);
  await screen.findByText('Aktiv');
  expect(api.confirmShiftPlan).toHaveBeenCalledExactlyOnceWith(
    week,
    'activate',
    1,
  );
  fireEvent.click(button('Schichtplan aufheben'));
  fireEvent.click(
    within(await screen.findByRole('dialog')).getByRole('button', {
      name: 'Abbrechen',
    }),
  );
  expect(api.confirmShiftPlan).toHaveBeenCalledTimes(1);
});

it('confirms replacement and shows localized row errors without changing the saved assignments', async () => {
  vi.mocked(api.shiftPlan).mockImplementation(async (week) => active(week));
  vi.mocked(api.saveShiftPlan).mockRejectedValue(
    new ApiError(400, 'bad', 'SHIFT_ROWS', [
      { line: 4, code: 'employee' },
      { line: 9, code: 'schedule' },
    ]),
  );
  await open();
  fireEvent.click(screen.getByText('CSV-Import'));
  fireEvent.change(screen.getByLabelText('CSV-Datei auswählen'), {
    target: { files: [{ size: 10, text: async () => 'invalid' }] },
  });
  fireEvent.click(button('Datei importieren'));
  expect(api.saveShiftPlan).not.toHaveBeenCalled();
  fireEvent.click(
    within(await screen.findByRole('dialog')).getByRole('button', {
      name: 'Schichtplan ersetzen',
    }),
  );
  await screen.findByText('Zeile 4: Personalnummer unbekannt oder inaktiv.');
  expect(
    screen.getByText('Zeile 9: Arbeitszeitplan nicht gefunden.'),
  ).toBeTruthy();
  expect(api.saveShiftPlan).toHaveBeenCalledWith(expect.any(String), {
    name: 'North',
    csv: 'invalid',
    revision: 2,
    replace: true,
  });
  expect((screen.getByRole('combobox') as HTMLSelectElement).value).toBe('b');
});

it('retains the unsaved week and assignments when the HR panel is collapsed', async () => {
  const name = await open();
  fireEvent.change(name, { target: { value: 'Late shift' } });
  fireEvent.change(screen.getByRole('combobox', { name: /West, Isa/ }), {
    target: { value: 'b' },
  });
  fireEvent.click(button('Schichtpläne'));
  expect(screen.queryByRole('combobox', { name: /West, Isa/ })).toBeNull();
  fireEvent.click(button('Schichtpläne'));
  expect(screen.getByLabelText('Name des Schichtplans')).toHaveProperty(
    'value',
    'Late shift',
  );
  expect(screen.getByRole('combobox', { name: /West, Isa/ })).toHaveProperty(
    'value',
    'b',
  );
  expect(api.saveShiftPlan).not.toHaveBeenCalled();
});
