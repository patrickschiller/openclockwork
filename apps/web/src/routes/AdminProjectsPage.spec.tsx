import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import {
  ApiError,
  type ActivityDto,
  type ProjectReportDto,
} from '../api/client';
import { renderWithProviders } from '../test-utils';

const projectsMock = vi.fn();
const employeeDirectoryMock = vi.fn();
const projectAssignmentsMock = vi.fn();
const createProjectMock = vi.fn();
const updateProjectMock = vi.fn();
const deleteProjectMock = vi.fn();
const createServiceOrderMock = vi.fn();
const updateServiceOrderMock = vi.fn();
const deleteServiceOrderMock = vi.fn();
const assignProjectMock = vi.fn();
const unassignProjectMock = vi.fn();
const projectReportMock = vi.fn();
const projectActivitiesMock = vi.fn();
const createActivityMock = vi.fn();
const updateActivityMock = vi.fn();
const deleteActivityMock = vi.fn();

vi.mock('../api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/client')>()),
  api: {
    projects: (...args: unknown[]) => projectsMock(...args),
    employeeDirectory: (...args: unknown[]) => employeeDirectoryMock(...args),
    projectAssignments: (...args: unknown[]) => projectAssignmentsMock(...args),
    createProject: (...args: unknown[]) => createProjectMock(...args),
    updateProject: (...args: unknown[]) => updateProjectMock(...args),
    deleteProject: (...args: unknown[]) => deleteProjectMock(...args),
    createServiceOrder: (...args: unknown[]) => createServiceOrderMock(...args),
    updateServiceOrder: (...args: unknown[]) => updateServiceOrderMock(...args),
    deleteServiceOrder: (...args: unknown[]) => deleteServiceOrderMock(...args),
    assignProject: (...args: unknown[]) => assignProjectMock(...args),
    unassignProject: (...args: unknown[]) => unassignProjectMock(...args),
    projectReport: (...args: unknown[]) => projectReportMock(...args),
    projectActivities: (...args: unknown[]) => projectActivitiesMock(...args),
    createActivity: (...args: unknown[]) => createActivityMock(...args),
    updateActivity: (...args: unknown[]) => updateActivityMock(...args),
    deleteActivity: (...args: unknown[]) => deleteActivityMock(...args),
  },
}));

let role = 'HRAdmin';
vi.mock('../app/auth', () => ({
  useCurrentUser: () => ({
    id: 'u-1',
    email: 'a@test',
    firstName: 'Admin',
    lastName: 'User',
    role,
  }),
  useAuth: () => ({
    user: null,
    login: vi.fn(),
    logout: vi.fn(),
    loading: false,
  }),
}));

const PROJECTS = [
  {
    id: 'p-1',
    code: 'PRJ-001',
    name: 'Website Relaunch',
    description: 'Relaunch inkl. CMS.',
    isActive: true,
    // 50 h booked against a 40 h plan → the bar must flag overbooking.
    planHours: 40,
    bookedMinutes: 50 * 60,
    serviceOrders: [
      {
        id: 'so-1',
        projectId: 'p-1',
        orderNo: 'SA-001',
        title: 'Konzeption',
        isActive: true,
        planHours: 20,
        bookedMinutes: 10 * 60,
      },
    ],
    activityCount: 0,
    assignedEmployeeCount: 1,
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'p-2',
    code: 'PRJ-002',
    name: 'ERP-Einführung',
    description: null,
    isActive: true,
    planHours: null,
    bookedMinutes: 0,
    serviceOrders: [],
    activityCount: 0,
    assignedEmployeeCount: 0,
    updatedAt: new Date().toISOString(),
  },
];

const EMPLOYEES = [
  {
    id: 'e-1',
    firstName: 'Anna',
    lastName: 'Müller',
  },
  {
    id: 'e-2',
    firstName: 'Bernd',
    lastName: 'Schulz',
  },
];

