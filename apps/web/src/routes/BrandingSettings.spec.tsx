import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { renderWithProviders } from '../test-utils';
import { BrandingProvider, BrandLinks, defaultBranding } from '../app/branding';
import { BrandMark } from '../app/BrandMark';
import { BrandingSettings } from './BrandingSettings';

afterEach(() => vi.unstubAllGlobals());
it('keeps the public demo preview local even when the form is submitted', () => {
  vi.stubGlobal('__OPENClockwork_CONFIG__', { demoMode: true });
  const send = vi.fn();
  vi.stubGlobal('fetch', send);
  renderWithProviders(<BrandingSettings />);
  const name = screen.getByLabelText('Anzeigename');
  fireEvent.change(name, { target: { value: 'Demo-Werkstatt' } });
  expect(screen.getByText('Demo-Werkstatt')).toBeDefined();
  expect(screen.getByText(/nur du die Vorschau/)).toBeDefined();
  expect(
    screen.queryByRole('button', { name: 'Firmenauftritt speichern' }),
  ).toBeNull();
  fireEvent.submit(name.closest('form')!);
  expect(send).not.toHaveBeenCalled();
});
it('previews without publishing, applies branding and restores defaults with attribution', async () => {
  const send = vi.fn(async (_url: unknown, init?: RequestInit) => {
    const data = init?.body ? JSON.parse(String(init.body)) : null;
    return new Response(
      JSON.stringify(
        data
          ? {
              ...defaultBranding,
              revision: data.revision + 1,
              name: data.name || null,
              accent: data.accent || null,
              supportUrl: data.supportUrl || null,
            }
          : defaultBranding,
      ),
      { headers: { 'content-type': 'application/json' } },
    );
  });
  vi.stubGlobal('fetch', send);
  renderWithProviders(
    <BrandingProvider>
      <BrandMark />
      <BrandLinks />
      <BrandingSettings />
    </BrandingProvider>,
  );
  await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
  fireEvent.change(screen.getByLabelText('Anzeigename'), {
    target: { value: 'Fleet Demo' },
  });
  fireEvent.change(screen.getByLabelText(/Supportlink/), {
    target: { value: 'https://example.test/help' },
  });
  fireEvent.click(screen.getByLabelText('Eigene Farbe verwenden'));
  expect(document.title).toBe('OpenClockwork');
  fireEvent.click(
    screen.getByRole('button', { name: 'Firmenauftritt speichern' }),
  );
  await waitFor(() => expect(document.title).toBe('Fleet Demo'));
  expect(
    screen
      .getByRole('link', { name: 'Betreiber kontaktieren' })
      .getAttribute('href'),
  ).toBe('https://example.test/help');
  expect(document.documentElement.style.getPropertyValue('--primary')).not.toBe(
    '',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Standardwerte laden' }));
  fireEvent.click(
    screen.getByRole('button', { name: 'Firmenauftritt speichern' }),
  );
  await waitFor(() => expect(document.title).toBe('OpenClockwork'));
  expect(
    screen.queryByRole('link', { name: 'Betreiber kontaktieren' }),
  ).toBeNull();
  expect(document.documentElement.style.getPropertyValue('--primary')).toBe('');
  fireEvent.click(screen.getByRole('button', { name: 'Über & Lizenz' }));
  expect(screen.getByRole('link', { name: 'Apache-2.0' })).toBeDefined();
  expect(screen.getByRole('link', { name: 'NOTICE' })).toBeDefined();
});
