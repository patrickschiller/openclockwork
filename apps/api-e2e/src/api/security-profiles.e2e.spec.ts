import { randomBytes, createHash } from 'node:crypto';
import { io } from 'socket.io-client';
import { JwtService } from '@nestjs/jwt';
import { PrismaClient } from '@prisma/client';
import * as argon2 from 'argon2';
import * as bcrypt from 'bcrypt';
import {
  createTestApp,
  seedEmployee,
  type TestContext,
} from '../support/test-app';

const origin = 'https://clock.example.test:8443';
const host = new URL(origin).host;
const auth = '/api/auth/browser/';
const devices = '/api/terminals/browser/';
const account = {
  email: 'account@example.test',
  personalNo: 'SEC',
  firstName: 'Test',
  lastName: 'Account',
  role: 'HRAdmin' as const,
};
const login = { email: account.email, password: 'test1234' };
const sha = (v: string) => createHash('sha256').update(v).digest('hex');
function extract(result: { headers: Record<string, unknown> }, name: string) {
  const line = (result.headers['set-cookie'] as string[]).find((s) =>
    s.startsWith('__Host-ocw-' + name + '='),
  );
  expect(line).toMatch(/; Secure/);
  expect(line).toMatch(/; HttpOnly/);
  expect(line).toMatch(/; SameSite=Strict/);
  expect(line).toMatch(/; Path=\//);
  expect(line).not.toContain('Domain=');
  if (!line) throw new Error('Required protected cookie missing');
  return line.split(';')[0];
}
describe('protected browser, migration and kiosk boundaries', () => {
  let ctx: TestContext;
  const before = { ...process.env };
  beforeAll(async () => {
    // Use the harness's guarded connection and reset only its synthetic fixture.
    const setup = await createTestApp();
    await setup.reset();
    await setup.prisma.securityPolicy.update({
      where: { id: 1 },
      data: { browserOrigin: origin, strongPasswords: true },
    });
    await setup.close();
    Object.assign(process.env, {
      JWT_SECRET: randomBytes(32).toString('hex'),
      OCW_BROWSER_ORIGIN: origin,
      API_CORS_ORIGINS: origin,
      OCW_STRONG_PASSWORDS: 'true',
    });
    ctx = await createTestApp();
  });
  afterAll(async () => {
    const db = ctx?.prisma ?? new PrismaClient();
    await db.securityPolicy.update({
      where: { id: 1 },
      data: { browserOrigin: null, strongPasswords: false },
    });
    await ctx?.close();
    await db.$disconnect();
    for (const k of [
      'JWT_SECRET',
      'OCW_BROWSER_ORIGIN',
      'API_CORS_ORIGINS',
      'OCW_STRONG_PASSWORDS',
    ])
      if (before[k] !== undefined) process.env[k] = before[k];
      else delete process.env[k];
  });
  beforeEach(() => ctx.reset());
  async function legacyEmployee(password = login.password) {
    const user = await seedEmployee(ctx.prisma, { ...account, password });
    const passwordHash = await bcrypt.hash(password, 10);
    await ctx.prisma.employee.update({
      where: { id: user.id },
      data: { passwordHash },
    });
    return { ...user, passwordHash };
  }
  async function context(cookie = '') {
    const result = await ctx.http
      .get(auth + 'context')
      .set('Host', host)
      .set('X-OCW-Context', '1')
      .set('Cookie', cookie)
      .expect(200);
    return {
      csrf: result.body.proofs as Record<string, string>,
      flow: extract(result, 'flow'),
    };
  }
  function post(path: string, cookie: string, proof: string, from = origin) {
    return ctx.http
      .post(path)
      .set('Host', host)
      .set('Origin', from)
      .set('Cookie', cookie)
      .set('X-OCW-CSRF', proof);
  }
  async function signIn() {
    const { flow, csrf } = await context();
    const res = await post(auth + 'login', flow, csrf.login)
      .send(login)
      .expect(200);
    expect(res.body.refreshToken).toBeUndefined();
    expect(res.body.expiresIn).toBe(900);
    expect(res.headers['cache-control']).toContain('no-store');
    return { jwt: res.body.accessToken, cookie: extract(res, 'refresh') };
  }

  it('does not debit a source twice for a passkey prompt or clear prior failures before verification', async () => {
    const employee = await seedEmployee(ctx.prisma, account);
    await ctx.prisma.employee.update({
      where: { id: employee.id },
      data: {
        mfaConfirmedAt: new Date(),
        passkeys: {
          create: {
            id: randomBytes(32).toString('base64url'),
            publicKey: Uint8Array.from(randomBytes(32)),
            rpId: new URL(origin).hostname,
            counter: 0,
          },
        },
      },
    });
    const { flow, csrf } = await context();
    const initiate = () => post(auth + 'login', flow, csrf.login);
    await initiate()
      .send({ ...login, password: 'incorrect' })
      .expect(401);
    const counts = async () =>
      (await ctx.prisma.loginAttemptState.findMany())
        .map((x) => x.attemptCount)
        .sort();
    expect(await counts()).toEqual([1, 1]);
    for (let i = 0; i < 5; i++) {
      const prompt = await initiate().send(login).expect(401);
      expect(prompt.body.code).toBe('FACTOR_REQUIRED');
      expect(await counts()).toEqual([1, 1]);
    }
    const challengeId = (await initiate().send(login).expect(401)).body
      .challengeId;
    await initiate()
      .send({ ...login, challengeId, assertion: { id: 'unknown' } })
      .expect(401);
    expect(await counts()).toEqual([2, 2]);
    for (let i = 0; i < 3; i++)
      await initiate()
        .send({ ...login, password: 'incorrect' })
        .expect(401);
    const limited = await initiate().send(login).expect(429);
    expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
    expect(await ctx.prisma.authSession.count()).toBe(0);
  });

  it('lets the real Solo owner bootstrap, refresh and log out, but never exposes Team or another account', async () => {
    const owner = await seedEmployee(ctx.prisma, account);
    const outsider = await seedEmployee(ctx.prisma, {
      ...account,
      email: 'other@example.test',
      personalNo: 'OUT',
    });
    const mode = {
      mode: 'Solo' as const,
      ownerEmployeeId: owner.id,
      setupCompleted: true,
    };
    await ctx.prisma.installationSettings.upsert({
      where: { id: 1 },
      create: mode,
      update: mode,
    });
    await ctx.http.get(auth + 'profile').expect(200);
    await ctx.http.get(auth + 'factors').expect(401);
    const { flow, csrf } = await context();
    await post(auth + 'login', flow, csrf.login)
      .send({ ...login, email: outsider.email })
      .expect(401);
    const { jwt, cookie } = await signIn();
    await ctx.http
      .get('/api/employees')
      .set('Authorization', 'Bearer ' + jwt)
      .expect(403);
    const c = await context(cookie);
    const result = await post(auth + 'refresh', cookie, c.csrf.refresh)
      .send({})
      .expect(200);
    const next = extract(result, 'refresh');
    const end = await context(next);
    await post(auth + 'logout', next, end.csrf.logout)
      .send({})
      .expect(204);
    expect(
      await ctx.prisma.authSession.count({ where: { revokedAt: null } }),
    ).toBe(0);
  });

  it.each([71, 72, 73])(
    'migrates only unambiguous UTF-8 input of %i bytes',
    async (bytes) => {
      const password = 'ä'.repeat(35) + 'x'.repeat(bytes - 70);
      const old = await legacyEmployee(password);
      for (let i = 0; i < 2; i++) {
        const res = await ctx.http
          .post('/api/auth/login')
          .send({ email: account.email, password })
          .expect(200);
        expect(res.body.employee.id).toBe(old.id);
        expect(!!res.body.passwordResetRecommended).toBe(bytes >= 72);
      }
      const current = await ctx.prisma.employee.findUniqueOrThrow({
        where: { id: old.id },
      });
      expect(current.authVersion).toBe(old.authVersion);
      if (!current.passwordHash) throw new Error('Missing password hash');
      if (bytes < 72)
        expect(await argon2.verify(current.passwordHash, password)).toBe(true);
      else expect(current.passwordHash).toBe(old.passwordHash);
    },
  );
  it.each(['reset', 'disable', 'withdraw'])(
    'discards the in-flight legacy login after concurrent %s',
    async (change) => {
      const account = await legacyEmployee();
      const newer = await argon2.hash(randomBytes(23).toString('base64url'));
      let result: Promise<number> | undefined;
      try {
        await ctx.prisma.$transaction(
          async (tx) => {
            // Freeze the login at the real account-write boundary, not at an
            // arbitrary sleep. Verify that our transaction is the actual blocker.
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'auth-employee:' + account.id}, 0))`;
            result = ctx.http
              .post('/api/auth/login')
              .send(login)
              .then((r) => r.status);
            let waiting = false;
            for (let n = 0; n < 150 && !waiting; n++) {
              const [row] = await tx.$queryRaw<
                { blocked: boolean }[]
              >`SELECT EXISTS(SELECT 1 FROM pg_locks WHERE locktype='advisory' AND NOT granted AND pg_backend_pid()=ANY(pg_blocking_pids(pid))) AS blocked`;
              waiting = row.blocked;
              if (!waiting) await new Promise((r) => setTimeout(r, 15));
            }
            expect(waiting).toBe(true);
            await tx.employee.update({
              where: { id: account.id },
              data:
                change === 'reset'
                  ? { passwordHash: newer, authVersion: { increment: 1 } }
                  : change === 'withdraw'
                    ? {
                        role: 'Employee',
                        email: null,
                        passwordHash: null,
                        authVersion: { increment: 1 },
                      }
                    : { isActive: false },
            });
          },
          { timeout: 8000 },
        );
      } finally {
        await result;
      }
      expect(await result).toBe(401);
      const current = await ctx.prisma.employee.findUniqueOrThrow({
        where: { id: account.id },
      });
      expect(
        current.passwordHash ===
          (change === 'reset'
            ? newer
            : change === 'withdraw'
              ? null
              : account.passwordHash),
      ).toBe(true);
      expect(await ctx.prisma.authSession.count()).toBe(0);
    },
  );
  it('keeps sessions revoked through reactivation and stores HR resets with independent Argon2id salts', async () => {
    await seedEmployee(ctx.prisma, account);
    const { jwt } = await signIn();
    const person = await seedEmployee(ctx.prisma, {
      ...account,
      email: 'old@example.test',
      personalNo: 'PIN2',
      role: 'Employee',
    });
    const path = '/api/employees/' + person.id;
    const bearer = 'Bearer ' + jwt;
    const current = await ctx.http
      .post('/api/auth/login')
      .send({ ...login, email: person.email })
      .expect(200);
    await ctx.http.delete(path).set('Authorization', bearer).expect(200);
    await ctx.http
      .post(path + '/reactivate')
      .set('Authorization', bearer)
      .send({})
      .expect(201);
    await ctx.http
      .get('/api/auth/me')
      .set('Authorization', 'Bearer ' + current.body.accessToken)
      .expect(401);
    await ctx.http
      .post('/api/auth/refresh')
      .send({ refreshToken: current.body.refreshToken })
      .expect(401);
    expect(
      await ctx.prisma.authSession.count({
        where: { employeeId: person.id, revokedAt: null },
      }),
    ).toBe(0);
    const hashes = new Set<string>();
    for (const n of [14, 15, 15, 128, 129]) {
      const password = 'ä'.repeat(n);
      const accepted = n === 15 || n === 128;
      await ctx.http
        .post(path + '/password')
        .set('Authorization', bearer)
        .send({ password })
        .expect(accepted ? 204 : 400);
      if (accepted) {
        const { passwordHash } = await ctx.prisma.employee.findUniqueOrThrow({
          where: { id: person.id },
        });
        expect(passwordHash?.startsWith('$argon2id$')).toBe(true);
        if (!passwordHash) throw new Error('Missing replacement hash');
        expect(await argon2.verify(passwordHash, password)).toBe(true);
        hashes.add(passwordHash);
      }
    }
    expect(hashes.size).toBe(3);
  });
  it('rejects spoofed origin, missing flow, cross-purpose proof and wrong host without creating a session', async () => {
    await seedEmployee(ctx.prisma, account);
    const { flow, csrf } = await context();
    await post(
      auth + 'login',
      flow,
      csrf.login,
      'https://different.example.test',
    )
      .set('X-Forwarded-Host', host)
      .send(login)
      .expect(403);
    await post(auth + 'login', '', csrf.login)
      .send(login)
      .expect(403);
    await post(auth + 'login', flow, csrf.pair)
      .send(login)
      .expect(403);
    await post(auth + 'login', flow, csrf.login)
      .set('Host', 'clock.example.test')
      .send(login)
      .expect(403);
    expect(await ctx.prisma.authSession.count()).toBe(0);
  });
  it('keeps bearer and cookies separate, rotates once and invalidates on replay', async () => {
    await seedEmployee(ctx.prisma, account);
    const { cookie, jwt } = await signIn();
    const refreshToken = cookie.split('=')[1];
    await ctx.http.post('/api/auth/refresh').send({ refreshToken }).expect(401);
    await ctx.http
      .get('/api/auth/me')
      .set('Authorization', 'Bearer ' + jwt)
      .expect(200);
    const { csrf } = await context(cookie);
    const rotated = await post(auth + 'refresh', cookie, csrf.refresh)
      .send({})
      .expect(200);
    expect(rotated.body.refreshToken).toBeUndefined();
    expect(extract(rotated, 'refresh')).not.toBe(cookie);
    await post(auth + 'refresh', cookie, csrf.refresh)
      .send({})
      .expect(401);
    await ctx.http
      .get('/api/auth/me')
      .set('Authorization', 'Bearer ' + rotated.body.accessToken)
      .expect(401);
  });
  it.each([
    'logout',
    'replay',
    'expiry',
    'foreign origin',
    'refresh instead of access',
  ])(
    'closes the actual protected socket on %s and enforces 15 minute / seven day TTLs',
    async (reason) => {
      await seedEmployee(ctx.prisma, account);
      const { jwt, cookie } = await signIn();
      const decode = (token: string) =>
        ctx.app
          .get(JwtService)
          .verify<{
            exp: number;
            iat: number;
            typ: string;
            sid: string;
          }>(token);
      const claims = decode(jwt);
      const renewal = decode(cookie.split('=')[1]);
      expect(claims.typ).toBe('access');
      expect(renewal.typ).toBe('refresh');
      expect(renewal.sid).toBe(claims.sid);
      expect(claims.exp - claims.iat).toBe(900);
      expect(renewal.exp - renewal.iat).toBe(604800);
      const socket = io(await ctx.app.getUrl(), {
        autoConnect: false,
        reconnection: false,
        transports: ['websocket'],
        timeout: 5000,
        extraHeaders: {
          Origin:
            reason === 'foreign origin' ? 'https://other.example.test' : origin,
        },
        auth: {
          token:
            reason === 'refresh instead of access' ? cookie.split('=')[1] : jwt,
        },
      });
      const connected = new Promise<void>((ok, fail) => {
        socket.once('connect', () => ok());
        socket.once('connect_error', () =>
          fail(new Error('Socket transport failed')),
        );
      });
      const closed = new Promise<string>((resolve) =>
        socket.once('disconnect', resolve),
      );
      try {
        socket.connect();
        await connected;
        if (!['foreign origin', 'refresh instead of access'].includes(reason)) {
          await new Promise((resolve) => setTimeout(resolve, 200));
          expect(socket.connected).toBe(true);
          const { csrf } = await context(cookie);
          if (reason === 'logout')
            await post(auth + 'logout', cookie, csrf.logout)
              .send({})
              .expect(204);
          if (reason === 'replay') {
            await post(auth + 'refresh', cookie, csrf.refresh)
              .send({})
              .expect(200);
            await post(auth + 'refresh', cookie, csrf.refresh)
              .send({})
              .expect(401);
          }
          if (reason === 'expiry') {
            await ctx.prisma.authSession.update({
              where: { id: claims.sid },
              data: { expiresAt: new Date(Date.now() - 1000) },
            });
            await ctx.http
              .get('/api/auth/me')
              .set('Authorization', 'Bearer ' + jwt)
              .expect(401);
            await post(auth + 'refresh', cookie, csrf.refresh)
              .send({})
              .expect(401);
          }
        }
        expect(await closed).toBe('io server disconnect');
      } finally {
        socket.close();
      }
    },
    12000,
  );
  it('binds logout to the refresh cookie and closes the family', async () => {
    await seedEmployee(ctx.prisma, account);
    const { jwt, cookie } = await signIn();
    const { csrf } = await context(cookie);
    await post(auth + 'logout', cookie, csrf.refresh)
      .send({})
      .expect(403);
    await post(auth + 'logout', cookie, csrf.logout)
      .send({})
      .expect(204);
    await ctx.http
      .get('/api/auth/me')
      .set('Authorization', 'Bearer ' + jwt)
      .expect(401);
  });
  it('enforces strong Unicode policy even for legacy clients', async () => {
    await seedEmployee(ctx.prisma, account);
    const { jwt } = await signIn();
    for (const n of [14, 129, 128]) {
      await ctx.http
        .post('/api/auth/password')
        .set('Authorization', 'Bearer ' + jwt)
        .send({ currentPassword: login.password, newPassword: '🌍'.repeat(n) })
        .expect(n === 128 ? 200 : 400);
    }
    await ctx.http
      .post('/api/auth/login')
      .send({ email: login.email, password: '🌍'.repeat(128) })
      .expect(200);
  });
  it('refuses incomplete MFA on old route without migrating bcrypt, only recovery registration is authorized', async () => {
    const old = await legacyEmployee();
    const code = randomBytes(20).toString('base64url');
    await ctx.prisma.employee.update({
      where: { id: old.id },
      data: {
        mfaConfirmedAt: new Date(),
        recoveryCodes: {
          create: { hash: sha('ocw/recovery/v1:' + old.id + ':' + code) },
        },
      },
    });
    await ctx.http.post('/api/auth/login').send(login).expect(401);
    const { flow, csrf } = await context();
    const attempts = await Promise.all(
      [1, 2].map(() =>
        post(auth + 'login', flow, csrf.login).send({
          ...login,
          recoveryCode: code,
        }),
      ),
    );
    expect(attempts.map((r) => r.status)).toEqual([401, 401]);
    expect(
      attempts.filter((r) => r.body.code === 'REGISTER_REPLACEMENT'),
    ).toHaveLength(1);
    expect(attempts.every((r) => !r.body.accessToken && !r.body.employee)).toBe(
      true,
    );
    expect(await ctx.prisma.webRecoveryCode.count()).toBe(0);
    expect(await ctx.prisma.authSession.count()).toBe(0);
    const current = await ctx.prisma.employee.findUniqueOrThrow({
      where: { id: old.id },
    });
    expect(current.passwordHash).toBe(old.passwordHash);
    expect(current.recoveryRequired).toBe(true);
  });
  it('rejects demo enrolment and invalid attestation; a challenge is only consumed once', async () => {
    await seedEmployee(ctx.prisma, account);
    const { jwt, cookie } = await signIn();
    const { csrf } = await context(cookie);
    const begin = () =>
      post(auth + 'register/options', cookie, csrf.factor).set(
        'Authorization',
        'Bearer ' + jwt,
      );
    await begin().set('X-OpenClockwork-Demo', 'true').send({}).expect(403);
    const start = await begin().send({}).expect(200);
    expect(start.body.options.rp.id).toBe('clock.example.test');
    expect(start.body.options.authenticatorSelection.userVerification).toBe(
      'required',
    );
    await post(auth + 'register/finish', cookie, csrf.factor)
      .set('Authorization', 'Bearer ' + jwt)
      .send({ attestation: {}, challengeId: start.body.challengeId })
      .expect(401);
    expect(await ctx.prisma.factorTransaction.count()).toBe(0);
    expect(await ctx.prisma.webPasskey.count()).toBe(0);
  });
  it('does not allow admin promotion or a mode change without enrollment and tested recovery', async () => {
    const owner = await seedEmployee(ctx.prisma, account);
    const worker = await seedEmployee(ctx.prisma, {
      ...account,
      email: 'worker@example.test',
      personalNo: 'EMP',
      role: 'Employee',
    });
    const { jwt } = await signIn();
    const header = 'Bearer ' + jwt;
    // Simulate the policy transaction immediately before each protected
    // mutation: business logic must enforce the database state, not the UI.
    await ctx.prisma.securityPolicy.update({
      where: { id: 1 },
      data: { adminMfa: true },
    });
    try {
      const role = await ctx.http
        .put('/api/employees/' + worker.id)
        .set('Authorization', header)
        .send({ role: 'HRAdmin' })
        .expect(409);
      expect(role.body.code).toBe('MFA_SETUP_REQUIRED');
      expect(
        (
          await ctx.prisma.employee.findUniqueOrThrow({
            where: { id: worker.id },
          })
        ).role,
      ).toBe('Employee');
      await ctx.prisma.employee.update({
        where: { id: worker.id },
        data: { isActive: false },
      });
      const preview = await ctx.http
        .post('/api/installation/mode-preview')
        .set('Authorization', header)
        .send({ mode: 'Solo' })
        .expect(201);
      expect(preview.body).toMatchObject({
        allowed: false,
        blockers: ['MFA_SETUP_REQUIRED'],
      });
      const blocked = await ctx.http
        .post('/api/installation/mode')
        .set('Authorization', header)
        .send({ mode: 'Solo', revision: 0 })
        .expect(409);
      expect(blocked.body.code).toBe('MFA_SETUP_REQUIRED');
      expect(
        (
          await ctx.prisma.employee.findUniqueOrThrow({
            where: { id: owner.id },
          })
        ).role,
      ).toBe('HRAdmin');
      expect(
        await ctx.prisma.installationSettings.count({
          where: { mode: 'Solo' },
        }),
      ).toBe(0);
    } finally {
      await ctx.prisma.securityPolicy.update({
        where: { id: 1 },
        data: { adminMfa: false },
      });
    }
  });
  it('accepts at most one concurrent device proof, never a different origin or expired transfer', async () => {
    const token = 'octd_' + randomBytes(32).toString('base64url');
    const terminal = await ctx.prisma.terminal.create({
      data: {
        name: 'Concurrent',
        displayText: 'Test',
        locationLabel: 'Lab',
        enforceGeofence: false,
        isActive: true,
        devices: { create: { tokenHash: sha(token) } },
      },
      include: { devices: true },
    });
    const { flow, csrf } = await context();
    const begin = () =>
      post(devices + 'handover', flow, csrf.handover)
        .set('Authorization', 'Bearer ' + token)
        .send({})
        .expect(204);
    const pending = extract(await begin(), 'device');
    const initial = await context(pending);
    await post(
      devices + 'confirm',
      pending,
      initial.csrf.confirm,
      'https://different.example.test',
    )
      .send({})
      .expect(403);
    await ctx.prisma.terminalDevice.update({
      where: { id: terminal.devices[0].id },
      data: { pendingExpiresAt: new Date(0) },
    });
    await post(devices + 'confirm', pending, initial.csrf.confirm)
      .send({})
      .expect(401);
    await ctx.http
      .get('/api/terminals/kiosk')
      .set('Authorization', 'Bearer ' + token)
      .expect(200);
    const tickets = await Promise.all([begin(), begin()]);
    const responses = await Promise.all(
      tickets.map(async (res) => {
        const cookie = extract(res, 'device');
        const c = await context(cookie);
        return post(devices + 'confirm', cookie, c.csrf.confirm).send({});
      }),
    );
    expect(responses.map((r) => r.status).sort()).toEqual([204, 401]);
    expect(
      await ctx.prisma.terminalDevice.count({
        where: { cookieOnly: true, revokedAt: null },
      }),
    ).toBe(1);
    await ctx.http
      .get('/api/terminals/kiosk')
      .set('Authorization', 'Bearer ' + token)
      .expect(401);
  });
  it('does not duplicate a pairing code in a concurrent browser pair and does not return the device secret as JSON', async () => {
    await seedEmployee(ctx.prisma, account);
    const { jwt } = await signIn();
    const terminal = await ctx.prisma.terminal.create({
      data: {
        name: 'Pairing',
        displayText: 'Test',
        locationLabel: 'Lab',
        enforceGeofence: false,
        isActive: true,
      },
    });
    const code = await ctx.http
      .post('/api/terminals/' + terminal.id + '/pairing')
      .set('Authorization', 'Bearer ' + jwt)
      .send({})
      .expect(201);
    const { flow, csrf } = await context();
    const results = await Promise.all(
      [0, 1].map(() =>
        post(devices + 'pair', flow, csrf.pair).send({
          pairingCode: code.body.pairingCode,
        }),
      ),
    );
    expect(results.map((r) => r.status).sort()).toEqual([201, 401]);
    const success = results.find((r) => r.status === 201);
    if (!success) throw new Error('No successful device pairing');
    expect(success.body.deviceToken).toBeUndefined();
    expect(extract(success, 'device').startsWith('__Host-ocw-device=')).toBe(
      true,
    );
    expect(
      await ctx.prisma.terminalDevice.count({
        where: { cookieOnly: true, revokedAt: null },
      }),
    ).toBe(1);
  });
  it('two-step device possession survives a lost response and revocation without issuing a second identity', async () => {
    const token = 'octd_' + randomBytes(32).toString('base64url');
    const terminal = await ctx.prisma.terminal.create({
      data: {
        name: 'Synthetic',
        displayText: 'Test',
        locationLabel: 'Test',
        enforceGeofence: false,
        isActive: true,
        devices: { create: { tokenHash: sha(token) } },
      },
      include: { devices: true },
    });
    const { flow, csrf } = await context();
    const res = await post(devices + 'handover', flow, csrf.handover)
      .set('Authorization', 'Bearer ' + token)
      .send({})
      .expect(204);
    const device = extract(res, 'device');
    const c = await context(device);
    const state = () =>
      ctx.http
        .get('/api/terminals/kiosk')
        .set('Host', host)
        .set('Cookie', device)
        .set('X-OCW-CSRF', c.csrf.kiosk);
    const legacy = () =>
      ctx.http
        .get('/api/terminals/kiosk')
        .set('Authorization', 'Bearer ' + token);
    await state().expect(401);
    await legacy().expect(200);
    for (let i = 0; i < 2; i++)
      await post(devices + 'confirm', device, c.csrf.confirm)
        .send({})
        .expect(204);
    await state().expect(200);
    await legacy().expect(401);
    await ctx.http.get('/api/auth/me').set('Cookie', device).expect(401);
    expect(await ctx.prisma.terminalDevice.count()).toBe(1);
    await ctx.prisma.terminalDevice.update({
      where: { id: terminal.devices[0].id },
      data: { revokedAt: new Date() },
    });
    await post(devices + 'confirm', device, c.csrf.confirm)
      .send({})
      .expect(401);
    await state().expect(401);
  });
});
