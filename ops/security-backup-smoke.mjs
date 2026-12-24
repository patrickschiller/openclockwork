// Requires restic 0.20.0, PostgreSQL 16 CLI and an isolated local test server.
import { hash as hashPassword } from 'argon2';
import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { readFile, mkdir, writeFile, readdir, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { backupCommand } from './security-backup.mjs';
import { canonicalEvent } from './terminal-audit-chain.mjs';
import { inSecurityLab, randomKey } from './security-test-db.mjs';
const require = createRequire(import.meta.url);
const { activate } = require('./security-core.ts');
const { attachments } = require('./attachment-migration.ts');
const flags = ['--writers-stopped', '--restore-tested'];
const doBackup = (env, path) =>
  backupCommand(env, ['create', path, '--writers-stopped', '--keys-escrowed']);
const restore = (env, path) =>
  backupCommand(env, ['restore', path, '--isolated', '--keys-restored']);
const digest = () =>
  'sha256:' + createHash('sha256').update(randomKey()).digest('hex');
const step = async (db, env, action) =>
  attachments(db, env, [action, '--batch=5', ...flags]);
await inSecurityLab(async ({ db, env, lab, name }) => {
  const dir = join(lab, 'files'),
    repo = join(lab, 'repo'),
    pwd = join(lab, 'password');
  const receipts = join(lab, 'receipts');
  await mkdir(receipts);
  const first = join(receipts, 'first.receipt'),
    second = join(receipts, 'second.receipt');
  const key1 = randomKey(),
    key2 = randomKey();
  const anchor = join(lab, 'independent-anchor.json');
  await mkdir(dir);
  await mkdir(repo);
  await writeFile(pwd, randomKey(), { mode: 0o600 });
  Object.assign(env, {
    ATTACHMENTS_DIR: dir,
    ATTACHMENT_KEK: key1,
    OCW_ENCRYPT_ATTACHMENTS: 'true',
    TERMINAL_AUDIT_KEY: randomKey(),
    OCW_AUDIT_ANCHOR: anchor,
    OCW_KEY_ESCROW_ID: 'escrow-1',
    OCW_PRIVATE_CONFIG_ID: 'private-1',
    OCW_API_DIGEST: digest(),
    OCW_WEB_DIGEST: digest(),
    OCW_DB_DIGEST: digest(),
    OCW_SOURCE_VERSION: '2.10.0',
    RESTIC_REPOSITORY: repo,
    RESTIC_PASSWORD_FILE: pwd,
  });
  if (process.env.OCW_TEST_RUNTIME_ROLE) {
    env.OCW_RUNTIME_ROLE = process.env.OCW_TEST_RUNTIME_ROLE;
    env.OCW_RESTRICTED_RUNTIME = 'true';
    execFileSync(process.execPath, ['ops/configure-terminal-runtime.mjs'], {
      env: {
        ...env,
        OCW_GRANT_EXISTING_ROLE: 'true',
        TERMINAL_RUNTIME_DB_ROLE: env.OCW_RUNTIME_ROLE,
      },
      stdio: 'pipe',
    });
  }
  execFileSync('restic', ['--no-cache', 'init'], {
    env: { PATH: env.PATH, RESTIC_PASSWORD_FILE: pwd, RESTIC_REPOSITORY: repo },
    stdio: 'ignore',
  });
  await activate(db, env, [...flags, '--empty-installation']);
  const person = await db.employee.create({
    data: {
      personalNo: 'B',
      firstName: 'Synthetic',
      lastName: 'Backup',
      timeModel: 'Vollzeit',
      startDate: new Date(),
      annualLeaveDays: 30,
      weeklyHours: 40,
      role: 'HRAdmin',
      email: 'backup@example.test',
      passwordHash: await hashPassword(randomKey()),
    },
  });
  await db.timeEntry.create({
    data: { employeeId: person.id, clockIn: new Date() },
  });
  const request = await db.request.create({
    data: {
      employeeId: person.id,
      type: 'SpecialLeave',
      status: 'Submitted',
      workflowState: 'PendingManager',
      from: new Date(),
      to: new Date(),
      calculatedDays: 1,
      reason: 'Synthetic',
    },
  });
  await mkdir(join(dir, request.id));
  const content = Buffer.from(
    'Synthetic backup object, not real data. ' + randomKey(),
  );
  const seed = async () => {
    const storageKey = request.id + '/' + randomUUID() + '.pdf';
    await writeFile(join(dir, storageKey), content, { flag: 'wx' });
    return db.requestAttachment.create({
      data: {
        storageKey,
        requestId: request.id,
        uploadedById: person.id,
        mimeType: 'application/pdf',
        sizeBytes: content.length,
        fileName: 'Test.pdf',
      },
    });
  };
  await seed();
  await step(db, env, 'migrate');
  await seed();
  const audit = {
    sequence: 1n,
    keyVersion: '1',
    id: randomUUID(),
    occurredAt: new Date(),
    event: 'fixture',
    result: 'OK',
    previousHash: '0'.repeat(64),
  };
  const canonicalPayload = canonicalEvent(audit);
  const hash = createHmac('sha256', env.TERMINAL_AUDIT_KEY)
    .update(audit.previousHash + '\n' + canonicalPayload)
    .digest('hex');
  await db.terminalAuditEvent.create({
    data: { ...audit, canonicalPayload, hash },
  });
  await writeFile(
    anchor,
    JSON.stringify({
      format: 1,
      database: name,
      head: { sequence: '1', hash },
    }),
  );
  const backupEnv = { ...env };
  assert.equal((await doBackup(env, first)).complete, true);
  assert.equal((await readdir(dir)).length, 1);
  assert.ok(!(await readFile(first, 'utf8')).includes(key1));
  assert.ok(!(await readFile(first, 'utf8')).includes(name));
  const original = await readFile(first);
  console.log(
    'PASS verified encrypted generation, one plaintext legacy object plus one encrypted object',
  );
  const tools = join(lab, 'bin');
  await mkdir(tools);
  // Failure injection affects only child processes in this lab.
  const fake = async (name, body) =>
    writeFile(join(tools, name), '#!/bin/sh\n' + body + '\n', { mode: 0o700 });
  const incomplete = join(receipts, 'partial.receipt');
  const bad = { ...env, PATH: tools + ':' + env.PATH };
  await fake(
    'pg_dump',
    'if [ "$1" = "--version" ]; then echo "pg_dump 16.0"; exit 0; fi\nprintf partial; exit 1',
  );
  await assert.rejects(doBackup(bad, incomplete));
  await unlink(join(tools, 'pg_dump'));
  const actual = execFileSync('/bin/sh', ['-c', 'command -v restic'], {
    env: { PATH: env.PATH },
  })
    .toString()
    .trim();
  assert.ok(/^\/[A-Za-z0-9._/-]+$/.test(actual));
  for (const refuse of ['attachments', 'check']) {
    await fake(
      'restic',
      'case " $* " in *" ' +
        refuse +
        ' "*) exit 3;; esac\nexec "' +
        actual +
        '" "$@"',
    );
    await assert.rejects(doBackup(bad, incomplete));
    await assert.rejects(readFile(incomplete));
    assert.ok(original.equals(await readFile(first)));
  }
  await assert.rejects(
    doBackup({ ...env, OCW_KEY_ESCROW_ID: undefined }, incomplete),
  );
  await assert.rejects(
    doBackup({ ...env, OCW_AUDIT_ANCHOR: undefined }, incomplete),
  );
  console.log(
    'PASS producer failure, failed partial copy, failed check, missing escrow/anchor: no receipt',
  );
  await step(db, env, 'migrate');
  delete env.ATTACHMENT_KEK;
  env.ATTACHMENT_KEK_RING = JSON.stringify([
    { id: '1', value: key1, state: 'previous' },
    { id: '2', value: key2, state: 'active' },
  ]);
  env.OCW_KEY_ESCROW_ID = 'escrow-2';
  await activate(db, env, flags);
  await step(db, env, 'rewrap');
  assert.equal((await doBackup(env, second)).complete, true);
  await assert.rejects(doBackup(env, first));
  await assert.rejects(restore({ ...env, NODE_ENV: 'production' }, second));
  await assert.rejects(restore(env, second));
  for (const [src, receipt] of [
    [backupEnv, first],
    [env, second],
  ])
    await inSecurityLab(
      async ({ env: destination, lab: target, db: restored }) => {
        const folder = join(target, 'empty');
        await mkdir(folder);
        const out = {
          ...src,
          DATABASE_URL: destination.DATABASE_URL,
          E2E_DATABASE_URL: destination.E2E_DATABASE_URL,
          ATTACHMENTS_DIR: folder,
        };
        await writeFile(join(folder, 'sentinel'), 'nonempty');
        await assert.rejects(restore(out, receipt));
        await unlink(join(folder, 'sentinel'));
        await assert.rejects(
          restore(
            {
              ...out,
              ATTACHMENT_KEK: undefined,
              ATTACHMENT_KEK_RING: undefined,
            },
            receipt,
          ),
        );
        // Same identifier, different material. A failed check must still
        // leave this empty target usable for the correct recovery attempt.
        await assert.rejects(
          restore({ ...out, JWT_SECRET: randomKey() }, receipt),
        );
        await assert.rejects(
          restore({ ...out, ERP_API_KEY: randomKey() }, receipt),
        );
        assert.deepEqual(await readdir(folder), []);
        const result = await restore(out, receipt);
        assert.ok(result.isolatedRestore && !result.productionRelease);
        assert.equal(result.audit, 'verified');
        assert.equal(result.objects, 2);
        assert.equal(
          await restored.employee.count({
            where: { id: person.id, role: 'HRAdmin' },
          }),
          1,
        );
        assert.equal(
          await restored.timeEntry.count({
            where: { employeeId: person.id, clockOut: null },
          }),
          1,
        );
        assert.equal(
          await restored.requestAttachment.count({
            where: { kekVersion: receipt === first ? '1' : '2' },
          }),
          receipt === first ? 1 : 2,
        );
        await assert.rejects(restore(out, receipt));
        console.log(
          'PASS isolated generation ' +
            (receipt === first ? 1 : 2) +
            ': identities, role grants, open timer, files and external audit anchor',
        );
      },
      { migrate: false, restore: true },
    );
});
