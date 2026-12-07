import { fireEvent, screen } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../test-utils';
import { EmployeeAdministrationDesktopNotice } from './EmployeeAdministrationDesktopNotice';

const clipboardDescriptor = Object.getOwnPropertyDescriptor(
  navigator,
  'clipboard',
);

function setClipboard(writeText?: Clipboard['writeText']) {
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: writeText ? { writeText } : undefined,
  });
}

afterEach(() => {
  if (clipboardDescriptor) {
    Object.defineProperty(navigator, 'clipboard', clipboardDescriptor);
  } else {
    Reflect.deleteProperty(navigator, 'clipboard');
  }
});

it.each([
  '/admin/employees',
  '/admin/employees/new',
  '/admin/employees/employee-1',
])('copies the exact path without query or fragment for %s', async (path) => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  setClipboard(writeText);
  renderWithProviders(<EmployeeAdministrationDesktopNotice />, {
    initialPath: `${path}?parameter=example#test`,
  });

  fireEvent.click(screen.getByRole('button', { name: 'Link kopieren' }));

  await screen.findByText('Link kopiert.');
  expect(writeText).toHaveBeenCalledWith(`${window.location.origin}${path}`);
});

it.each(['denied', 'unavailable'])(
  'provides a selectable link when clipboard access is %s',
  async (clipboardAccess) => {
    setClipboard(
      clipboardAccess === 'denied'
        ? vi.fn().mockRejectedValue(new Error('Clipboard access denied'))
        : undefined,
    );
    const path = '/admin/employees/employee-1';
    const url = `${window.location.origin}${path}`;
    renderWithProviders(<EmployeeAdministrationDesktopNotice />, {
      initialPath: `${path}?parameter=example#test`,
    });

    fireEvent.click(screen.getByRole('button', { name: 'Link kopieren' }));

    const field = await screen.findByRole('textbox', {
      name: 'Link zur Mitarbeiterverwaltung',
    });
    expect(field).toHaveProperty('value', url);
    expect(field).toHaveProperty('readOnly', true);
    expect(screen.getByRole('status').textContent).toBe(
      'Markiere den Link, um ihn manuell zu kopieren.',
    );
    field.focus();
    expect(document.activeElement).toBe(field);
    expect(field).toHaveProperty('selectionStart', 0);
    expect(field).toHaveProperty('selectionEnd', url.length);
  },
);

it('provides a real link to the dashboard', async () => {
  renderWithProviders(
    <Routes>
      <Route
        path="/admin/employees"
        element={<EmployeeAdministrationDesktopNotice />}
      />
      <Route path="/" element={<h1>Dashboard</h1>} />
    </Routes>,
    { initialPath: '/admin/employees' },
  );

  const dashboard = screen.getByRole('link', { name: 'Zum Dashboard' });
  expect(dashboard.getAttribute('href')).toBe('/');
  fireEvent.click(dashboard);

  await screen.findByRole('heading', { name: 'Dashboard' });
});
