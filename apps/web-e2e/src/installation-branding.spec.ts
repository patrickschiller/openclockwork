import { expect, test } from '@playwright/test';

test('home-screen installers receive current branding before React starts', async ({
  request,
}) => {
  test.skip(
    !process.env.BASE_URL,
    'Requires the built web container with nginx',
  );
  for (const [url, manifest, apiManifest, start] of [
    ['/login', '/manifest.webmanifest', 'app.webmanifest', '/'],
    ['/kiosk', '/kiosk.webmanifest', 'kiosk.webmanifest', '/kiosk'],
  ]) {
    const shell = await request.get(url);
    expect(shell.ok()).toBe(true);
    expect(await shell.text()).toContain(
      'rel="manifest" href="' + manifest + '"',
    );

    const response = await request.get(manifest);
    expect(response.headers()['content-type']).toContain(
      'application/manifest+json',
    );
    const current = await request.get(
      '/api/installation/branding/' + apiManifest,
    );
    expect(current.ok()).toBe(true);
    const identity = await response.json();
    expect(identity).toEqual(await current.json());
    expect(identity.start_url).toBe(start);
  }

  const touch = await request.get('/apple-touch-icon.png');
  expect(touch.ok()).toBe(true);
  expect(touch.headers()['content-type']).toContain('image/png');
  const branding = await request.get('/api/installation/branding');
  if ((await branding.json()).hasLogo) {
    const icon = await request.get('/api/installation/branding/icon/192');
    expect(await touch.body()).toEqual(await icon.body());
  }

  const worker = await request.get('/sw.js');
  expect(worker.headers()['content-type']).toContain('javascript');
  expect(await worker.text()).not.toMatch(
    /(?:manifest|kiosk)\.webmanifest|apple-touch-icon\.png/,
  );
});

test.describe('Desktop and home-screen icon discovery', () => {
  test.use({ javaScriptEnabled: false });

  test('exposes matching PNGs without JavaScript and keeps install icons out of the app cache', async ({
    page,
    request,
  }) => {
    const current = await request.get(
      '/api/installation/branding/app.webmanifest',
    );
    expect(current.ok()).toBe(true);
    const { icons } = (await current.json()) as {
      icons: { sizes: string; src: string }[];
    };
    for (const route of ['/login', '/kiosk']) {
      await page.goto(route);
      const links = page.locator('link[rel~="icon"]');
      await expect(links).toHaveCount(2);
      for (const size of ['192x192', '512x512']) {
        const link = links.and(page.locator('[sizes="' + size + '"]'));
        await expect(link).toHaveAttribute('type', 'image/png');
        const href = '/pwa-' + size.split('x')[0] + '.png?brand';
        await expect(link).toHaveAttribute('href', href);
        const source = icons.find((icon) => icon.sizes === size)?.src;
        expect(source).toBeTruthy();
        const icon = await request.get(href);
        expect(icon.headers()['content-type']).toContain('image/png');
        expect(icon.headers()['cache-control']).toContain('no-cache');
        expect(icon.headers()['cache-control']).not.toContain('immutable');
        expect(await icon.body()).toEqual(
          await (await request.get(source ?? '')).body(),
        );
      }
    }
    const worker = await request.get('/sw.js');
    expect(await worker.text()).not.toMatch(
      /favicon\.ico|icon\.svg|pwa-(192|512)\.png/,
    );
  });
});
