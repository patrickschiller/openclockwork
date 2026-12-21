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
