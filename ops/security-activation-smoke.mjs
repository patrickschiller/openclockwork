// Empty local PostgreSQL only. No account from an existing installation is used.
import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { inSecurityLab, randomKey } from './security-test-db.mjs';

const require = createRequire(import.meta.url);
const { preflight, activate } = require('./security-core.ts');
const { KeyRegistry } = require('../apps/api/src/app/security/keys.ts');
const { hashPassword } = require('../apps/api/src/app/security/passwords.ts');
const {
  configuredProfile,
  validateProfile,
} = require('../apps/api/src/app/security/profile.ts');
const hash = (text) => createHash('sha256').update(text).digest('hex');
const flags = ['--writers-stopped', '--restore-tested'];
const now = new Date();
const origin = 'https://clock.example.test';
const replacement = 'https://clock2.example.test';
const fresh = async (db, env) =>
  activate(db, env, ['--empty-installation', '--writers-stopped']);
await inSecurityLab(async ({ db, lab, env }) => {
  const original = env.JWT_SECRET,
    upcoming = randomKey();
  const report = async (config) => preflight(db, config, true);
  const policy = () =>
    db.securityPolicy.findUniqueOrThrow({ where: { id: 1 } });
  const sources = {
    ...env,
    TERMINAL_PIN_PEPPER: randomKey(),
    TERMINAL_AUDIT_KEY: randomKey(),
    OCW_BROWSER_ORIGIN: origin,
    API_CORS_ORIGINS: origin,
  };
  const getKeys = (env) => new KeyRegistry(env);
  const check = async (cfg) =>
    validateProfile(await policy(), configuredProfile(cfg), getKeys(cfg));
  await assert.rejects(activate(db, sources, []));
  await assert.rejects(activate(db, sources, ['--restore-tested']));
  await assert.rejects(
    activate(db, { ...sources, OCW_ADMIN_MFA: 'true' }, flags),
  );
  await fresh(db, sources);
  await check(sources);
  await assert.rejects(check({ ...sources, OCW_STRONG_PASSWORDS: '' }));
  await assert.rejects(check({ ...sources, JWT_SECRET: randomKey() }));
  await assert.rejects(
    activate(db, { ...sources, OCW_BROWSER_ORIGIN: '' }, flags),
  );
  assert.equal(
    (await report({ ...sources, JWT_SECRET: randomKey() })).checks.keyBindings,
    'blocked',
  );
  const file = join(lab, 'replicas.json');
  const ring = (entries) => ({
    ...sources,
    JWT_SECRET: undefined,
    JWT_SECRET_RING: JSON.stringify(entries),
    OCW_REPLICA_IDS: 'a,b,c',
    OCW_REPLICA_ID: 'a',
  });
  const announce = async (cfg) => {
    const reports = [];
    for (const id of ['a', 'b', 'c'])
      reports.push((await report({ ...cfg, OCW_REPLICA_ID: id })).report);
    await writeFile(file, JSON.stringify(reports), { mode: 0o600 });
    return { ...cfg, OCW_REPLICA_REPORTS: file };
  };
  const old = { id: '1', value: original, state: 'active' };
  const next = { id: '2', value: upcoming, state: 'next' };
  const pending = ring([old, next]);
  const cutover = ring([
    {
      ...old,
      state: 'previous',
      until: new Date(Date.now() + 3600000).toISOString(),
    },
    { ...next, state: 'active' },
  ]);
  await assert.rejects(activate(db, pending, flags));
  assert.equal(
    (await report(await announce(cutover))).checks.keyTransition,
    'blocked',
  );
  await assert.rejects(
    activate(db, await announce(cutover), flags),
    'Multi-replica issuance requires a distribution step',
  );
  const announced = await announce(pending);
  assert.equal((await report(announced)).checks.peers, 'ready');
  const reports = JSON.parse(await readFile(file, 'utf8'));
  for (const stale of [
    { revision: 999 },
    { issuedAt: Date.now() - 1_000_000 },
    { version: '2.9.0' },
    { installation: 'unrelated' },
  ]) {
    await writeFile(
      file,
      JSON.stringify([{ ...reports[0], ...stale }, ...reports.slice(1)]),
    );
    assert.equal((await report(announced)).checks.peers, 'blocked');
    await assert.rejects(activate(db, announced, flags));
  }
  await writeFile(file, JSON.stringify(reports));
  await activate(db, announced, flags);
  assert.equal(
    (await report(announced)).checks.peers,
    'blocked',
    'Reports are invalid after any policy change',
  );
  assert.equal(getKeys(pending).find('jwt', '2'), undefined);
  await assert.rejects(
    activate(db, { ...cutover, OCW_REPLICA_REPORTS: file }, flags),
  );
  const active = await announce(cutover);
  await activate(db, active, flags);
  await check(active);
  await assert.rejects(check(pending));
  const reportText = JSON.stringify(await report(active));
  const recycling = ring([
    { ...old, state: 'next' },
    { ...next, state: 'active' },
  ]);
  assert.equal(
    (await report(await announce(recycling))).checks.keyTransition,
    'blocked',
  );
  await assert.rejects(activate(db, await announce(recycling), flags));
  for (const secret of [
    original,
    upcoming,
    sources.DATABASE_URL,
    sources.ERP_API_KEY,
    sources.TERMINAL_QR_SECRET,
    lab,
    ...Object.values(getKeys(active).bindings((await policy()).installationId)),
  ])
    assert.ok(!reportText.includes(secret), 'secret-free report');
  const person = await db.employee.create({
    data: {
      personalNo: 'PIN',
      firstName: 'Lab',
      lastName: 'Pin',
      timeModel: 'Vollzeit',
      startDate: now,
      annualLeaveDays: 28,
      weeklyHours: 40,
      terminalCredential: {
        create: { pinHash: 'not-a-login', pepperVersion: '1' },
      },
    },
  });
  const pinRevoked = {
    ...cutover,
    TERMINAL_PIN_PEPPER: undefined,
    TERMINAL_PIN_PEPPER_RING: JSON.stringify([
      { id: '1', state: 'revoked' },
      { id: '2', state: 'active', value: randomKey() },
    ]),
  };
  const revoked = await announce(pinRevoked);
  await assert.rejects(activate(db, revoked, flags));
  await activate(db, revoked, [...flags, '--incident']);
  assert.ok(
    (
      await db.terminalCredential.findUniqueOrThrow({
        where: { employeeId: person.id },
      })
    ).revokedAt,
  );
  await assert.rejects(
    activate(db, await announce(cutover), [...flags, '--incident']),
  );
  console.log(
    'PASS three replicas, distribution, stale reports, wrong bytes, no implicit downgrade, PIN incident and secret-free output',
  );
});

