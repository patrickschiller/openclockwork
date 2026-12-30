// Reproduce #104 in a disposable local lab. Never use the caller's application DB.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { cp } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { PrismaClient } from '@prisma/client';
import safety from './db-target-safety.cjs';
import { inSecurityLab, randomKey } from './security-test-db.mjs';

const migration = '20261218210000_correction_prompts';
const role = 'ocw_test_' + randomBytes(10).toString('hex');
let created = false;

async function verify({ db, env, lab, name }) {
  const runtime = new URL(env.DATABASE_URL);
  runtime.username = role;
  runtime.password = randomKey();
  env.TERMINAL_RUNTIME_DB_ROLE = role;
  const asRuntime = { ...env, DATABASE_URL: runtime.toString() };
  const repair = [
    'repair',
    name,
    role,
    '--writers-stopped',
    '--restore-tested',
  ];
  const guard = ['node', 'ops/migration-ownership.mjs'];
  const prisma = ['./node_modules/.bin/prisma', 'migrate'];
  const deploy = [...prisma, 'deploy'];
  function run([bin, ...args], config = env, blocked) {
    const { status, stdout, stderr } = spawnSync(bin, args, {
      env: config,
      encoding: 'utf8',
    });
    const output = stdout + stderr;
    assert(
      !output.includes(runtime.password) && !output.includes('postgresql://'),
    );
    assert.equal(status, blocked ? 1 : 0, output);
    if (blocked) assert.match(output, blocked);
    return output;
  }
  const history = () => db.$queryRaw`
    SELECT id, checksum, finished_at, rolled_back_at, applied_steps_count
    FROM "_prisma_migrations" ORDER BY id`;
  const runtimeTables = () => db.$queryRaw`
    SELECT tablename FROM pg_tables WHERE schemaname='public' AND tableowner=${role} ORDER BY 1`;

  // Use the immutable migrations through 2.7.2 without requiring Git tags in CI.
  await cp('prisma', join(lab, 'prisma'), {
    recursive: true,
    filter: (path) =>
      !/^\d{14}_/.test(basename(path)) || basename(path) < migration,
  });
  run([...guard, '--legacy']);
  run([...deploy, '--config', 'ops/prisma-upgrade-baseline.config.ts'], {
    ...env,
    PRISMA_BASE_DIR: lab,
  });
  run(['node', 'ops/upgrade-smoke.mjs', 'seed']);
  run(guard);
  await db.$executeRawUnsafe(
    `CREATE ROLE ${role} LOGIN PASSWORD '${runtime.password}'`,
  );
  created = true;
  await db.$executeRawUnsafe(`GRANT USAGE, CREATE ON SCHEMA public TO ${role}`);
  await db.$executeRawUnsafe(`
    DO $$ DECLARE obj record; BEGIN
      FOR obj IN SELECT tablename FROM pg_tables WHERE schemaname='public' LOOP
        EXECUTE format('ALTER TABLE public.%I OWNER TO ${role}', obj.tablename);
      END LOOP;
    END $$`);
  const original = await history();
  assert.equal((await runtimeTables()).length, 35);
  run([...guard, '--legacy'], asRuntime, /separate migration owner/);
  // Even an unknown login name is caught by actual type ownership.
  run(
    guard,
    { ...asRuntime, TERMINAL_RUNTIME_DB_ROLE: 'other' },
    /TYPE RequestType/,
  );
  run(guard, env, /TABLE Request/);
  run([...guard, ...repair.slice(0, -1)], env, /confirmations/);
  run([...guard, 'repair', 'wrong', ...repair.slice(2)], env, /named database/);
  assert.deepEqual(await history(), original);

  // Deliberately bypass the new gate to reproduce the original failure and retry.
  run(deploy, asRuntime, /42501[\s\S]*must be owner of type "RequestType"/);
  run(deploy, asRuntime, /P3009/);
  const failed = await history();
  assert.equal(failed.length, original.length + 1);
  // A zero-step Prisma record is insufficient evidence of an untouched schema.
  await db.$executeRawUnsafe(
    'ALTER TABLE "Request" ADD COLUMN "suggestedFrom" timestamp(3)',
  );
  run([...guard, ...repair], env, /Unfinished Prisma migration/);
  assert.equal((await runtimeTables()).length, 35);
  await db.$executeRawUnsafe(
    'ALTER TABLE "Request" DROP COLUMN "suggestedFrom"',
  );
  await db.$executeRawUnsafe('CREATE TABLE public.unrelated (id int)');
  await db.$executeRawUnsafe(`ALTER TABLE public.unrelated OWNER TO ${role}`);
  run([...guard, ...repair], env, /other objects/);
  assert.equal((await runtimeTables()).length, 36, 'all transfers rolled back');
  await db.$executeRawUnsafe(
    'ALTER TABLE public.unrelated OWNER TO CURRENT_USER',
  );
  assert.match(run([...guard, ...repair]), /transfers committed: 35/);
  assert.match(run([...guard, ...repair]), /transfers committed: 0/);
  run(guard, env, /Unfinished Prisma migration/);
  assert.deepEqual(await history(), failed);

  run([...prisma, 'resolve', '--rolled-back', migration]);
  run(guard);
  run(deploy);
  run([...prisma, 'status']);
  // Also cover a site that transferred enums to the runtime as a workaround.
  await db.$executeRawUnsafe(
    `ALTER TYPE public."RequestType" OWNER TO ${role}`,
  );
  run(guard, env, /TYPE RequestType/);
  assert.match(run([...guard, ...repair]), /transfers committed: 1/);
  run(guard);
  run(['node', 'ops/configure-terminal-runtime.mjs'], {
    ...env,
    OCW_GRANT_EXISTING_ROLE: 'true',
  });
  assert.deepEqual(
    await db.$queryRaw`
    SELECT has_schema_privilege(${role},'public','CREATE') AS ddl,
      has_table_privilege(${role},'_prisma_migrations','SELECT') AS history,
      has_table_privilege(${role},'"TerminalAuditEvent"','UPDATE') AS audit,
      has_table_privilege(${role},'"TimeEntry"','SELECT') AS bookings`,
    [{ ddl: false, history: false, audit: false, bookings: true }],
  );
  run(['node', 'ops/upgrade-smoke.mjs', 'verify']);
  console.log(
    'PASS migration ownership, rollback, recovery, restricted grants and existing data',
  );
}

try {
  await inSecurityLab(verify, { migrate: false });
} finally {
  // Role ownership disappears with the temporary database.
  if (created) {
    const admin = new PrismaClient({
      datasourceUrl: safety.assertE2eTarget().adminUrl,
    });
    try {
      await admin.$executeRawUnsafe(`DROP ROLE ${role}`);
    } finally {
      await admin.$disconnect();
    }
  }
}
