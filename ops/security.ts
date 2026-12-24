import { KeyRegistry } from '../apps/api/src/app/security/keys';
import { configuredProfile } from '../apps/api/src/app/security/profile';
import { PrismaClient } from '@prisma/client';
import { activate, preflight } from './security-core';

const db = new PrismaClient({ log: [] });
async function run() {
  const [command, ...args] = process.argv.slice(2);
  if (command === 'validate-keys' && !args.length) {
    const keys = new KeyRegistry(process.env);
    const profile = configuredProfile(process.env);
    if (profile.encryptFiles) keys.require('files');
    if (profile.browserOrigin && keys.warnings.has('jwt'))
      throw Error('Protected browser prerequisites');
    if (keys.versioned.size && !profile.hardenKeys)
      throw Error('Key profile not selected');
    return;
  }
  const shared = ['--restore-tested', '--incident'];
  const allowed =
    command === 'preflight'
      ? [...shared, '--require-activation', '--runtime']
      : [
          ...shared,
          '--writers-stopped',
          '--empty-installation',
          '--domain-recovery-tested',
        ];
  if (
    args.some((arg) => !allowed.includes(arg)) ||
    new Set(args).size !== args.length
  )
    throw Error('Unexpected switch');
  if (command === 'preflight') {
    const report = await preflight(
      db,
      process.env,
      args.includes('--restore-tested'),
      args.includes('--incident'),
    );
    console.log(JSON.stringify(report, null, 2));
    if (args.includes('--runtime') && report.checks.protectedRole !== 'ready')
      process.exitCode = 2;
    if (
      report.baseUpgrade !== 'ready' ||
      (args.includes('--require-activation') && report.activation !== 'ready')
    )
      process.exitCode = 2;
  } else if (command === 'activate') {
    console.log(JSON.stringify(await activate(db, process.env, args)));
  } else throw new Error('Unknown command');
}

run()
  .catch((err: unknown) => {
    const message =
      err instanceof Error &&
      /^(Key configuration: (jwt|qr|erp|cron|pin|audit|files) — |One exact HTTPS origin required|Invalid security flag: )/.test(
        err.message,
      )
        ? err.message
        : 'Check profile, schema, role, replica reports, backup and recovery prerequisites';
    console.error('Security operation blocked: ' + message);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
