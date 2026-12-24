// Playwright on an isolated local TLS origin, with a virtual CTAP2 authenticator.
// No trace/video, no proxy access to external URLs, no tokens in output.
import { chromium, firefox, webkit } from '@playwright/test';
import { hash } from 'argon2';
import { strict as assert } from 'node:assert';
import { execFileSync, spawn } from 'node:child_process';
import { createHash, X509Certificate } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import { connect } from 'node:net';
import { join, resolve, extname } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { inSecurityLab, randomKey } from './security-test-db.mjs';

const loopback = '127.0.0.1';
const password = randomKey();
const email = 'security@example.test';
const key = 'openclockwork.terminalDeviceToken';
const account = 'Kontomenü öffnen';
const root = resolve('apps/web/dist');

async function serve(server) {
  server.listen(0, loopback);
  await once(server, 'listening');
  return server.address().port;
}
async function edge(lab, port, shell = root) {
  const cert = join(lab, 'cert.pem'),
    key = join(lab, 'key.pem');
  execFileSync(
    process.env.OCW_TEST_OPENSSL || 'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-keyout',
      key,
      '-out',
      cert,
      '-days',
      '1',
      '-subj',
      '/CN=localhost',
    ],
    { stdio: 'ignore' },
  );
  const server = https.createServer(
    { key: await readFile(key), cert: await readFile(cert) },
    async (req, res) => {
      const path = new URL(req.url, 'https://localhost').pathname;
      if (path.startsWith('/api/')) {
        const proxy = http.request(
          {
            hostname: loopback,
            port,
            path: req.url,
            headers: req.headers,
            method: req.method,
          },
          (up) => {
            res.writeHead(up.statusCode, up.headers);
            up.pipe(res);
          },
        );
        proxy.on('error', () => {
          res.writeHead(502);
          res.end();
        });
        req.pipe(proxy);
        return;
      }
      const asset = extname(path)
        ? path
        : path === '/kiosk'
          ? '/kiosk.html'
          : '/index.html';
      const file = resolve(shell, '.' + asset);
      if (!file.startsWith(shell + '/')) {
        res.writeHead(403);
        res.end();
        return;
      }
      const bytes = await readFile(file).catch(() => null);
      const type = {
        '.html': 'text/html',
        '.js': 'application/javascript',
        '.css': 'text/css',
        '.svg': 'image/svg+xml',
        '.webmanifest': 'application/manifest+json',
      }[extname(file)];
      res.writeHead(bytes ? 200 : 404, {
        'Content-Type': type ?? 'application/octet-stream',
        'Cache-Control': 'no-store',
      });
      res.end(bytes);
    },
  );
  const sockets = new Set();
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  server.on('upgrade', (req, socket, head) => {
    if (!req.url.startsWith('/socket.io/')) return socket.destroy();
    const upstream = connect(port, loopback, () => {
      upstream.write(
        'GET ' +
          req.url +
          ' HTTP/1.1\r\n' +
          Object.entries(req.headers)
            .map(([k, v]) => k + ': ' + v)
            .join('\r\n') +
          '\r\n\r\n',
      );
      upstream.write(head);
      upstream.pipe(socket);
      socket.pipe(upstream);
    });
    upstream.on('error', () => socket.destroy());
    socket.on('error', () => upstream.destroy());
    socket.on('close', () => upstream.destroy());
  });
  const alternate = https.createServer(
    { key: await readFile(key), cert: await readFile(cert) },
    (_, res) => res.end('Origin check'),
  );
  const otherPort = await serve(alternate);
  const certificate = new X509Certificate(await readFile(cert));
  const pin = createHash('sha256')
    .update(certificate.publicKey.export({ type: 'spki', format: 'der' }))
    .digest('base64');
  return {
    pin,
    useCurrentShell() {
      shell = root;
    },
    otherOrigin: 'https://localhost:' + otherPort,
    origin: 'https://localhost:' + (await serve(server)),
    close: () => {
      alternate.closeAllConnections();
      alternate.close();
      for (const socket of sockets) socket.destroy();
      server.close();
    },
  };
}