const CUSTOMER_REPORT = {
  projectCode: 'PRJ-001',
  projectName: 'Website Relaunch',
  from: null,
  to: null,
  rows: [
    {
      date: '2026-07-01',
      employeeName: 'Anna Müller',
      orderNo: null,
      orderTitle: null,
      grossMinutes: 240,
      activity: 'Sortieren, prüfen; "Süd"',
    },
    {
      date: '2026-07-01',
      employeeName: 'Anna Müller',
      orderNo: 'SA-001',
      orderTitle: 'Konzeption',
      grossMinutes: 90,
      activity: 'Wireframes erstellt',
    },
  ],
  totalGrossMinutes: 330,
} satisfies ProjectReportDto;

const BOOKED: ActivityDto = {
  id: 'a-1',
  projectId: 'p-1',
  name: 'Sortieren',
  isActive: true,
  sortOrder: 1,
  hasBookings: true,
  createdAt: '2026-11-28T08:00:00.000Z',
  updatedAt: '2026-11-28T08:00:00.000Z',
};
const UNUSED: ActivityDto = {
  ...BOOKED,
  id: 'a-2',
  name: 'Packen',
  isActive: false,
  sortOrder: 2,
  hasBookings: false,
};

async function openCatalog(project = 'PRJ-001', heading = 'Tätigkeiten') {
  const name = `${heading} – ${project}`;
  const trigger = await screen.findByRole('button', { name });
  fireEvent.click(trigger);
  const dialog = await screen.findByRole('dialog', { name });
  return { trigger, dialog: within(dialog) };
}

