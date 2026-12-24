// Local integration checks never reuse the caller's application or E2E database.
import { PrismaClient } from '@prisma/client';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import safety from './db-target-safety.cjs';

export const randomKey = () => randomBytes(32).toString('base64url');

export async function inSecurityLab(
  run,
  { migrate = true, restore = false } = {},
) {
  const { databaseUrl } = safety.assertE2eTarget();
  const address = new URL(databaseUrl);
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(address.hostname))
    throw Error('Local test PostgreSQL only');
  const admin = new URL(process.env.E2E_ADMIN_DATABASE_URL || address);
  admin.pathname = '/postgres';
  const client = new PrismaClient({ datasourceUrl: admin.toString() });
  const name =
    (restore ? 'openclockwork_test_restore_' : 'openclockwork_test_sec') +
    randomBytes(8).toString('hex');
  address.pathname = '/' + name;
  const lab = await mkdtemp(join(tmpdir(), 'ocw-test-'));
  const env = {
    PATH: process.env.PATH,
    TMPDIR: lab,
    TZ: 'Europe/Berlin',
    NODE_ENV: 'test',
    DATABASE_URL: address.toString(),
    E2E_DATABASE_URL: address.toString(),
    JWT_SECRET: randomKey(),
    ERP_API_KEY: randomKey(),
    CRON_API_KEY: randomKey(),
    TERMINAL_QR_SECRET: randomKey(),
    ATTACHMENTS_DIR: lab,
    API_BIND_ADDRESS: '127.0.0.1',
    OCW_HARDEN_KEYS: 'true',
    OCW_STRONG_PASSWORDS: 'true',
  };
  const db = new PrismaClient({ datasourceUrl: env.DATABASE_URL });
  let created = false;
  try {
    await client.$executeRawUnsafe('CREATE DATABASE "' + name + '"');
    created = true;
    if (migrate)
      execFileSync('./node_modules/.bin/prisma', ['migrate', 'deploy'], {
        env,
        stdio: 'ignore',
      });
    return await run({ env, lab, db, name });
  } finally {
    await db.$disconnect();
    try {
      if (created)
        await client.$executeRawUnsafe(
          'DROP DATABASE "' + name + '" WITH (FORCE)',
        );
    } finally {
      await client.$disconnect();
      await rm(lab, { recursive: true, force: true });
    }
  }
}
