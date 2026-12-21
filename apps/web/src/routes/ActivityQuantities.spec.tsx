import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '../test-utils';
import {
  api,
  type TimeEntryDto,
  type ProjectReportDto,
  type ActivityDto,
} from '../api/client';
import { catalogs } from '../app/i18n';
import { reportToCsv } from './AdminProjectsPage';
import { QuantitySettings } from './QuantitySettings';
import { ProjectActivityCatalog } from './ProjectActivityCatalog';
import { EntryEditDialog } from './BookingPage';

vi.mock('../app/auth', () => ({
  useCurrentUser: () => ({ id: 'worker', role: 'Employee' }),
  useAuth: () => ({ user: { id: 'worker' } }),
}));
afterEach(() => vi.restoreAllMocks());

it('requires a separate decision to enable and disable access to output data', async () => {
  let enabled = false;
  vi.spyOn(api, 'quantitySettings').mockImplementation(async () => ({
    enabled,
  }));
  vi.spyOn(api, 'setQuantitySettings').mockImplementation(async (value) => ({
    enabled: (enabled = value),
  }));
  renderWithProviders(<QuantitySettings />);
  for (const name of [
    'Mengenerfassung aktivieren',
    'Mengenerfassung deaktivieren',
  ]) {
    fireEvent.click(await screen.findByRole('button', { name }));
    const dialog = within(await screen.findByRole('dialog'));
    expect(
      dialog.getByText(enabled ? /Gespeicherte Mengen/ : /Mitbestimmung/),
    ).toBeTruthy();
    fireEvent.click(dialog.getByRole('button', { name }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  }
  expect(api.setQuantitySettings).toHaveBeenNthCalledWith(1, true);
  expect(api.setQuantitySettings).toHaveBeenNthCalledWith(2, false);
});

it.each([false, true])(
  'offers unit selection only while opted in: %s',
  async (enabled) => {
    vi.spyOn(api, 'quantitySettings').mockResolvedValue({ enabled });
    vi.spyOn(api, 'projectActivities').mockResolvedValue([]);
    vi.spyOn(api, 'createActivity').mockResolvedValue({} as ActivityDto);
    renderWithProviders(
      <ProjectActivityCatalog
        project={{ id: 'p', code: 'GROW', serviceOrders: [] }}
      />,
    );
    fireEvent.click(screen.getByRole('button'));
    fireEvent.change(await screen.findByLabelText('Name der Tätigkeit'), {
      target: { value: 'Sortieren' },
    });
    if (enabled) {
      const unit = await screen.findByLabelText('Mengeneinheit (optional)');
      fireEvent.change(unit, { target: { value: '=unsafe' } });
      expect(
        (
          unit
            .closest('form')
            ?.querySelector('button[type="submit"]') as HTMLButtonElement
        ).disabled,
      ).toBe(true);
      fireEvent.change(unit, { target: { value: ' Kartons ' } });
    } else
      expect(screen.queryByLabelText('Mengeneinheit (optional)')).toBeNull();
    const form = screen.getByLabelText('Name der Tätigkeit').closest('form');
    if (!form) throw Error('Missing activity form');
    fireEvent.submit(form);
    await waitFor(() =>
      expect(api.createActivity).toHaveBeenCalledWith('p', {
        name: 'Sortieren',
        ...(enabled && { quantityUnit: 'Kartons' }),
      }),
    );
  },
);

const fixture = {
  id: 'segment',
  employeeId: 'worker',
  projectId: 'p',
  projectName: 'Test',
  projectCode: 'CODE',
  clockIn: '2026-03-16T08:00:00Z',
  clockOut: '2026-03-16T10:00:00Z',
  revision: 4,
  status: 'Approved',
  activityId: 'a',
  catalogActivityName: 'Sorting',
} as TimeEntryDto;
it('corrects the snapshot amount only and validates numeric input in the editor', async () => {
  vi.spyOn(api, 'timeEntryActivityOptions').mockResolvedValue([
    { id: 'a', name: 'Sorting', quantityUnit: 'Kisten' },
  ]);
  vi.spyOn(api, 'updateTimeEntry').mockResolvedValue(fixture);
  renderWithProviders(
    <EntryEditDialog
      projects={[]}
      entry={{ ...fixture, quantity: 36, quantityUnit: 'Wagen' }}
      onClose={vi.fn()}
      onSaved={vi.fn()}
    />,
  );
  await screen.findByRole('option', { name: 'Sorting' });
  const amount = screen.getByLabelText('Menge (Wagen)') as HTMLInputElement;
  expect(amount.value).toBe('36');
  const save = screen.getByRole('button', {
    name: 'Speichern',
  }) as HTMLButtonElement;
  for (const value of ['0', '-1', '1.5', '2e3', '2147483648']) {
    fireEvent.change(amount, { target: { value } });
    expect(save.disabled).toBe(true);
  }
  fireEvent.change(amount, { target: { value: '40' } });
  fireEvent.click(save);
  await waitFor(() =>
    expect(api.updateTimeEntry).toHaveBeenCalledWith('segment', {
      quantity: 40,
      revision: 4,
    }),
  );
});

it('does not present a field for a segment without a configured unit', async () => {
  vi.spyOn(api, 'timeEntryActivityOptions').mockResolvedValue([
    { id: 'a', name: 'Sorting' },
  ]);
  renderWithProviders(
    <EntryEditDialog
      projects={[]}
      entry={fixture}
      onClose={vi.fn()}
      onSaved={vi.fn()}
    />,
  );
  await screen.findByRole('option', { name: 'Sorting' });
  expect(screen.queryByLabelText(/^Menge/)).toBeNull();
});

it.each(['de', 'en', 'sv'] as const)(
  'exports totals and snapshots only when enabled in %s',
  (locale) => {
    const row = {
      date: '2026-03-16',
      activity: 'Sorting',
      employeeName: 'Test',
      grossMinutes: 60,
      orderNo: null,
      orderTitle: null,
    };
    const report: ProjectReportDto = {
      projectCode: 'A',
      projectName: 'Alpha',
      from: null,
      to: null,
      rows: [row],
      totalGrossMinutes: 60,
    };
    const t = (key: string) => catalogs[locale][key];
    const plain = reportToCsv(report, locale, t);
    expect(plain).not.toContain(t('quantities.quantity'));
    expect(plain).not.toContain(t('quantities.unit'));
    const work = [
      { ...row, quantity: 36, quantityUnit: 'Wagen' },
      { ...row, quantity: 3, quantityUnit: 'Kisten' },
    ];
    const result = reportToCsv(
      { ...report, rows: work, quantityTotals: work, totalGrossMinutes: 120 },
      locale,
      t,
    );
    expect(result).toContain(t('quantities.quantity'));
    expect(result).toContain(t('quantities.unit'));
    expect(result).toContain(t('quantities.totals'));
    expect(result.match(/36[,;]Wagen/g)).toHaveLength(2);
    expect(result.match(/3[,;]Kisten/g)).toHaveLength(2);
  },
);