for (const mode of ['Team', 'Solo'])
  await inSecurityLab(async ({ db, lab, env }) => {
    Object.assign(env, {
      OCW_BROWSER_ORIGIN: origin,
      API_CORS_ORIGINS: origin,
    });
    await fresh(db, env);
    const admin = { ...env, OCW_ADMIN_MFA: 'true' };
    const data = {
      firstName: 'Synthetic',
      lastName: 'Account',
      role: 'HRAdmin',
      timeModel: 'Vollzeit',
      startDate: now,
      annualLeaveDays: 30,
      weeklyHours: 40,
      passwordHash: await hashPassword(randomKey()),
      mfaConfirmedAt: now,
    };
    const owner = await db.employee.create({
      data: { ...data, personalNo: 'ONE', email: 'one@example.invalid' },
    });
    const other = await db.employee.create({
      data: { ...data, personalNo: 'TWO', email: 'two@example.invalid' },
    });
    const settings = {
      mode,
      ownerEmployeeId: mode === 'Solo' ? owner.id : null,
      setupCompleted: true,
    };
    await db.installationSettings.upsert({
      where: { id: 1 },
      create: settings,
      update: settings,
    });
    const timer = await db.timeEntry.create({
      data: { employeeId: owner.id, clockIn: now },
    });
    const output = join(lab, 'one-use');
    const run = (target, email, status, config = admin) => {
      const r = spawnSync(
        process.execPath,
        [
          '--import',
          'tsx',
          'ops/recover-factor.ts',
          target.id,
          email,
          output,
          '--confirm-factor-loss',
        ],
        { env: config, encoding: 'utf8', timeout: 30000 },
      );
      assert.equal(r.status, status);
      assert.ok(
        !r.stdout.includes(email) &&
          !r.stderr.includes(email) &&
          !r.stdout.includes(target.id),
      );
      return r;
    };
    run(other, other.email, 1);
    run(owner, 'unknown@example.invalid', 1);
    run(owner, owner.email, 1, { ...env, OCW_SHARED_DEMO: 'true' });
    await assert.rejects(activate(db, admin, flags));
    await db.employee.update({
      where: { id: other.id },
      data: { isActive: false },
    });
    await db.webPasskey.create({
      data: {
        id: randomKey(),
        employeeId: owner.id,
        publicKey: Buffer.from('non-credential'),
        counter: 0,
        rpId: new URL(origin).hostname,
        lastUsedAt: now,
      },
    });
    await db.webRecoveryCode.create({
      data: { hash: hash(randomKey()), employeeId: owner.id },
    });
    await assert.rejects(activate(db, admin, flags));
    await db.employee.update({
      where: { id: owner.id },
      data: { recoveryVerifiedAt: now },
    });
    await activate(db, admin, flags);
    const moved = {
      ...admin,
      OCW_BROWSER_ORIGIN: replacement,
      API_CORS_ORIGINS: replacement,
    };
    await assert.rejects(activate(db, moved, flags));
    await activate(db, moved, [...flags, '--domain-recovery-tested']);
    await db.authSession.create({
      data: {
        employeeId: owner.id,
        refreshTokenHash: hash(randomKey()),
        expiresAt: new Date(Date.now() + 60000),
      },
    });
    const logs = run(owner, owner.email, 0, moved);
    const code = (await readFile(output, 'utf8')).trim();
    assert.ok(
      code.length >= 30 &&
        !logs.stdout.includes(code) &&
        !logs.stderr.includes(code),
    );
    assert.equal((await stat(output)).mode & 0o777, 0o600);
    run(owner, owner.email, 1, moved);
    const state = await db.employee.findUniqueOrThrow({
      where: { id: owner.id },
    });
    assert.equal(state.passwordHash, owner.passwordHash);
    assert.equal(state.recoveryRequired, true);
    assert.equal(state.role, owner.role);
    assert.equal(state.authVersion, owner.authVersion + 1);
    assert.equal(await db.authSession.count({ where: { revokedAt: null } }), 0);
    assert.equal(await db.employee.count(), 2);
    assert.deepEqual(await db.timeEntry.findMany(), [timer]);
    assert.equal(
      await db.accountSecurityEvent.count({
        where: { kind: 'EmergencyReenrollment' },
      }),
      1,
    );
    const codes = await db.webRecoveryCode.findMany();
    assert.equal(codes.length, 1);
    assert.equal(
      codes[0].hash,
      hash('ocw/recovery/v1:' + owner.id + ':' + code),
    );
    assert.ok(
      codes[0].emergency &&
        codes[0].expiresAt > now &&
        codes[0].expiresAt.getTime() - Date.now() <= 600000,
    );
    console.log(
      'PASS ' +
        mode +
        ' operator recovery, mandatory factor readiness, domain confirmation, session revocation and preservation',
    );
  });