async function start(env) {
  const proc = spawn(process.execPath, ['apps/api/dist/main.js'], {
    env,
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let reason = '';
  proc.stderr.on('data', (chunk) => {
    reason += chunk.toString();
  });
  for (let n = 0; n < 100; n++) {
    if (proc.exitCode !== null) break;
    const ok = await fetch(
      'http://127.0.0.1:' + env.API_PORT + '/api/health',
    ).then(
      (r) => r.ok,
      () => false,
    );
    if (ok)
      return async () => {
        if (proc.exitCode === null) {
          proc.kill();
          await once(proc, 'exit');
        }
      };
    await delay(100);
  }
  proc.kill();
  throw Error(
    'API startup failed: ' +
      (reason.match(/(?:Error|Exception): [a-zA-Z0-9 ._-]+/)?.[0] ??
        'check build and environment'),
  );
}
async function virtual(page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  const { authenticatorId } = await cdp.send(
    'WebAuthn.addVirtualAuthenticator',
    {
      options: {
        protocol: 'ctap2',
        transport: 'internal',
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
      },
    },
  );
  return { cdp, authenticatorId };
}
async function login(page, address = email, code) {
  await page.locator('#email').fill(address);
  await page.locator('#password').fill(password);
  if (code) {
    await page.getByText('Passkey verloren?', { exact: false }).click();
    await page.locator('#recovery').fill(code);
  }
  await page.locator('button[type=submit]').click();
  if (!code) await page.getByRole('button', { name: account }).waitFor();
}
async function menu(page, item) {
  await page.getByRole('button', { name: account }).click();
  await page.getByRole('menuitem', { name: item }).click();
}
async function save(page) {
  await page.getByText('Ersatzcodes jetzt sichern').waitFor();
  const codes = await page.locator('main li').allTextContents();
  assert.equal(new Set(codes).size, 10);
  await page.getByText('Gesichert – neu anmelden').click();
  await page.locator('#email').waitFor();
  return codes;
}
async function newBrowser(browser, origin) {
  const ctx = await browser.newContext({
    ignoreHTTPSErrors: true,
    locale: 'de-DE',
  });
  ctx.setDefaultTimeout(9000);
  await ctx.route('**/*', (route) =>
    new URL(route.request().url()).origin === origin
      ? route.continue()
      : route.abort(),
  );
  const page = await ctx.newPage();
  const device = await virtual(page);
  return { ctx, page, device };
}
async function languages(host, env) {
  const cases = [
    [
      chromium,
      'de-DE',
      'Kontomenü öffnen',
      'Kontosicherheit',
      'Stärkere Passwortrichtlinie: aktiv',
      'Abmelden',
      'Für gemeinsam genutzte Demokonten',
    ],
    [
      firefox,
      'en-GB',
      'Open account menu',
      'Account security',
      'Stronger password policy: enabled',
      'Sign out',
      'Registration is disabled on shared demo accounts.',
    ],
    [
      webkit,
      'sv-SE',
      'Öppna kontomeny',
      'Kontosäkerhet',
      'Starkare lösenordspolicy: aktiv',
      'Logga ut',
      'Registrering är spärrad för delade demokonton.',
    ],
  ];
  for (const [engine, locale, button, label, state, logout, demo] of cases) {
    // Optional same-host Playwright worker for hosts without a supported
    // native Firefox build. Connect to loopback only, never a remote grid.
    const endpoint =
      engine === firefox ? process.env.OCW_TEST_FIREFOX_WS : undefined;
    if (endpoint)
      assert.match(endpoint, /^ws:\/\/127\.0\.0\.1:[0-9]+\/[a-f0-9]{32}$/);
    const browser = endpoint
      ? await engine.connect(endpoint, {
          exposeNetwork: '<loopback>',
          timeout: 30000,
        })
      : await engine.launch({ timeout: 30000 });
    try {
      const ctx = await browser.newContext({
        locale,
        ignoreHTTPSErrors: true,
        serviceWorkers: 'block',
        extraHTTPHeaders: { 'X-OpenClockwork-Demo': 'true' },
      });
      ctx.setDefaultTimeout(12000);
      await ctx.route('**/*', (route) =>
        new URL(route.request().url()).origin === host.origin
          ? route.continue()
          : route.abort(),
      );
      const view = await ctx.newPage();
      await view.goto(host.origin);
      await view.locator('#email').fill(email);
      await view.locator('#password').fill(password);
      await view.locator('button[type=submit]').click();
      const open = () => view.getByRole('button', { name: button }).click();
      await open();
      await view.getByRole('menuitem', { name: label }).click();
      await view.getByText(state, { exact: true }).waitFor();
      await view.getByText(demo, { exact: false }).waitFor();
      assert.equal(
        await view
          .getByRole('dialog')
          .getByRole('button', {
            name: /Passkey hinzufügen|Add a passkey|Lägg till nyckel/,
          })
          .count(),
        0,
      );
      const content = await view.locator('body').innerText();
      for (const value of [
        password,
        env.JWT_SECRET,
        env.ERP_API_KEY,
        env.CRON_API_KEY,
        env.DATABASE_URL,
        env.TERMINAL_QR_SECRET,
      ]) {
        assert.ok(!content.includes(value), 'Secret in status');
      }
      await view.keyboard.press('Escape');
      await view.reload();
      await open();
      await view.getByRole('menuitem', { name: logout }).click();
      await view.locator('#email').waitFor();
      await view.waitForFunction(
        () => !localStorage.getItem('openclockwork.logoutPending'),
      );
      assert.ok(
        !(await ctx.cookies()).some((c) => c.name === '__Host-ocw-refresh'),
      );
      console.log(
        'PASS',
        engine.name(),
        browser.version(),
        locale,
        'profile, demo block, status, reload and logout',
      );
    } finally {
      await browser.close();
    }
  }
}
async function blockedCookies(browser, origin) {
  const ctx = await browser.newContext({
    locale: 'de-DE',
    ignoreHTTPSErrors: true,
    serviceWorkers: 'block',
  });
  try {
    ctx.setDefaultTimeout(9000);
    await ctx.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname !== '/api/auth/browser/context') return route.continue();
      // Emulate a browser that sends no accepted cookies. Do not retry on
      // the bearer endpoints or rely on undocumented browser preferences.
      const res = await route.fetch();
      await ctx.clearCookies();
      const headers = { ...res.headers() };
      delete headers['set-cookie'];
      await route.fulfill({
        status: res.status(),
        body: await res.body(),
        headers,
      });
    });
    const page = await ctx.newPage();
    let fallback = 0;
    page.on('request', (req) => {
      if (req.url().endsWith('/api/auth/login')) fallback++;
    });
    await page.goto(origin);
    await page.locator('#email').fill(email);
    await page.locator('#password').fill(password);
    await page.locator('button[type=submit]').click();
    await page
      .getByText('Geschützte Sitzung nicht möglich.', { exact: false })
      .waitFor();
    assert.equal(fallback, 0);
    assert.ok(
      !(await ctx.cookies()).some((c) => c.name === '__Host-ocw-refresh'),
    );
    console.log('PASS rejected browser cookies, no fallback');
  } finally {
    await ctx.close();
  }
}
async function rejectedAssertions(page, device, db, host) {
  const { cdp, authenticatorId } = device;
  const { origin, otherOrigin } = host;
  const request = async (address = email, extra = {}) =>
    page.evaluate(
      async (data) => {
        const route = '/api/auth/browser/';
        const context = await fetch(route + 'context', {
          headers: { 'X-OCW-Context': '1' },
        });
        const { proofs } = await context.json();
        const res = await fetch(route + 'login', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-OCW-CSRF': proofs.login,
          },
          body: JSON.stringify(data),
        });
        const { code, options, challengeId, accessToken, employee } =
          await res.json();
        return {
          code,
          options,
          challengeId,
          status: res.status,
          session: !!(accessToken || employee),
        };
      },
      { email: address, password, ...extra },
    );
  // Run each negative case between genuine, completed logins. The real
  // account and request-source rate limits remain in force.
  for (const reason of [
    'expiry',
    'other account',
    'origin',
    'rp',
    'UV',
    'replay',
  ]) {
    const step = await request();
    assert.equal(step.code, 'FACTOR_REQUIRED', reason);
    assert.equal(step.session, false);
    if (reason === 'origin') {
      await page.route(otherOrigin + '/**', (route) => route.continue());
      await page.goto(otherOrigin);
    }
    if (reason === 'UV')
      await cdp.send('WebAuthn.setResponseOverrideBits', {
        authenticatorId,
        isBadUV: true,
      });
    const assertion = await page.evaluate(async (opts) => {
      const publicKey = PublicKeyCredential.parseRequestOptionsFromJSON(opts);
      return (await navigator.credentials.get({ publicKey })).toJSON();
    }, step.options);
    if (reason === 'UV') {
      await cdp.send('WebAuthn.setResponseOverrideBits', { authenticatorId });
      assert.equal(
        Buffer.from(assertion.response.authenticatorData, 'base64url')[32] & 4,
        0,
      );
    }
    if (reason === 'origin') {
      assert.equal(
        JSON.parse(Buffer.from(assertion.response.clientDataJSON, 'base64url'))
          .origin,
        otherOrigin,
      );
      await page.goto(origin);
      await page.locator('#email').waitFor();
    }
    const tx = { challengeId: step.challengeId, assertion };
    if (reason === 'expiry')
      await db.factorTransaction.update({
        where: { id: tx.challengeId },
        data: { expiresAt: new Date(0) },
      });
    if (reason === 'rp')
      await db.webPasskey.update({
        where: { id: assertion.id },
        data: { rpId: 'different.example.test' },
      });
    if (reason === 'replay') {
      assert.equal((await request(email, tx)).status, 200);
      await page.reload();
      await menu(page, 'Abmelden');
      await page.locator('#email').waitFor();
      await page.waitForFunction(
        () => !localStorage.getItem('openclockwork.logoutPending'),
      );
    }
    const result = await request(
      reason === 'other account' ? 'other@example.test' : email,
      tx,
    );
    assert.equal(result.status, 401, reason);
    assert.equal(result.session, false);
    assert.equal(await db.authSession.count({ where: { revokedAt: null } }), 0);
    if (reason === 'rp')
      await db.webPasskey.update({
        where: { id: assertion.id },
        data: { rpId: 'localhost' },
      });
    await login(page);
    await menu(page, 'Abmelden');
    await page.locator('#email').waitFor();
    await page.waitForFunction(
      () => !localStorage.getItem('openclockwork.logoutPending'),
    );
    console.log('PASS CTAP2 rejection:', reason);
  }
}
async function exercise({ env, db, lab }) {
  const probe = http.createServer();
  const port = await serve(probe);
  await new Promise((resolve) => probe.close(resolve));
  const host = await edge(lab, port);
  let stop, browser;
  try {
    const origin = host.origin;
    Object.assign(env, {
      API_PORT: String(port),
      OCW_BROWSER_ORIGIN: origin,
      API_CORS_ORIGINS: origin,
    });
    const cli = (...extra) =>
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
    cli('--empty-installation');
    for (const [index, address] of [email, 'other@example.test'].entries()) {
      await db.employee.create({
        data: {
          email: address,
          firstName: 'Test',
          lastName: 'Account',
          personalNo: 'browser' + index,
          role: index ? 'Employee' : 'HRAdmin',
          timeModel: 'Vollzeit',
          startDate: new Date(2024, 0, 1),
          weeklyHours: 40,
          annualLeaveDays: 30,
          passwordHash: await hash(password),
        },
      });
    }
    stop = await start(env);
    // Trust only the single ephemeral lab key for service-worker installation.
    browser = await chromium.launch({
      args: [
        '--ignore-certificate-errors-spki-list=' + host.pin,
        '--host-resolver-rules=MAP second.example.test 127.0.0.1',
      ],
    });
    await blockedCookies(browser, origin);
    await languages(host, env);
    const { ctx, page, device } = await newBrowser(browser, origin);
    page.on('pageerror', (error) => console.warn('Page error:', error.name));
    await page.goto(origin);
    await page.evaluate(() => {
      for (const k of ['accessToken', 'refreshToken', 'user'])
        localStorage.setItem('openclockwork.' + k, 'obsolete');
    });
    await page.reload();
    await login(page);
    const storageClean = () =>
      page.evaluate(() =>
        ['accessToken', 'refreshToken', 'user'].every(
          (k) =>
            !localStorage.getItem('openclockwork.' + k) &&
            !sessionStorage.getItem('openclockwork.' + k),
        ),
      );
    assert.ok(await storageClean());
    const refresh = (await ctx.cookies()).find(
      (c) => c.name === '__Host-ocw-refresh',
    );
    assert.ok(
      refresh?.httpOnly && refresh.secure && refresh.sameSite === 'Strict',
    );
    const other = await ctx.newPage();
    await Promise.all([page.reload(), other.goto(origin)]);
    await Promise.all(
      [page, other].map((p) =>
        p.getByRole('button', { name: account }).waitFor(),
      ),
    );
    assert.equal(await db.authSession.count({ where: { revokedAt: null } }), 1);
    await page.waitForFunction(
      () => navigator.serviceWorker.controller !== null,
    );
    const cachedApi = await page.evaluate(async () => {
      await (await navigator.serviceWorker.ready).update();
      const names = await caches.keys();
      const requests = await Promise.all(
        names.map(async (name) => (await caches.open(name)).keys()),
      );
      return requests
        .flat()
        .some((request) => new URL(request.url).pathname.startsWith('/api/'));
    });
    assert.equal(cachedApi, false);
    console.log(
      'PASS dual-tab restore, cookie profile, no persisted employee credentials',
    );
    await menu(page, 'Kontosicherheit');
    await page.getByText('Passkey hinzufügen').click();
    const codes = await save(page);
    await other.locator('#email').waitFor();
    assert.equal(await db.webRecoveryCode.count(), 10);
    assert.equal(await db.authSession.count({ where: { revokedAt: null } }), 0);
    await login(page);
    await menu(page, 'Kontosicherheit');
    await page.getByLabel('Einmaliger Ersatzcode').fill(codes[0]);
    await page.getByText('Einen Code zum Test verbrauchen').click();
    await page.getByText('Ersatzweg bestätigt').waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await db.webRecoveryCode.count(), 9);
    console.log(
      'PASS virtual CTAP2, registration, enforced second factor and recovery check',
    );
    await ctx.setOffline(true);
    await menu(page, 'Abmelden');
    await page.locator('#email').waitFor();
    assert.ok(
      await page.evaluate(
        () => !!localStorage.getItem('openclockwork.logoutPending'),
      ),
    );
    await ctx.setOffline(false);
    await page.waitForFunction(
      () => !localStorage.getItem('openclockwork.logoutPending'),
    );
    assert.equal(await db.authSession.count({ where: { revokedAt: null } }), 0);
    console.log('PASS offline logout, delayed server revocation');
    await rejectedAssertions(page, device, db, host);
    const replacement = await newBrowser(browser, origin);
    await replacement.page.goto(origin);
    await login(replacement.page, email, codes[1]);
    const replacements = await save(replacement.page);
    await login(replacement.page);
    assert.equal(await db.webPasskey.count(), 1);
    assert.equal(await db.webRecoveryCode.count(), 10);
    const nextOrigin = origin.replace('localhost', 'second.example.test');
    await stop();
    stop = undefined;
    Object.assign(env, {
      OCW_BROWSER_ORIGIN: nextOrigin,
      API_CORS_ORIGINS: nextOrigin,
    });
    assert.throws(() => cli('--restore-tested', '--domain-recovery-tested'));
    Object.assign(env, {
      OCW_BROWSER_ORIGIN: origin,
      API_CORS_ORIGINS: origin,
    });
    stop = await start(env);
    await replacement.page.reload();
    await menu(replacement.page, 'Kontosicherheit');
    await replacement.page
      .getByLabel('Einmaliger Ersatzcode')
      .fill(replacements[0]);
    await replacement.page.getByText('Einen Code zum Test verbrauchen').click();
    await replacement.page.getByText('Ersatzweg bestätigt').waitFor();
    await replacement.ctx.close();
    console.log('PASS second device, single-use replacement, reauthentication');
    await login(page, 'other@example.test');
    await other.reload();
    await other.getByRole('button', { name: account }).waitFor();
    const legacy = 'octd_' + randomKey();
    const terminal = await db.terminal.create({
      data: {
        displayText: 'Clock',
        name: 'Test',
        locationLabel: 'Lab',
        enforceGeofence: false,
        devices: {
          create: {
            tokenHash: createHash('sha256').update(legacy).digest('hex'),
          },
        },
      },
    });
    await page.evaluate(([k, v]) => localStorage.setItem(k, v), [key, legacy]);
    const denied = page.waitForResponse((r) =>
      r.url().endsWith('/terminals/browser/handover'),
    );
    await page.goto(origin + '/kiosk');
    assert.equal((await denied).status(), 401);
    await page
      .getByText('Alte Kopplung nicht aktiv.', { exact: false })
      .waitFor();
    assert.ok(await page.evaluate((k) => !!localStorage.getItem(k), key));
    assert.equal(
      await db.terminalDevice.count({ where: { cookieOnly: true } }),
      0,
    );
    await db.terminal.update({
      where: { id: terminal.id },
      data: { isActive: true, activatedAt: new Date() },
    });
    await page.goto(origin + '/kiosk');
    await page.waitForFunction((k) => !localStorage.getItem(k), key);
    await other.evaluate(() =>
      window.dispatchEvent(
        new PageTransitionEvent('pageshow', { persisted: true }),
      ),
    );
    await other.locator('#email').waitFor();
    assert.ok(
      (await ctx.cookies()).some(
        (c) => c.name === '__Host-ocw-device' && c.httpOnly && c.secure,
      ),
    );
    assert.equal(
      await db.terminalDevice.count({
        where: { revokedAt: null, cookieOnly: true },
      }),
      1,
    );
    await page.reload();
    await page.waitForFunction(
      () => !localStorage.getItem('openclockwork.logoutPending'),
    );
    assert.ok(await storageClean());
    console.log(
      'PASS two-step kiosk handover, account switch, bfcache reconciliation',
    );
    await ctx.close();
    await stop();
    stop = undefined;
    Object.assign(env, {
      OCW_ADMIN_MFA: 'true',
      OCW_BROWSER_ORIGIN: nextOrigin,
      API_CORS_ORIGINS: nextOrigin,
    });
    assert.throws(() => cli('--restore-tested'));
    cli('--restore-tested', '--domain-recovery-tested');
    assert.equal(await db.authSession.count({ where: { revokedAt: null } }), 0);
    stop = await start(env);
    const moved = await newBrowser(browser, nextOrigin);
    await moved.page.goto(nextOrigin);
    await login(moved.page, email, replacements[1]);
    const currentCodes = await save(moved.page);
    await login(moved.page);
    await menu(moved.page, 'Kontosicherheit');
    await moved.page.getByLabel('Einmaliger Ersatzcode').fill(currentCodes[0]);
    await moved.page.getByText('Einen Code zum Test verbrauchen').click();
    await moved.page.getByText('Ersatzweg bestätigt').waitFor();
    await moved.page
      .getByText('Passkey-Pflicht für HR und Inhaber: aktiv', { exact: true })
      .waitFor();
    assert.equal(await db.webPasskey.count(), 1);
    assert.equal(
      await db.webPasskey.count({
        where: { rpId: 'second.example.test', lastUsedAt: { not: null } },
      }),
      1,
    );
    await moved.ctx.close();
    console.log(
      'PASS confirmed domain change and required HR factor on the new RP, no old sessions or keys',
    );
  } finally {
    await browser?.close();
    await stop?.();
    host.close();
  }
}
if (process.env.OCW_TEST_PWA_UPGRADE === 'true') {
  const { transition } = await import('./security-worker-transition.mjs');
  await inSecurityLab((lab) =>
    transition(lab, { start, serve, edge, chromium, http, email, password }),
  );
}
await inSecurityLab(exercise);