describe('AdminProjectsPage', () => {
  beforeEach(() => {
    role = 'HRAdmin';
    projectsMock.mockReset().mockResolvedValue(PROJECTS);
    employeeDirectoryMock.mockClear().mockResolvedValue(EMPLOYEES);
    projectAssignmentsMock
      .mockClear()
      .mockResolvedValue([{ employeeId: 'e-1', projectId: 'p-1' }]);
    createProjectMock.mockClear().mockResolvedValue(PROJECTS[0]);
    createServiceOrderMock.mockReset().mockResolvedValue(undefined);
    deleteServiceOrderMock.mockReset().mockResolvedValue(undefined);
    projectActivitiesMock.mockReset().mockResolvedValue([]);
    createActivityMock.mockReset();
    updateActivityMock.mockReset();
    deleteActivityMock.mockReset();
    assignProjectMock.mockClear().mockResolvedValue(undefined);
    unassignProjectMock.mockClear().mockResolvedValue(undefined);
    projectReportMock.mockClear().mockResolvedValue(CUSTOMER_REPORT);
  });

  afterEach(() => vi.restoreAllMocks());

  it('blocks plain employees with an alert and loads nothing', async () => {
    role = 'Employee';
    const { AdminProjectsPage } = await import('./AdminProjectsPage');
    renderWithProviders(<AdminProjectsPage />);
    expect(
      screen.getByText(/Managern und HR-Admins vorbehalten/i),
    ).toBeDefined();
    expect(projectsMock).not.toHaveBeenCalled();
    expect(projectActivitiesMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /Tätigkeiten/ })).toBeNull();
  });

  it('is accessible for Managers too', async () => {
    role = 'Manager';
    const { AdminProjectsPage } = await import('./AdminProjectsPage');
    renderWithProviders(<AdminProjectsPage />);
    await waitFor(() => {
      expect(screen.getByText('Website Relaunch')).toBeDefined();
    });
  });

  it('renders project cards with their service orders', async () => {
    const { AdminProjectsPage } = await import('./AdminProjectsPage');
    renderWithProviders(<AdminProjectsPage />);
    await waitFor(() => {
      expect(screen.getByText('Website Relaunch')).toBeDefined();
    });
    // Project codes appear in the card title AND the matrix column header.
    expect(screen.getAllByText('PRJ-002').length).toBeGreaterThan(0);
    expect(screen.getByText('SA-001')).toBeDefined();
    expect(screen.getByText('Konzeption')).toBeDefined();
  });

  it('creates a project through the dialog', async () => {
    const { AdminProjectsPage } = await import('./AdminProjectsPage');
    renderWithProviders(<AdminProjectsPage />);
    await waitFor(() => {
      expect(screen.getByText('Website Relaunch')).toBeDefined();
    });

    fireEvent.click(screen.getByRole('button', { name: /Neues Projekt/i }));
    fireEvent.change(await screen.findByLabelText('Code'), {
      target: { value: 'PRJ-003' },
    });
    fireEvent.change(screen.getByLabelText('Name'), {
      target: { value: 'Drittes Projekt' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Speichern$/ }));

    await waitFor(() => {
      expect(createProjectMock).toHaveBeenCalledWith(
        expect.objectContaining({
          code: 'PRJ-003',
          name: 'Drittes Projekt',
          isActive: true,
        }),
      );
    });
  });

  it.each(['HRAdmin', 'Manager'])(
    'lets %s assign projects using only directory names',
    async (actorRole) => {
      role = actorRole;
      const { AdminProjectsPage } = await import('./AdminProjectsPage');
      renderWithProviders(<AdminProjectsPage />);
      await waitFor(() => {
        expect(screen.getByText('Zuweisungsmatrix')).toBeDefined();
      });

      const annaP1 = await screen.findByLabelText('Anna Müller – PRJ-001');
      const berndP2 = screen.getByLabelText('Bernd Schulz – PRJ-002');
      expect(employeeDirectoryMock).toHaveBeenCalled();
      expect((annaP1 as HTMLInputElement).checked).toBe(true);
      expect((berndP2 as HTMLInputElement).checked).toBe(false);

      // Unchecking an assigned cell unassigns; checking an empty one assigns.
      fireEvent.click(annaP1);
      await waitFor(() => {
        expect(unassignProjectMock).toHaveBeenCalledWith('p-1', 'e-1');
      });
      fireEvent.click(berndP2);
      await waitFor(() => {
        expect(assignProjectMock).toHaveBeenCalledWith('p-2', 'e-2');
      });
    },
  );

  it('flags overbooked plans in red and shows IST-only without a plan', async () => {
    const { AdminProjectsPage } = await import('./AdminProjectsPage');
    renderWithProviders(<AdminProjectsPage />);
    await waitFor(() => {
      expect(screen.getByText('Website Relaunch')).toBeDefined();
    });
    // PRJ-001: 50 h IST vs 40 h PLAN → overbooked marker.
    expect(screen.getByText('Überbucht')).toBeDefined();
    // PRJ-002 has no plan → IST-only text.
    expect(screen.getByText(/kein PLAN definiert/i)).toBeDefined();
  });

  it('sends planHours when creating a project', async () => {
    const { AdminProjectsPage } = await import('./AdminProjectsPage');
    renderWithProviders(<AdminProjectsPage />);
    await waitFor(() => {
      expect(screen.getByText('Website Relaunch')).toBeDefined();
    });

    fireEvent.click(screen.getByRole('button', { name: /Neues Projekt/i }));
    fireEvent.change(await screen.findByLabelText('Code'), {
      target: { value: 'PRJ-003' },
    });
    fireEvent.change(screen.getByLabelText('Name'), {
      target: { value: 'Drittes Projekt' },
    });
    fireEvent.change(screen.getByLabelText(/PLAN-Zeit/i), {
      target: { value: '99,5' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Speichern$/ }));

    await waitFor(() => {
      expect(createProjectMock).toHaveBeenCalledWith(
        expect.objectContaining({ code: 'PRJ-003', planHours: 99.5 }),
      );
    });
  });

  it('filters cards by code or name without changing the assignment matrix', async () => {
    const { AdminProjectsPage } = await import('./AdminProjectsPage');
    renderWithProviders(<AdminProjectsPage />);
    const input = screen.getByRole('searchbox', {
      name: 'Projekt nach Code oder Name suchen',
    });
    await screen.findByText('Website Relaunch');
    fireEvent.change(input, { target: { value: '  prj-002 ' } });
    expect(screen.queryByText('Website Relaunch')).toBeNull();
    expect(screen.getByText('ERP-Einführung')).toBeDefined();
    expect(
      screen.getByRole('checkbox', { name: /Anna Müller.*PRJ-001/ }),
    ).toBeDefined();
    fireEvent.change(input, { target: { value: 'relaunch' } });
    expect(screen.getByText('Website Relaunch')).toBeDefined();
    expect(screen.queryByText('ERP-Einführung')).toBeNull();
  });

  it('opens the project report directly with a local, inclusive date range', async () => {
    const { AdminProjectsPage } = await import('./AdminProjectsPage');
    renderWithProviders(<AdminProjectsPage />, {
      initialPath:
        '/admin/projects#report=PRJ-001&from=2026-07-01&to=2026-07-04',
    });
    const dialog = within(await screen.findByRole('dialog'));
    await dialog.findByRole('table');
    expect(projectReportMock).toHaveBeenCalledExactlyOnceWith(
      'p-1',
      new Date(2026, 6, 1).toISOString(),
      new Date(2026, 6, 4, 23, 59, 59, 999).toISOString(),
    );
    fireEvent.click(dialog.getByRole('button', { name: 'Schließen' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it.each(['PRJ-999', 'p-1'])(
    'does not fetch an unknown project code %s from a link',
    async (code) => {
      const { AdminProjectsPage } = await import('./AdminProjectsPage');
      renderWithProviders(<AdminProjectsPage />, {
        initialPath: '/admin/projects#report=' + code,
      });
      await screen.findByText('Website Relaunch');
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(projectReportMock).not.toHaveBeenCalled();
    },
  );

  it('never loads a linked report for an employee without project access', async () => {
    role = 'Employee';
    const { AdminProjectsPage } = await import('./AdminProjectsPage');
    renderWithProviders(<AdminProjectsPage />, {
      initialPath: '/admin/projects#report=PRJ-001',
    });
    expect(screen.getByRole('alert')).toBeDefined();
    expect(projectReportMock).not.toHaveBeenCalled();
  });

  it.each(['from=2026-02-31', 'to=bad', 'from=2026-07-05&to=2026-07-04'])(
    'does not fall back to an unfiltered report for an invalid range (%s)',
    async (range) => {
      const { AdminProjectsPage } = await import('./AdminProjectsPage');
      renderWithProviders(<AdminProjectsPage />, {
        initialPath: '/admin/projects#report=PRJ-001&' + range,
      });
      const dialog = within(await screen.findByRole('dialog'));
      expect(dialog.getByRole('alert').textContent).toContain(
        'gültigen Zeitraum',
      );
      expect(projectReportMock).not.toHaveBeenCalled();
      expect(
        (dialog.getByRole('button', { name: /CSV/ }) as HTMLButtonElement)
          .disabled,
      ).toBe(true);
    },
  );

  it('does not confuse an unavailable report with a valid empty result', async () => {
    projectReportMock.mockRejectedValueOnce(new Error('offline'));
    const { AdminProjectsPage } = await import('./AdminProjectsPage');
    renderWithProviders(<AdminProjectsPage />, {
      initialPath: '/admin/projects#report=PRJ-001',
    });
    const dialog = within(await screen.findByRole('dialog'));
    expect((await dialog.findByRole('alert')).textContent).toContain(
      'nicht geladen',
    );
    expect(dialog.queryByText(/Keine Buchungen/)).toBeNull();
  });

  it('shows catalog and legacy activity labels in the existing customer report column', async () => {
    const { AdminProjectsPage } = await import('./AdminProjectsPage');
    renderWithProviders(<AdminProjectsPage />);
    await waitFor(() => {
      expect(screen.getByText('Website Relaunch')).toBeDefined();
    });

    fireEvent.click(screen.getAllByRole('button', { name: /Auswertung/i })[0]);
    const dialog = await screen.findByRole('dialog');
    const table = within(await within(dialog).findByRole('table'));
    expect(projectReportMock).toHaveBeenCalledWith('p-1', undefined, undefined);
    expect(table.getAllByRole('columnheader')).toHaveLength(5);
    expect(
      table.getByRole('columnheader', { name: 'Tätigkeit' }),
    ).toBeDefined();
    for (const { activity } of CUSTOMER_REPORT.rows) {
      expect(table.getByRole('cell', { name: activity })).toBeDefined();
    }
    expect(table.getByRole('cell', { name: '5,5 h' })).toBeDefined();
  });

  it.each(['Manager', 'HRAdmin'])(
    'loads only the opened project catalog for %s and identifies inactive and booked activities',
    async (actorRole) => {
      role = actorRole;
      projectActivitiesMock.mockImplementation(async (projectId) =>
        projectId === 'p-1' ? [BOOKED, UNUSED] : [],
      );
      const { AdminProjectsPage } = await import('./AdminProjectsPage');
      renderWithProviders(<AdminProjectsPage />);
      await screen.findByText('Website Relaunch');
      expect(projectActivitiesMock).not.toHaveBeenCalled();

      const { trigger, dialog } = await openCatalog();
      const [firstRow, secondRow] = await dialog.findAllByRole('listitem');
      expect(within(firstRow).getByText('Sortieren')).toBeDefined();
      expect(within(firstRow).getByText('Aktiv')).toBeDefined();
      expect(
        within(firstRow).getByText(/kann nicht gelöscht werden/),
      ).toBeDefined();
      expect(
        dialog.queryByRole('button', { name: 'Sortieren löschen' }),
      ).toBeNull();
      expect(within(secondRow).getByText('Inaktiv')).toBeDefined();
      expect(
        dialog.getByRole('button', { name: 'Packen löschen' }),
      ).toBeDefined();
      expect(projectActivitiesMock.mock.calls).toEqual([['p-1']]);

      fireEvent.click(dialog.getByRole('button', { name: 'Schließen' }));
      await waitFor(() => expect(document.activeElement).toBe(trigger));
      const { dialog: other } = await openCatalog('PRJ-002');
      expect(
        await other.findByText('Noch keine Tätigkeiten angelegt.'),
      ).toBeDefined();
      expect(other.queryByText('Sortieren')).toBeNull();
      expect(projectActivitiesMock.mock.calls).toEqual([['p-1'], ['p-2']]);
    },
  );

  it('blocks new activities for an inactive service order and unlocks after removal', async () => {
    const project = PROJECTS[0];
    const inactiveOrder = { ...project.serviceOrders[0], isActive: false };
    projectsMock
      .mockResolvedValueOnce([{ ...project, serviceOrders: [inactiveOrder] }])
      .mockResolvedValue([{ ...project, serviceOrders: [] }]);
    const { AdminProjectsPage } = await import('./AdminProjectsPage');
    renderWithProviders(<AdminProjectsPage />);

    const { dialog } = await openCatalog();
    const add = await dialog.findByRole('button', {
      name: 'Tätigkeit hinzufügen',
    });
    expect(add).toHaveProperty('disabled', true);
    expect(
      dialog.getByText(
        'Neue Tätigkeiten sind erst möglich, wenn alle Service-Aufträge gelöscht sind.',
      ),
    ).toBeDefined();
    fireEvent.click(add);
    expect(createActivityMock).not.toHaveBeenCalled();
    fireEvent.click(dialog.getByRole('button', { name: 'Schließen' }));

    const order = screen.getByText('Konzeption').closest('li');
    if (!order) throw new Error('Expected the existing service-order row');
    fireEvent.click(within(order).getByRole('button', { name: 'Löschen' }));
    await waitFor(() => expect(screen.queryByText('Konzeption')).toBeNull());
    expect(deleteServiceOrderMock).toHaveBeenCalledWith('p-1', 'so-1');

    const reopened = (await openCatalog()).dialog;
    fireEvent.change(await reopened.findByLabelText('Name der Tätigkeit'), {
      target: { value: 'Planen' },
    });
    expect(
      reopened.getByRole('button', { name: 'Tätigkeit hinzufügen' }),
    ).toHaveProperty('disabled', false);
  });

  it('blocks new service orders for an inactive activity and unlocks after removal', async () => {
    const project = PROJECTS[0];
    projectsMock
      .mockResolvedValueOnce([{ ...project, activityCount: 1 }])
      .mockResolvedValue([{ ...project, activityCount: 0 }]);
    projectActivitiesMock.mockResolvedValueOnce([UNUSED]).mockResolvedValue([]);
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const { AdminProjectsPage } = await import('./AdminProjectsPage');
    renderWithProviders(<AdminProjectsPage />);

    const add = await screen.findByRole('button', { name: 'Hinzufügen' });
    expect(add).toHaveProperty('disabled', true);
    expect(
      screen.getByText(
        'Neue Service-Aufträge sind erst möglich, wenn alle Tätigkeiten gelöscht sind.',
      ),
    ).toBeDefined();
    fireEvent.click(add);
    expect(createServiceOrderMock).not.toHaveBeenCalled();
    const order = screen.getByText('Konzeption').closest('li');
    if (!order) throw new Error('Expected the existing service-order row');
    expect(
      within(order).getByRole('button', { name: 'Bearbeiten' }),
    ).toHaveProperty('disabled', false);

    const { dialog } = await openCatalog();
    fireEvent.click(
      await dialog.findByRole('button', { name: 'Packen löschen' }),
    );
    await dialog.findByText('Tätigkeit gelöscht.');
    expect(deleteActivityMock).toHaveBeenCalledWith('p-1', 'a-2');
    fireEvent.click(dialog.getByRole('button', { name: 'Schließen' }));

    await waitFor(() =>
      expect(
        screen.queryByText(
          'Neue Service-Aufträge sind erst möglich, wenn alle Tätigkeiten gelöscht sind.',
        ),
      ).toBeNull(),
    );
    fireEvent.change(screen.getByLabelText('Auftragsnr.'), {
      target: { value: 'SA-002' },
    });
    fireEvent.change(screen.getByLabelText('Titel'), {
      target: { value: 'Umsetzung' },
    });
    expect(add).toHaveProperty('disabled', false);
  });

  it('refreshes service orders after a stale activity creation conflict', async () => {
    const project = PROJECTS[0];
    projectsMock
      .mockResolvedValueOnce([{ ...project, serviceOrders: [] }])
      .mockResolvedValue([project]);
    createActivityMock.mockRejectedValue(
      new ApiError(409, 'Order conflict', 'PROJECT_HAS_SERVICE_ORDERS'),
    );
    const { AdminProjectsPage } = await import('./AdminProjectsPage');
    renderWithProviders(<AdminProjectsPage />);

    const { dialog } = await openCatalog();
    const input = await dialog.findByLabelText('Name der Tätigkeit');
    fireEvent.change(input, { target: { value: 'Planen' } });
    const add = dialog.getByRole('button', { name: 'Tätigkeit hinzufügen' });
    fireEvent.click(add);
    await dialog.findByText(
      'Neue Tätigkeiten sind erst möglich, wenn alle Service-Aufträge gelöscht sind.',
    );
    expect(add).toHaveProperty('disabled', true);
    expect(input).toHaveProperty('value', 'Planen');
    expect(projectsMock).toHaveBeenCalledTimes(2);
  });

  it('refreshes the activity count after a stale order creation conflict', async () => {
    const project = PROJECTS[1];
    projectsMock
      .mockResolvedValueOnce([project])
      .mockResolvedValue([{ ...project, activityCount: 1 }]);
    createServiceOrderMock.mockRejectedValue(
      new ApiError(409, 'Activity conflict', 'PROJECT_HAS_ACTIVITIES'),
    );
    const { AdminProjectsPage } = await import('./AdminProjectsPage');
    renderWithProviders(<AdminProjectsPage />);

    const orderNo = await screen.findByLabelText('Auftragsnr.');
    fireEvent.change(orderNo, { target: { value: 'SA-001' } });
    fireEvent.change(screen.getByLabelText('Titel'), {
      target: { value: 'Umsetzung' },
    });
    const add = screen.getByRole('button', { name: 'Hinzufügen' });
    fireEvent.click(add);
    await screen.findByText(
      'Neue Service-Aufträge sind erst möglich, wenn alle Tätigkeiten gelöscht sind.',
    );
    expect(add).toHaveProperty('disabled', true);
    expect(orderNo).toHaveProperty('value', 'SA-001');
    expect(projectsMock).toHaveBeenCalledTimes(2);
  });

  it('creates a trimmed activity through the form and refreshes the list', async () => {
    const created = {
      ...UNUSED,
      projectId: 'p-2',
      name: 'Pflügen',
      isActive: true,
    };
    projectActivitiesMock
      .mockResolvedValueOnce([])
      .mockResolvedValue([created]);
    createActivityMock.mockResolvedValue(created);
    const { AdminProjectsPage } = await import('./AdminProjectsPage');
    renderWithProviders(<AdminProjectsPage />);
    const { dialog } = await openCatalog('PRJ-002');
    const input = await dialog.findByLabelText('Name der Tätigkeit');
    const submit = dialog.getByRole('button', { name: 'Tätigkeit hinzufügen' });
    fireEvent.change(input, { target: { value: '   ' } });
    expect(submit).toHaveProperty('disabled', true);
    fireEvent.change(input, { target: { value: '  Pflügen  ' } });
    const form = submit.closest('form');
    if (!form) throw new Error('Activity input must belong to a form');
    fireEvent.submit(form);

    expect(await dialog.findByText('Pflügen')).toBeDefined();
    expect(createActivityMock).toHaveBeenCalledWith('p-2', { name: 'Pflügen' });
    expect(await dialog.findByText('Tätigkeit gespeichert.')).toBeDefined();
    expect(input).toHaveProperty('value', '');
  });

  it('renames a booked activity and changes activation in both directions without resetting other fields', async () => {
    const renamed = { ...BOOKED, name: 'Vorsortieren' };
    const deactivated = { ...renamed, isActive: false };
    projectActivitiesMock
      .mockResolvedValueOnce([BOOKED])
      .mockResolvedValueOnce([renamed])
      .mockResolvedValueOnce([deactivated])
      .mockResolvedValue([renamed]);
    updateActivityMock.mockResolvedValue(renamed);
    const { AdminProjectsPage } = await import('./AdminProjectsPage');
    renderWithProviders(<AdminProjectsPage />);
    const { dialog } = await openCatalog();

    fireEvent.click(
      await dialog.findByRole('button', { name: 'Sortieren umbenennen' }),
    );
    const input = dialog.getByLabelText('Name der Tätigkeit');
    expect(document.activeElement).toBe(input);
    expect(input).toHaveProperty('value', 'Sortieren');
    fireEvent.change(input, { target: { value: 'Vorsortieren' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Speichern' }));
    const deactivate = await dialog.findByRole('button', {
      name: 'Vorsortieren deaktivieren',
    });
    await waitFor(() => expect(deactivate).toHaveProperty('disabled', false));
    fireEvent.click(deactivate);
    const activate = await dialog.findByRole('button', {
      name: 'Vorsortieren aktivieren',
    });
    await waitFor(() => expect(activate).toHaveProperty('disabled', false));
    expect(dialog.getByText('Inaktiv')).toBeDefined();
    expect(
      dialog.queryByRole('button', { name: 'Vorsortieren löschen' }),
    ).toBeNull();
    fireEvent.click(activate);
    expect(await dialog.findByText('Aktiv')).toBeDefined();

    expect(updateActivityMock.mock.calls).toEqual([
      ['p-1', 'a-1', { name: 'Vorsortieren' }],
      ['p-1', 'a-1', { name: 'Vorsortieren', isActive: false }],
      ['p-1', 'a-1', { name: 'Vorsortieren', isActive: true }],
    ]);
  });

  it('deletes an unused activity only after confirmation', async () => {
    const confirm = vi
      .spyOn(window, 'confirm')
      .mockReturnValueOnce(false)
      .mockReturnValue(true);
    projectActivitiesMock.mockResolvedValueOnce([UNUSED]).mockResolvedValue([]);
    deleteActivityMock.mockResolvedValue(undefined);
    const { AdminProjectsPage } = await import('./AdminProjectsPage');
    renderWithProviders(<AdminProjectsPage />);
    const { dialog } = await openCatalog();
    const remove = await dialog.findByRole('button', {
      name: 'Packen löschen',
    });
    fireEvent.click(remove);
    expect(deleteActivityMock).not.toHaveBeenCalled();
    expect(confirm).toHaveBeenCalledWith('„Packen“ dauerhaft löschen?');
    fireEvent.click(remove);
    expect(await dialog.findByText('Tätigkeit gelöscht.')).toBeDefined();
    expect(dialog.queryByText('Packen')).toBeNull();
    expect(deleteActivityMock).toHaveBeenCalledExactlyOnceWith('p-1', 'a-2');
  });

  it('surfaces a duplicate conflict without losing the entered name', async () => {
    createActivityMock.mockRejectedValue(
      new ApiError(409, 'Duplicate activity'),
    );
    const { AdminProjectsPage } = await import('./AdminProjectsPage');
    renderWithProviders(<AdminProjectsPage />);
    const { dialog } = await openCatalog('PRJ-002');
    const input = await dialog.findByLabelText('Name der Tätigkeit');
    fireEvent.change(input, { target: { value: 'Sortieren' } });
    fireEvent.click(
      dialog.getByRole('button', { name: 'Tätigkeit hinzufügen' }),
    );
    expect((await dialog.findByRole('alert')).textContent).toMatch(
      /bereits eine Tätigkeit/,
    );
    expect(input).toHaveProperty('value', 'Sortieren');
  });

  it('refreshes delete eligibility on a conflict from a new booking', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const newlyBooked = { ...UNUSED, isActive: true, hasBookings: true };
    projectActivitiesMock
      .mockResolvedValueOnce([{ ...UNUSED, isActive: true }])
      .mockResolvedValue([newlyBooked]);
    deleteActivityMock.mockRejectedValue(
      new ApiError(409, 'Booking reference'),
    );
    const { AdminProjectsPage } = await import('./AdminProjectsPage');
    renderWithProviders(<AdminProjectsPage />);
    const { dialog } = await openCatalog();
    fireEvent.click(
      await dialog.findByRole('button', { name: 'Packen löschen' }),
    );
    expect((await dialog.findByRole('alert')).textContent).toMatch(
      /Deaktiviere sie stattdessen/,
    );
    await waitFor(() =>
      expect(
        dialog.queryByRole('button', { name: 'Packen löschen' }),
      ).toBeNull(),
    );
    expect(
      dialog.getByRole('button', { name: 'Packen deaktivieren' }),
    ).toBeDefined();
  });

  it('shows an English load error with a retry that loads the catalog', async () => {
    vi.spyOn(window, 'localStorage', 'get').mockReturnValue({
      getItem: () => 'en',
      setItem: vi.fn(),
    } as unknown as Storage);
    projectActivitiesMock
      .mockRejectedValueOnce(new Error('Offline'))
      .mockResolvedValue([BOOKED]);
    const { AdminProjectsPage } = await import('./AdminProjectsPage');
    renderWithProviders(<AdminProjectsPage />);
    const { dialog } = await openCatalog('PRJ-001', 'Activities');
    expect((await dialog.findByRole('alert')).textContent).toContain(
      'The activity catalog could not be loaded.',
    );
    fireEvent.click(dialog.getByRole('button', { name: 'Reload activities' }));
    expect(
      await dialog.findByText('Has time entries and cannot be deleted.'),
    ).toBeDefined();
    expect(dialog.getByLabelText('Activity name')).toBeDefined();
  });
});

describe('project report CSV locales', () => {
  it.each([
    {
      languageTag: 'en-GB',
      lines: [
        'Date,Employee,Service order,hours,Activity',
        '2026-07-01,Anna Müller,,4.00,"Sortieren, prüfen; ""Süd"""',
        '2026-07-01,Anna Müller,SA-001 Konzeption,1.50,Wireframes erstellt',
        'Total,,,5.50,',
      ],
    },
    {
      languageTag: 'de-DE',
      lines: [
        'Datum;Mitarbeiter:in;Service-Auftrag;Stunden;Tätigkeit',
        '2026-07-01;Anna Müller;;"4,00";"Sortieren, prüfen; ""Süd"""',
        '2026-07-01;Anna Müller;SA-001 Konzeption;"1,50";Wireframes erstellt',
        'Gesamt;;;"5,50";',
      ],
    },
  ])(
    'exports catalog and legacy labels with $languageTag escaping, hours and totals',
    async ({ languageTag, lines }) => {
      const { reportToCsv } = await import('./AdminProjectsPage');
      const { catalogs } = await import('../app/i18n');
      const catalog = languageTag.startsWith('de') ? catalogs.de : catalogs.en;
      const csv = reportToCsv(
        CUSTOMER_REPORT,
        languageTag,
        (key) => catalog[key],
      );
      expect(csv).toBe('\uFEFF' + lines.join('\r\n'));
    },
  );
});
