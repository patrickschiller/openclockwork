import type { Prisma, SecurityPolicy } from '@prisma/client';
import { KeyRegistry } from './keys';
export function configuredProfile(env: NodeJS.ProcessEnv) {
  const flag = (name: string) => {
    const value = env[name];
    if (value && value !== 'true' && value !== 'false')
      throw new Error('Invalid security flag: ' + name);
    return value === 'true';
  };
  const browserOrigin = env.OCW_BROWSER_ORIGIN || null;
  if (browserOrigin) {
    try {
      const url = new URL(browserOrigin);
      if (
        !url.hostname ||
        url.protocol !== 'https:' ||
        url.origin !== browserOrigin ||
        env.API_CORS_ORIGINS !== browserOrigin
      )
        throw new Error();
    } catch {
      throw new Error('One exact HTTPS origin required for protected browsers');
    }
  }
  const adminMfa = flag('OCW_ADMIN_MFA');
  const demo = flag('OCW_SHARED_DEMO') || env.DEMO_MODE === 'true';
  if (adminMfa && (demo || !browserOrigin))
    throw new Error(
      'Administrator MFA requires a non-demo HTTPS browser origin',
    );
  return {
    browserOrigin,
    strongPasswords: flag('OCW_STRONG_PASSWORDS'),
    adminMfa,
    encryptFiles: flag('OCW_ENCRYPT_ATTACHMENTS'),
    restrictedRole: flag('OCW_RESTRICTED_RUNTIME'),
    hardenKeys: flag('OCW_HARDEN_KEYS'),
    demo,
  };
}
export type Profile = ReturnType<typeof configuredProfile>;
export function validateProfile(
  row: SecurityPolicy,
  profile: Profile,
  keys: KeyRegistry,
) {
  if (
    !!row.keyManifest !== profile.hardenKeys ||
    (row.keyManifest && row.keyManifest !== keys.manifest) ||
    (keys.versioned.size && !row.keyManifest) ||
    row.browserOrigin !== profile.browserOrigin ||
    row.strongPasswords !== profile.strongPasswords ||
    row.adminMfa !== profile.adminMfa ||
    row.encryptFiles !== profile.encryptFiles ||
    row.restrictedRole !== profile.restrictedRole
  )
    throw new Error(
      'Security profile mismatch: run preflight and activate explicitly',
    );
  if (row.keyManifest || row.keyChecks) {
    if (
      !row.keyChecks ||
      row.keyChecks !==
        keys.reconcile(row.installationId, row.keyChecks, !row.keyManifest)
    )
      throw new Error(
        'Configured key material does not match approved versions',
      );
  }
  if (row.encryptFiles) keys.require('files');
  if (row.browserOrigin && keys.warnings.has('jwt'))
    throw new Error(
      'Protected browser requires an independent strong JWT secret',
    );
}
export async function requiredVersions(
  db: Prisma.TransactionClient,
  keys: KeyRegistry,
) {
  const issues: string[] = [];
  const files = await db.requestAttachment.findMany({
    where: { kekVersion: { not: null } },
    distinct: ['kekVersion'],
    select: { kekVersion: true },
  });
  if (files.some((f) => !f.kekVersion || !keys.find('files', f.kekVersion)))
    issues.push('files');
  if (keys.hardened) {
    const pins = await db.terminalCredential.findMany({
      where: { revokedAt: null },
      distinct: ['pepperVersion'],
      select: { pepperVersion: true },
    });
    if (pins.some((p) => !keys.find('pin', p.pepperVersion)))
      issues.push('pin');
    if (pins.length && !keys.active('audit')) issues.push('audit');
  }
  return issues;
}
