import { fireEvent, screen, within } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EmployeeDto } from '../api/client';
import { renderWithProviders } from '../test-utils';
import { AdminEmployeesPage } from './AdminEmployeesPage';
import { EmployeeDirectoryLayout } from './employee-directory-navigation';

const { employees } = vi.hoisted(() => ({ employees: vi.fn() }));
vi.mock('../api/client', () => ({ api: { employees } }));

const roster = [
  {
    id: 'morgan-example',
    firstName: 'Morgan',
    lastName: 'Example',
    personalNo: '1001',
    email: 'morgan@example.test',
    isActive: true,
    role: 'HRAdmin',
  },
  {
    id: 'alex-example',
    firstName: 'Alex',
    lastName: 'Example',
    personalNo: '1002',
    email: 'alex@example.test',
    isActive: true,
    role: 'Employee',
  },
  {
    id: 'sam-albert',
    firstName: 'Sam',
    lastName: 'Albert',
    personalNo: '1004',
    email: 'sam@albert.test',
    isActive: true,
    role: 'Manager',
  },
  {
    id: 'taylor-example',
    firstName: 'Taylor',
    lastName: 'Example',
    personalNo: '1003',
    email: 'taylor@example.test',
    isActive: false,
    role: 'Employee',
  },
] satisfies Pick<
  EmployeeDto,
  'id' | 'firstName' | 'lastName' | 'personalNo' | 'email' | 'role' | 'isActive'
>[];

function renderDirectory() {
  return renderWithProviders(
    <Routes>
      <Route path="admin/employees" element={<EmployeeDirectoryLayout />}>
        <Route index element={<AdminEmployeesPage />} />
      </Route>
    </Routes>,
    { initialPath: '/admin/employees' },
  );
}

function directoryLinks() {
  return within(screen.getByRole('table', { name: 'Mitarbeiter' }))
    .getAllByRole('link')
    .map((link) => link.textContent);
}

function searchField() {
  return screen.getByRole('searchbox', {
    name: 'Name, Personalnummer oder E-Mail',
  });
}

function statusFilter() {
  return screen.getByRole('combobox', { name: 'Kontostatus' });
}

beforeEach(() => {
  employees
    .mockReset()
    .mockImplementation(async (includeInactive: boolean) =>
      includeInactive ? roster : roster.filter((employee) => employee.isActive),
    );
});

describe('AdminEmployeesPage', () => {
  it('initially lists active employees by last name and then first name', async () => {
    renderDirectory();
    await screen.findByText('3 Treffer');

    expect(employees).toHaveBeenCalledWith(false);
    expect(statusFilter()).toHaveProperty('value', 'active');
    expect(directoryLinks()).toEqual([
      'Albert, Sam',
      'Example, Alex',
      'Example, Morgan',
    ]);
    expect(
      screen.getAllByRole('columnheader').map((header) => header.textContent),
    ).toEqual(['Name', 'Rolle', 'Kontostatus']);
    expect(
      screen
        .getByRole('link', { name: 'Neuer Mitarbeiter' })
        .getAttribute('href'),
    ).toBe('/admin/employees/new');
    const row = within(screen.getByRole('row', { name: /Albert, Sam/ }));
    expect(row.getByText('Personal-Nr 1004')).toBeDefined();
    expect(row.getByText('Vorgesetzte:r')).toBeDefined();
    expect(row.getByText('Aktiv')).toBeDefined();
  });

  it.each([
    'Alex Example',
    'EXAMPLE ALEX',
    'Example, Alex',
    '1002',
    'ALEX@EXAMPLE.TEST',
  ])('finds an employee with %s and reports one result', async (term) => {
    renderDirectory();
    await screen.findByText('3 Treffer');
    fireEvent.change(searchField(), { target: { value: term } });

    expect(directoryLinks()).toEqual(['Example, Alex']);
    expect(screen.getByRole('status').textContent).toBe('1 Treffer');
  });

  it('filters the roster by account status and search together', async () => {
    renderDirectory();
    await screen.findByText('3 Treffer');
    fireEvent.change(searchField(), { target: { value: 'Example' } });
    expect(screen.getByRole('status').textContent).toBe('2 Treffer');

    fireEvent.change(statusFilter(), { target: { value: 'inactive' } });
    await screen.findByText('1 Treffer');
    expect(employees).toHaveBeenCalledWith(true);
    expect(directoryLinks()).toEqual(['Example, Taylor']);
    expect(
      within(screen.getByRole('table')).getByText('Inaktiv'),
    ).toBeDefined();

    fireEvent.change(statusFilter(), { target: { value: 'all' } });
    expect(directoryLinks()).toEqual([
      'Example, Alex',
      'Example, Morgan',
      'Example, Taylor',
    ]);
    expect(screen.getByRole('status').textContent).toBe('3 Treffer');
  });

  it('shows and resets a completed search with no matching accounts', async () => {
    renderDirectory();
    await screen.findByText('3 Treffer');
    fireEvent.change(searchField(), { target: { value: ', ,' } });
    expect(screen.getByRole('status').textContent).toBe('0 Treffer');

    fireEvent.change(searchField(), { target: { value: '1002' } });
    fireEvent.change(statusFilter(), { target: { value: 'inactive' } });
    await screen.findByText('0 Treffer');
    expect(screen.queryByRole('table')).toBeNull();

    fireEvent.click(
      screen.getByRole('button', { name: 'Suche und Filter zurücksetzen' }),
    );
    expect(searchField()).toHaveProperty('value', '');
    expect(statusFilter()).toHaveProperty('value', 'active');
    expect(document.activeElement).toBe(searchField());
    expect(await screen.findByText('3 Treffer')).toBeDefined();
  });

  it('shows a loading state without a result count until the roster loads', () => {
    employees.mockReturnValue(new Promise(() => undefined));
    renderDirectory();
    expect(screen.getByRole('status').textContent).toBe('Lädt …');
    expect(screen.queryByText('0 Treffer')).toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('shows a load error instead of empty results and offers a retry', async () => {
    employees.mockRejectedValueOnce(new Error('Unavailable'));
    renderDirectory();
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(
      'Das Mitarbeiterverzeichnis konnte nicht geladen werden.',
    );
    expect(screen.queryByText('0 Treffer')).toBeNull();
    expect(screen.queryByRole('table')).toBeNull();

    fireEvent.click(
      within(alert).getByRole('button', { name: 'Erneut laden' }),
    );
    expect(await screen.findByText('3 Treffer')).toBeDefined();
    expect(employees).toHaveBeenCalledTimes(2);
  });
});
