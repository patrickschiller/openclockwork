// Run only with an already present 2.9.0 image. No pull or external site.
// Keep the original app shell, service worker and Web Storage on a single
// secure origin while the backend moves from compatibility to cookie mode.
import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { mkdir } from 'node:fs/promises';
import { hash } from 'argon2';

const released =
  'ghcr.io/patrickschiller/openclockwork-web@sha256:156495a12dffa9605663a0c3c5a815d6a5d8f4d64b71214c51c3b28655238b4f';
const deviceKey = 'openclockwork.terminalDeviceToken';
const employee = ['accessToken', 'refreshToken', 'user'].map(
  (k) => 'openclockwork.' + k,
);

async function assets(lab) {
  const dir = join(lab, 'old');
  await mkdir(dir);
  const docker = (...args) =>
    execFileSync('docker', args, { encoding: 'utf8' }).trim();
  assert.match(
    docker('context', 'inspect', '--format', '{{.Endpoints.docker.Host}}'),
    /^unix:\/\//,
  );
  assert.equal(
    docker(
      'image',
      'inspect',
      '--format',
      '{{index .Config.Labels "org.opencontainers.image.revision"}}',
      released,
    ),
    '917fd786ce1e407d5bddb830290c6badcde4c0e9',
  );
  const id = docker(
    'create',
    '--pull=never',
    '--network=none',
    '--platform=linux/amd64',
    released,
  );
  assert.match(id, /^[a-f0-9]{64}$/);
  try {
    docker('cp', id + ':/usr/share/nginx/html/.', dir);
  } finally {
    docker('rm', '-v', id);
  }
  return dir;
}

export async function transition(
  { lab, db, env },
  { start, serve, edge, chromium, http, email, password },
) {
  const old = await assets(lab);
  const probe = http.createServer();
  const port = await serve(probe);
  await new Promise((resolve) => probe.close(resolve));
  const host = await edge(lab, port, old);
  let stop, browser;
  try {
    const { origin } = host;
    Object.assign(env, { API_PORT: String(port), API_CORS_ORIGINS: origin });
    const activate = (...extra) =>
      execFileSync(
        process.execPath,
        [
          '--import',
          'tsx',
          'ops/security.ts',
          'activate',
          '--writers-stopped',
          ...extra,
        ],
        { env, stdio: 'pipe' },
      );
    activate('--empty-installation');
    await db.employee.create({
      data: {
        email,
        firstName: 'WorkerTest',
        lastName: 'CacheProbe',
        personalNo: 'sw01',
        role: 'HRAdmin',
        timeModel: 'Vollzeit',
        startDate: new Date(2024, 0, 1),
        weeklyHours: 40,
        annualLeaveDays: 30,
        passwordHash: await hash(password),
      },
    });
    stop = await start(env);
    browser = await chromium.launch({
      args: ['--ignore-certificate-errors-spki-list=' + host.pin],
    });
    const ctx = await browser.newContext({ locale: 'de-DE' });
    const page = await ctx.newPage();
    page.setDefaultTimeout(18000);
    await page.goto(origin);
    await page.locator('#email').fill(email);
    await page.locator('#password').fill(password);
    await page.locator('button[type=submit]').click();
    await page.getByRole('button', { name: 'Kontomenü öffnen' }).waitFor();
    await page.waitForFunction(
      (keys) =>
        navigator.serviceWorker.controller &&
        keys.every((k) => !!localStorage.getItem(k)),
      employee,
    );
    await page.evaluate(
      (k) => localStorage.setItem(k, 'pending-separate-test'),
      deviceKey,
    );
    await page.close();
    await stop();
    stop = undefined;
    env.OCW_BROWSER_ORIGIN = origin;
    activate('--restore-tested');
    assert.equal(await db.authSession.count({ where: { revokedAt: null } }), 0);
    stop = await start(env);
    host.useCurrentShell();
    const next = await ctx.newPage();
    next.setDefaultTimeout(18000);
    const writes = [],
      errors = [],
      seen = [];
    next.on('pageerror', (err) => errors.push(err.name));
    next.on('request', (req) => {
      const path = new URL(req.url()).pathname;
      if (
        path.startsWith('/api/') &&
        !['GET', 'HEAD', 'OPTIONS'].includes(req.method())
      ) {
        console.log('Non-read request during transition:', req.method(), path);
        writes.push(path);
      }
    });
    await next.exposeFunction('staleAccount', () => seen.push(true));
    await next.addInitScript(() => {
      let detected = false;
      const observer = new MutationObserver(() => {
        if (
          !detected &&
          (document.body?.innerText.includes('CacheProbe') ||
            document.querySelector('[aria-label="Kontomenü öffnen"]'))
        ) {
          detected = true;
          void window.staleAccount();
        }
      });
      observer.observe(document, { subtree: true, childList: true });
    });
    const res = await next.goto(origin);
    assert.ok(res.fromServiceWorker(), 'Must start under old worker');
    const wasOld = (await res.text()).includes('index-LXwTlZz3.js');
    assert.ok(wasOld, 'Expected the original pinned app shell');
    await next.waitForFunction(
      () => navigator.serviceWorker.controller !== null,
    );
    const notice = next.getByRole('button', {
      name: 'Aktualisieren und neu laden',
    });
    await notice.waitFor();
    assert.equal(await next.locator('#root').isVisible(), false);
    assert.ok(await notice.isEnabled());
    await next.evaluate(async () => {
      await (await navigator.serviceWorker.ready).update();
    });
    await next.waitForFunction(async () => {
      const keys = await caches.keys();
      for (const key of keys) {
        const reqs = await (await caches.open(key)).keys();
        if (
          reqs.some((r) => r.url.includes('/assets/index-')) &&
          !reqs.some((r) => r.url.includes('index-LXwTlZz3.js'))
        )
          return true;
      }
      return false;
    });
    console.log(
      '2.9.0 cache transition observations: privileged paints',
      seen.length,
      'writes',
      writes.length,
      'page errors',
      errors.length,
    );
    assert.equal(
      seen.length,
      0,
      'Old HR profile must not be shown after cutover',
    );
    assert.deepEqual(writes, [], 'No background replay while updating');
    assert.deepEqual(errors, []);
    await next.reload();
    await next.locator('#email').waitFor();
    assert.equal(
      await next.evaluate(
        (keys) => keys.every((k) => !localStorage.getItem(k)),
        employee,
      ),
      true,
    );
    assert.equal(
      await next.evaluate(
        (k) => localStorage.getItem(k) === 'pending-separate-test',
        deviceKey,
      ),
      true,
    );
    assert.equal(seen.length, 0);
    console.log('Unsafe requests at reload (paths only):', writes);
    assert.equal(writes.length, 0);
    assert.deepEqual(errors, []);
    console.log(
      'PASS real old service worker, fresh login, no visible cached account, no write replay, device retained',
    );
  } finally {
    await browser?.close();
    await stop?.();
    host.close();
  }
}
