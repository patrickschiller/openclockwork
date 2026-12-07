import { fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AppShell } from './AppShell';
import { BIRTHDAY_DISMISS_EVENT } from './BirthdayCelebration';

const authMock = vi.hoisted(() => ({
  birthdayGreeting: true,
  dismissBirthdayGreeting: vi.fn(),
}));

vi.mock('./auth', () => ({
  useAuth: () => ({
    user: {
      id: 'employee-1',
      email: 'employee@example.test',
      firstName: 'Employee',
      lastName: 'Example',
      role: 'Employee' as const,
      themePreference: 'System' as const,
    },
    logout: vi.fn(),
    patchUser: vi.fn(),
    birthdayGreeting: authMock.birthdayGreeting,
    dismissBirthdayGreeting: authMock.dismissBirthdayGreeting,
  }),
}));

vi.mock('./realtime', () => ({
  useRealtimeInvalidation: vi.fn(),
}));

vi.mock('./use-install-prompt', () => ({
  useInstallPrompt: () => ({
    available: false,
    prompt: vi.fn(),
    dismiss: vi.fn(),
  }),
}));

vi.mock('./ThemeToggle', () => ({
  ThemeToggle: () => null,
}));

const matchMediaMock = vi.fn();
function setReducedMotion(reduce: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: (query: string) => ({
      matches: query === '(prefers-reduced-motion: reduce)' && reduce,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }),
  });
}

import { renderWithProviders } from '../test-utils';

function renderShell() {
  return renderWithProviders(
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<div>Dashboard content</div>} />
      </Route>
    </Routes>,
  );
}

describe('BirthdayCelebration in the team shell', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    authMock.birthdayGreeting = true;
  });

  it('shows the localized banner and an interactive-pass-through firework overlay', () => {
    setReducedMotion(false);
    renderShell();

    const banner = screen.getByTestId('birthday-banner');
    expect(banner.textContent).toContain('Alles Gute zum Geburtstag!');
    expect(
      screen.getByRole('button', { name: 'Geburtstagsgruß schließen' }),
    ).toBeDefined();

    const canvas = screen.getByTestId('birthday-fireworks');
    expect(canvas.getAttribute('aria-hidden')).toBe('true');
    expect(canvas.classList.contains('pointer-events-none')).toBe(true);
    expect(canvas.classList.contains('fixed')).toBe(true);
    expect(canvas.classList.contains('inset-0')).toBe(true);
  });

  it('renders the banner without fireworks when reduced motion is preferred', () => {
    setReducedMotion(true);
    renderShell();

    expect(screen.getByTestId('birthday-banner')).toBeDefined();
    expect(screen.queryByTestId('birthday-fireworks')).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Geburtstagsgruß schließen' }),
    ).toBeDefined();
  });

  it('dismisses the celebration via the close button', () => {
    setReducedMotion(true);
    renderShell();

    fireEvent.click(
      screen.getByRole('button', { name: 'Geburtstagsgruß schließen' }),
    );

    expect(authMock.dismissBirthdayGreeting).toHaveBeenCalledTimes(1);
  });

  it('ends the overlay and announces dismissal when the firework finishes', async () => {
    setReducedMotion(false);
    const dismissEvent = vi.fn();
    window.addEventListener(BIRTHDAY_DISMISS_EVENT, dismissEvent);

    vi.useFakeTimers();
    try {
      renderShell();
      expect(screen.getByTestId('birthday-fireworks')).toBeDefined();

      await vi.advanceTimersByTimeAsync(6000);

      expect(dismissEvent).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
      window.removeEventListener(BIRTHDAY_DISMISS_EVENT, dismissEvent);
    }
  });
});
