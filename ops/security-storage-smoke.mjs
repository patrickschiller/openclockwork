import { strict as assert } from 'node:assert';
import {
  mkdir,
  readFile,
  writeFile,
  rename,
  unlink,
  readdir,
  symlink,
} from 'node:fs/promises';
import { randomBytes, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { inSecurityLab, randomKey } from './security-test-db.mjs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { activate, preflight } = require('./security-core.ts');
const { attachments } = require('./attachment-migration.ts');
const { openAttachment } = require('../apps/api/src/app/security/envelope.ts');
const { KeyRegistry } = require('../apps/api/src/app/security/keys.ts');

await inSecurityLab(async ({ env, lab, db }) => {
  const dir = join(lab, 'attachments');
  await mkdir(dir);
  const old = randomKey(),
    current = randomKey();
  Object.assign(env, {
    ATTACHMENTS_DIR: dir,
    ATTACHMENT_KEK: old,
    OCW_ENCRYPT_ATTACHMENTS: 'true',
  });
  const install = (
    await db.securityPolicy.findUniqueOrThrow({ where: { id: 1 } })
  ).installationId;
  const person = await db.employee.create({
    data: {
      personalNo: 'S',
      firstName: 'Lab',
      lastName: 'Test',
      timeModel: 'Vollzeit',
      startDate: new Date(),
      annualLeaveDays: 30,
      weeklyHours: 40,
    },
  });
  const req = await db.request.create({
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
  await mkdir(join(dir, req.id));
  const content = randomBytes(1024);
  const create = async () => {
    const storageKey = req.id + '/' + randomUUID() + '.pdf';
    await writeFile(join(dir, storageKey), content, { flag: 'wx' });
    return db.requestAttachment.create({
      data: {
        storageKey,
        requestId: req.id,
        uploadedById: person.id,
        mimeType: 'application/pdf',
        sizeBytes: content.length,
        fileName: 'Test.pdf',
      },
    });
  };
  const entry = await create();
  const live = async () =>
    db.requestAttachment.findUniqueOrThrow({ where: { id: entry.id } });
  const read = async (meta, config = env) =>
    openAttachment(
      new KeyRegistry(config),
      install,
      meta,
      await readFile(join(dir, meta.storageKey)),
    );
  const flags = ['--batch=1', '--writers-stopped', '--restore-tested'];
  const action = (operation, extra = [], hooks = {}) =>
    attachments(db, env, [operation, ...flags, ...extra], hooks);
  const abortAt = (stage) => ({
    pause: async (s) => {
      if (s === stage) throw Error('interrupted');
    },
  });
  const inspect = () => attachments(db, env, ['inspect']);
  const path = join(dir, entry.storageKey);
  const plan = await inspect();
  assert.equal(plan.plain, 1);
  assert.equal(plan.plainBytes, content.length);
  assert.equal(plan.encrypted, 0);
  assert.equal((await readdir(join(dir, req.id))).length, 1);
  await assert.rejects(action('migrate'));
  await activate(db, env, ['--writers-stopped', '--restore-tested']);
  await rename(path, path + '.missing');
  assert.equal((await inspect()).missing, 1);
  await assert.rejects(action('migrate'));
  await symlink(path + '.missing', path);
  await assert.rejects(action('migrate'));
  await unlink(path);
  await rename(path + '.missing', path);
  await assert.rejects(
    action('migrate', ['--min-free-bytes=9007199254740991']),
  );
  await assert.rejects(
    attachments(db, env, ['migrate', '--batch=2', '--writers-stopped']),
  );
  assert.ok((await read(await live())).equals(content));
  console.log(
    'PASS read-only inventory, missing or linked file, free space and confirmation gates',
  );
  await assert.rejects(
    action('migrate', [], abortAt('afterWrite')),
    /interrupted/,
  );
  assert.equal((await inspect()).pendingNew, 1);
  assert.equal((await live()).storageKey, entry.storageKey);
  await action('reconcile');
  assert.equal((await inspect()).pendingNew, 0);
  assert.equal((await readdir(join(dir, req.id))).length, 1);
  await assert.rejects(
    action('migrate', [], abortAt('afterSwitch')),
    /interrupted/,
  );
  assert.equal((await inspect()).pendingOld, 1);
  assert.notEqual((await live()).storageKey, entry.storageKey);
  assert.ok((await read(await live())).equals(content));
  assert.ok((await readFile(path)).equals(content));
  assert.equal((await action('migrate')).complete, true);
  assert.equal((await action('migrate')).processed, 0);
  await assert.rejects(readFile(path));
  console.log(
    'PASS journal before and after CAS, authenticated object, cleanup and idempotent retry',
  );
  const first = await live();
  const backup = { ...env };
  delete env.ATTACHMENT_KEK;
  env.ATTACHMENT_KEK_RING = JSON.stringify([
    { id: '1', value: old, state: 'previous' },
    { id: '2', value: current, state: 'active' },
  ]);
  const missing = {
    ...env,
    ATTACHMENT_KEK_RING: JSON.stringify([
      { id: '2', value: current, state: 'active' },
    ]),
  };
  assert.equal((await preflight(db, missing, true)).activation, 'blocked');
  await activate(db, env, ['--writers-stopped', '--restore-tested']);
  const ciphertext = await readFile(join(dir, first.storageKey));
  assert.equal((await action('rewrap')).complete, true);
  const next = await live();
  assert.equal(next.storageKey, first.storageKey);
  assert.equal(next.kekVersion, '2');
  assert.ok(!Buffer.from(next.wrappedKey).equals(first.wrappedKey));
  assert.ok(ciphertext.equals(await readFile(join(dir, next.storageKey))));
  assert.ok((await read(first, backup)).equals(content));
  assert.ok((await read(next, missing)).equals(content));
  await assert.rejects(read(first, missing));
  await assert.rejects(
    action('reencrypt', ['--id=' + entry.id], abortAt('afterSwitch')),
    /interrupted/,
  );
  assert.equal((await action('reconcile')).complete, true);
  assert.notEqual((await live()).storageKey, next.storageKey);
  assert.ok((await read(await live())).equals(content));
  console.log(
    'PASS unchanged ciphertext on KEK rotation, historical key, independent DEK replacement',
  );
  const fresh = await create();
  await assert.rejects(
    action('migrate', [], {
      pause: async (stage) => {
        if (stage === 'beforeSwitch') {
          await db.requestAttachment.delete({ where: { id: fresh.id } });
          await unlink(join(dir, fresh.storageKey));
        }
      },
    }),
  );
  assert.equal(
    await db.requestAttachment.count({ where: { id: fresh.id } }),
    0,
  );
  assert.equal((await action('reconcile')).complete, true);
  assert.equal((await readdir(join(dir, req.id))).length, 1);
  const orphan = join(dir, req.id, randomUUID() + '.pdf');
  await writeFile(orphan, content);
  assert.equal((await action('reconcile')).unreferenced, 1);
  assert.equal((await inspect()).complete, false);
  assert.ok((await readFile(orphan)).equals(content));
  console.log(
    'PASS concurrent deletion cannot resurrect data; foreign objects are reported, not deleted',
  );
});
