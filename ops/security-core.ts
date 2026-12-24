import type { Prisma, PrismaClient, SecurityPolicy } from '@prisma/client';
import { readFile, readdir, statfs, lstat } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { assertRestrictedRole } from '../apps/api/src/app/prisma/runtime-role';
import { KeyRegistry } from '../apps/api/src/app/security/keys';
import {
  configuredProfile,
  requiredVersions,
} from '../apps/api/src/app/security/profile';

type Tx = Prisma.TransactionClient;
const validId = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,39}$/;
const refuse = () => {
  throw new Error('Prerequisites not satisfied');
};
const states = (ready: boolean) => (ready ? 'ready' : 'blocked');
const maxReportAge = 15 * 60 * 1000;
export function approval(
  keys: KeyRegistry,
  env: NodeJS.ProcessEnv,
  reports: unknown,
  policy: SecurityPolicy | null,
  version: string,
) {
  const replicas = (env.OCW_REPLICA_IDS || 'single').split(',');
  if (
    replicas.some((id) => !validId.test(id)) ||
    new Set(replicas).size !== replicas.length
  )
    return false;
  if (!replicas.includes(env.OCW_REPLICA_ID || 'single')) return false;
  if (replicas.length === 1 && !reports) return true;
  if (!Array.isArray(reports) || reports.length !== replicas.length)
    return false;
  const now = Date.now();
  return (
    !!policy &&
    replicas.every((id) =>
      reports.some(
        (r) =>
          r?.replica === id &&
          r?.manifest === keys.manifest &&
          r?.profile === JSON.stringify(configuredProfile(env)) &&
          r?.revision === policy.revision &&
          r?.installation === policy.installationId &&
          r?.version === version &&
          Number.isSafeInteger(r?.issuedAt) &&
          r.issuedAt <= now + 30000 &&
          now - r.issuedAt < maxReportAge,
      ),
    )
  );
}
export async function inspectFiles(
  base: string,
  rows: {
    storageKey: string;
    sizeBytes: number;
    storageFormat: string;
    kekVersion: string | null;
  }[],
  keys: KeyRegistry,
) {
  const stats = {
    plain: 0,
    encrypted: 0,
    unknown: 0,
    missing: 0,
    unreadable: 0,
    originalBytes: 0,
    plainBytes: 0,
    encryptedBytes: 0,
    missingBytes: 0,
    reserveBytes: 0,
    freeBytes: 0,
    available: false,
  };
  const root = resolve(base);
  const space = (await lstat(root).catch(() => null))?.isDirectory()
    ? await statfs(root).catch(() => null)
    : null;
  if (space) {
    stats.available = true;
    stats.freeBytes = space.bavail * space.bsize;
  }
  for (const row of rows) {
    stats.originalBytes += row.sizeBytes;
    const encrypted = row.storageFormat === 'aes256gcm-kw-v1';
    if (encrypted) {
      stats.encrypted++;
      stats.encryptedBytes += row.sizeBytes;
      if (!row.kekVersion || !keys.find('files', row.kekVersion))
        stats.unreadable++;
    } else if (row.storageFormat === 'plain-v1' && !row.kekVersion) {
      stats.plain++;
      stats.plainBytes += row.sizeBytes;
    } else stats.unknown++;
    const path = resolve(root, row.storageKey);
    const parent = dirname(path);
    if (
      dirname(parent) !== root ||
      parent === root ||
      !(await lstat(parent).catch(() => null))?.isDirectory()
    ) {
      stats.missing++;
      stats.missingBytes += row.sizeBytes;
      continue;
    }
    const meta = await lstat(path).catch(() => null);
    if (
      !meta?.isFile() ||
      meta.nlink !== 1 ||
      meta.size !== row.sizeBytes + (encrypted ? 28 : 0)
    ) {
      stats.missing++;
      stats.missingBytes += row.sizeBytes;
    }
  }
  stats.reserveBytes =
    Math.ceil((stats.plainBytes + 28 * stats.plain) * 1.1) + 16 * 1024 * 1024;
  return stats;
}
async function inspectDatabase(tx: Tx) {
  // Identifiers in the following queries are fixed, not operator input.
  const [schema] = await tx.$queryRawUnsafe<
    Array<{
      baseline: boolean;
      policy: boolean;
      history: boolean;
      empty: boolean;
      owner: boolean;
      canRead: boolean;
      unsafe: boolean;
    }>
  >(`
    SELECT to_regclass('"InstallationSettings"') IS NOT NULL AND to_regclass('"ShiftPlan"') IS NOT NULL AS baseline,
      to_regclass('"SecurityPolicy"') IS NOT NULL AS policy,
      to_regclass('"_prisma_migrations"') IS NOT NULL AS history,
      NOT EXISTS(SELECT FROM pg_class WHERE relnamespace=current_schema()::regnamespace AND relkind IN ('r','p')) AS empty,
      pg_has_role(r.oid,d.datdba,'MEMBER') AS owner,
      coalesce(has_table_privilege(r.oid,to_regclass('"_prisma_migrations"'),'SELECT'),false) AS "canRead",
      (r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolbypassrls OR r.rolreplication
       OR pg_has_role(r.oid,d.datdba,'MEMBER') OR has_schema_privilege(current_schema(),'CREATE')
       OR EXISTS(SELECT FROM pg_auth_members WHERE member=r.oid)
       OR EXISTS(SELECT FROM pg_class WHERE relnamespace=current_schema()::regnamespace AND relowner=r.oid)
       OR COALESCE(has_table_privilege(r.oid,to_regclass('"TerminalAuditEvent"'),'UPDATE,DELETE,TRUNCATE'),true)
       OR NOT COALESCE(has_table_privilege(r.oid,to_regclass('"TerminalAuditEvent"'),'SELECT'),false)
       OR NOT COALESCE(has_table_privilege(r.oid,to_regclass('"TerminalAuditEvent"'),'INSERT'),false)) AS unsafe
    FROM pg_roles r JOIN pg_database d ON d.datname=current_database() WHERE r.rolname=current_user`);
  const migrations = (await readdir('prisma/migrations'))
    .filter((n) => /^(?:\d{14}|0001)_/.test(n))
    .sort();
  const applied = schema.canRead
    ? await tx.$queryRawUnsafe<Array<{ migration_name: string; ok: boolean }>>(
        'SELECT migration_name, finished_at IS NOT NULL AS ok FROM "_prisma_migrations" WHERE rolled_back_at IS NULL',
      )
    : [];
  const pending =
    schema.canRead || schema.empty
      ? migrations.filter(
          (m) => !applied.some((a) => a.migration_name === m && a.ok),
        )
      : null;
  const consistent =
    (schema.empty || (schema.baseline && schema.history)) &&
    !applied.some((a) => !a.ok || !migrations.includes(a.migration_name));
  const mode = schema.baseline
    ? ((await tx.installationSettings.findFirst({ select: { mode: true } }))
        ?.mode ?? 'Team')
    : 'empty';
  const policy = schema.policy
    ? await tx.securityPolicy.findUniqueOrThrow({ where: { id: 1 } })
    : null;
  const rows = schema.baseline
    ? await tx.$queryRawUnsafe<
        Array<{
          storageKey: string;
          sizeBytes: number;
          storageFormat: string;
          kekVersion: string | null;
        }>
      >(
        schema.policy
          ? 'SELECT "storageKey","sizeBytes","storageFormat","kekVersion" FROM "RequestAttachment"'
          : `SELECT "storageKey","sizeBytes",'plain-v1' AS "storageFormat",NULL AS "kekVersion" FROM "RequestAttachment"`,
      )
    : [];
  const required = schema.baseline
    ? await tx.$queryRawUnsafe<Array<{ purpose: string; id: string }>>(
        `SELECT DISTINCT 'pin' AS purpose,"pepperVersion" AS id FROM "TerminalCredential" WHERE "revokedAt" IS NULL
    UNION SELECT DISTINCT 'audit',"keyVersion" FROM "TerminalAuditEvent"`,
      )
    : [];
  return { schema, policy, rows, required, mode, pending, consistent };
}
function downgrade(
  old: SecurityPolicy | null,
  p: ReturnType<typeof configuredProfile>,
) {
  return (
    !!old &&
    ((!!old.keyManifest && !p.hardenKeys) ||
      (!!old.browserOrigin && !p.browserOrigin) ||
      (old.encryptFiles && !p.encryptFiles) ||
      (old.strongPasswords && !p.strongPasswords) ||
      (old.restrictedRole && !p.restrictedRole) ||
      (old.adminMfa && !p.adminMfa))
  );
}

function assertKeyTransition(
  old: SecurityPolicy,
  keys: KeyRegistry,
  env: NodeJS.ProcessEnv,
  incident: boolean,
) {
  const prior = JSON.parse(old.keyManifest ?? '[]') as {
    purpose: 'jwt' | 'qr' | 'cron' | 'erp' | 'pin' | 'audit' | 'files';
    state: string;
    id: string;
    until?: string;
  }[];
  const next = JSON.parse(keys.manifest) as typeof prior;
  for (const entry of prior) {
    const current = next.find(
      (item) => item.purpose === entry.purpose && item.id === entry.id,
    );
    if (entry.state === 'revoked' && current?.state !== 'revoked') refuse();
    if (
      entry.state === 'previous' &&
      entry.until &&
      current?.until &&
      Date.parse(current.until) > Date.parse(entry.until)
    )
      refuse();
    if (
      entry.state === 'active' &&
      !incident &&
      current?.state !== 'active' &&
      current?.state !== 'previous'
    )
      refuse();
    if (
      entry.state === 'previous' &&
      (current?.state === 'active' || current?.state === 'next')
    )
      refuse();
  }
  // Once a key has stopped issuing, never restart it under another state.
  if ((env.OCW_REPLICA_IDS || '').includes(',') && prior.length && !incident) {
    for (const issuer of next.filter((v) => v.state === 'active')) {
      if (
        !prior.some(
          (v) =>
            v.purpose === issuer.purpose &&
            v.id === issuer.id &&
            ['active', 'next'].includes(v.state),
        )
      )
        refuse();
    }
  }
  const newRevocations = next.filter(
    (k) =>
      k.state === 'revoked' &&
      !prior.some(
        (x) =>
          x.purpose === k.purpose && x.id === k.id && x.state === 'revoked',
      ),
  );
  if (newRevocations.length && !incident) refuse();
}

export async function preflight(
  db: PrismaClient,
  env: NodeJS.ProcessEnv,
  confirmed = false,
  incident = false,
) {
  const keys = new KeyRegistry(env),
    profile = configuredProfile(env);
  const reports = env.OCW_REPLICA_REPORTS
    ? JSON.parse(await readFile(env.OCW_REPLICA_REPORTS, 'utf8'))
    : null;
  const issuedAt = Date.now();
  const {
    schema,
    policy,
    rows,
    required,
    mode,
    pending,
    consistent,
    roleReady,
    adminsReady,
    domainReady,
  } = await db.$transaction(
    async (tx) => {
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      const inspected = await inspectDatabase(tx);
      let roleReady = false,
        adminsReady = !profile.adminMfa,
        domainReady = true;
      if (inspected.policy) {
        const role = inspected.schema.owner
          ? env.OCW_RUNTIME_ROLE || env.TERMINAL_RUNTIME_DB_ROLE
          : undefined;
        if (!inspected.schema.owner || role) {
          try {
            await assertRestrictedRole(tx, role);
            roleReady = true;
          } catch {
            roleReady = false;
          }
        }
        const changing =
          !!inspected.policy.browserOrigin &&
          inspected.policy.browserOrigin !== profile.browserOrigin;
        if (profile.adminMfa && profile.browserOrigin) {
          const testedOrigin = changing
            ? inspected.policy.browserOrigin
            : profile.browserOrigin;
          try {
            await assertAdminReady(tx, new URL(testedOrigin ?? '').hostname);
            adminsReady = true;
          } catch {
            adminsReady = false;
          }
        }
        if (changing) {
          try {
            await assertRecoveryReady(tx);
          } catch {
            domainReady = false;
          }
        }
      }
      return { ...inspected, roleReady, adminsReady, domainReady };
    },
    { isolationLevel: 'RepeatableRead', timeout: 30000 },
  );
  const files = await inspectFiles(
    env.ATTACHMENTS_DIR || 'data/attachments',
    rows,
    keys,
  );
  const oldAuditIds = (env.OCW_ARCHIVED_AUDIT_IDS || '').split(',');
  const auditOk = required
    .filter((r) => r.purpose === 'audit')
    .every(
      (r) => r.id === keys.active('audit')?.id || oldAuditIds.includes(r.id),
    );
  const pinOk = required
    .filter((r) => r.purpose === 'pin')
    .every((r) => keys.find('pin', r.id) && keys.active('audit'));
  const incidentPins =
    incident &&
    profile.hardenKeys &&
    required
      .filter((r) => r.purpose === 'pin')
      .every(
        (r) => keys.find('pin', r.id) || keys.revoked('pin').includes(r.id),
      ) &&
    !!keys.active('audit');
  let bindingOk = true;
  if (policy?.keyChecks) {
    try {
      keys.reconcile(
        policy.installationId,
        policy.keyChecks,
        !profile.hardenKeys,
      );
    } catch {
      bindingOk = false;
    }
  }
  const meta = JSON.parse(await readFile('package.json', 'utf8'));
  const version = String(meta.version);
  const peers = approval(keys, env, reports, policy, version);
  let transitionOk = !incident || profile.hardenKeys;
  if (policy) {
    try {
      assertKeyTransition(policy, keys, env, incident);
    } catch {
      transitionOk = false;
    }
  }
  const downgradeAttempt = downgrade(policy, profile);
  const healthy =
    consistent &&
    files.available &&
    bindingOk &&
    !downgradeAttempt &&
    !files.missing &&
    !files.unknown &&
    !files.unreadable &&
    (!policy?.encryptFiles || !!keys.active('files')) &&
    (!policy?.keyManifest || ((pinOk || incidentPins) && auditOk));
  const canActivate =
    healthy &&
    transitionOk &&
    !!policy &&
    !!pending &&
    pending.length === 0 &&
    peers &&
    (pinOk || incidentPins) &&
    auditOk &&
    (confirmed || schema.empty) &&
    domainReady &&
    adminsReady &&
    (!profile.restrictedRole || roleReady) &&
    (!profile.encryptFiles ||
      (!!keys.active('files') && files.freeBytes >= files.reserveBytes)) &&
    (!profile.browserOrigin || !keys.warnings.has('jwt')) &&
    (!keys.versioned.size || profile.hardenKeys);
  const replica = env.OCW_REPLICA_ID || 'single';
  if (!validId.test(replica)) refuse();
  const safeLabel = (value?: string) =>
    value && /^[A-Za-z0-9._-]{1,100}$/.test(value) ? value : 'unverified';
  const source = schema.empty
    ? 'empty'
    : policy
      ? '2.10 schema'
      : schema.baseline
        ? '2.9 schema'
        : 'unrecognized';
  const pair = !env.OCW_WEB_VERSION || env.OCW_WEB_VERSION === version;
  return {
    source,
    target: version,
    mode,
    volumes: {
      database: safeLabel(env.OPENCLOCKWORK_DB_VOLUME),
      attachments: safeLabel(env.OPENCLOCKWORK_ATTACHMENTS_VOLUME),
    },
    role: schema.owner
      ? 'owner'
      : schema.unsafe
        ? 'elevated or incomplete'
        : 'restricted',
    pending,
    files,
    baseUpgrade: states(healthy && pair),
    activation: states(canActivate && pair),
    currentRevision: policy?.revision ?? null,
    warnings: [...keys.warnings],
    required: required.filter((r) => validId.test(r.id)),
    checks: {
      imagePair: !pair
        ? 'blocked'
        : env.OCW_WEB_VERSION
          ? 'declared'
          : 'unverified',
      restore: confirmed ? 'operator-confirmed' : 'unverified',
      domainRecovery: states(domainReady),
      keyTransition: states(transitionOk),
      keyBindings: states(bindingOk),
      peers: states(peers),
      protectedRole: states(roleReady),
      pin: states(pinOk),
      auditHistory: states(auditOk),
      browser: states(!!profile.browserOrigin && !keys.warnings.has('jwt')),
      fileEncryption: states(!!keys.active('files') && !files.unreadable),
      migrationSpace: states(files.freeBytes >= files.reserveBytes),
      adminMfa: profile.adminMfa ? states(adminsReady) : 'not-requested',
      proxyTLS: 'unverified',
      volumeEncryption: 'unverified',
      realDevices: 'unverified',
    },
    report: {
      replica,
      version,
      issuedAt,
      installation: policy?.installationId ?? null,
      revision: policy?.revision ?? null,
      manifest: keys.manifest,
      profile: JSON.stringify(profile),
    },
  };
}

async function assertRecoveryReady(tx: Tx) {
  // A new relying-party ID cannot authenticate a credential for the old
  // domain. Prepare all affected accounts before invalidating old sessions.
  const unprepared = await tx.employee.findFirst({
    where: {
      isActive: true,
      OR: [
        { recoveryRequired: true },
        {
          mfaConfirmedAt: { not: null },
          OR: [
            { recoveryVerifiedAt: null },
            { recoveryCodes: { none: { emergency: false } } },
          ],
        },
      ],
    },
    select: { id: true },
  });
  if (unprepared) refuse();
}
export async function assertAdminReady(tx: Tx, rpId: string) {
  const settings = await tx.installationSettings.findUnique({
    where: { id: 1 },
  });
  const admins = await tx.employee.findMany({
    where: {
      role: 'HRAdmin',
      isActive: true,
      ...(settings?.mode === 'Solo'
        ? {
            id:
              settings.ownerEmployeeId ??
              '00000000-0000-0000-0000-000000000000',
          }
        : {}),
    },
    select: {
      id: true,
      email: true,
      recoveryRequired: true,
      mfaConfirmedAt: true,
      recoveryVerifiedAt: true,
      passkeys: {
        where: { rpId, lastUsedAt: { not: null } },
        select: { id: true },
      },
      recoveryCodes: {
        where: { emergency: false },
        select: { hash: true },
        take: 1,
      },
    },
  });
  if (
    !admins.length ||
    admins.some(
      (a) =>
        !a.email ||
        a.recoveryRequired ||
        !a.mfaConfirmedAt ||
        !a.recoveryVerifiedAt ||
        !a.passkeys.length ||
        !a.recoveryCodes.length,
    )
  )
    refuse();
}
export async function activate(
  db: PrismaClient,
  env: NodeJS.ProcessEnv,
  args: string[],
) {
  const fresh = args.includes('--empty-installation');
  const confirmed = args.includes('--restore-tested');
  if (!args.includes('--writers-stopped') || (!confirmed && !fresh)) refuse();
  const keys = new KeyRegistry(env),
    p = configuredProfile(env);
  const incident = args.includes('--incident');
  if (incident && !p.hardenKeys) refuse();
  const report = await preflight(db, env, confirmed || fresh, incident);
  if (
    report.activation !== 'ready' ||
    !report.pending ||
    report.pending.length ||
    report.currentRevision === null
  )
    refuse();
  return db.$transaction(
    async (tx) => {
      await tx.$executeRawUnsafe('SELECT pg_advisory_xact_lock(7261500)');
      const old = await tx.securityPolicy.findUniqueOrThrow({
        where: { id: 1 },
      });
      if (
        report.currentRevision !== old.revision ||
        downgrade(old, p) ||
        (fresh &&
          (old.revision !== 0 ||
            (await tx.employee.count()) ||
            (await tx.requestAttachment.count())))
      )
        refuse();
      const changingDomain =
        old.browserOrigin && old.browserOrigin !== p.browserOrigin;
      if (changingDomain) {
        if (!args.includes('--domain-recovery-tested')) refuse();
        await assertRecoveryReady(tx);
      }
      if (incident && keys.revoked('pin').length) {
        await tx.terminalCredential.updateMany({
          where: {
            revokedAt: null,
            pepperVersion: { in: keys.revoked('pin') },
          },
          data: { revokedAt: new Date(), version: { increment: 1 } },
        });
      }
      if ((await requiredVersions(tx, keys)).length) refuse();
      if (p.adminMfa)
        await assertAdminReady(
          tx,
          new URL((changingDomain ? old.browserOrigin : p.browserOrigin) ?? '')
            .hostname,
        );
      assertKeyTransition(old, keys, env, incident);
      if (p.restrictedRole) {
        const role = env.OCW_RUNTIME_ROLE || env.TERMINAL_RUNTIME_DB_ROLE;
        if (!role) refuse();
        await assertRestrictedRole(tx, role);
      }
      const browserChanged = p.browserOrigin !== old.browserOrigin;
      const revokeAll =
        incident || browserChanged || old.adminMfa !== p.adminMfa;
      if (revokeAll) {
        await tx.authSession.updateMany({
          where: { revokedAt: null },
          data: { revokedAt: new Date() },
        });
        await tx.factorTransaction.deleteMany({});
      }
      if (incident) {
        await tx.terminal.updateMany({
          where: { pairingCodeHash: { not: null } },
          data: { pairingCodeHash: null, pairingExpiresAt: null },
        });
        await tx.terminalChallenge.updateMany({
          where: { expiresAt: { gt: new Date() } },
          data: { expiresAt: new Date() },
        });
        await tx.terminalBookingGrant.updateMany({
          where: { consumedAt: null },
          data: { expiresAt: new Date() },
        });
        await tx.terminalDevice.updateMany({
          where: { pendingTokenHash: { not: null } },
          data: { pendingTokenHash: null, pendingExpiresAt: null },
        });
      }
      const updated = await tx.securityPolicy.update({
        where: { id: 1, revision: old.revision },
        data: {
          strongPasswords: p.strongPasswords,
          encryptFiles: p.encryptFiles,
          browserOrigin: p.browserOrigin,
          restrictedRole: p.restrictedRole,
          adminMfa: p.adminMfa,
          keyManifest: p.hardenKeys ? keys.manifest : null,
          keyChecks:
            p.hardenKeys || p.encryptFiles
              ? keys.reconcile(old.installationId, old.keyChecks, !p.hardenKeys)
              : null,
          revision: { increment: 1 },
        },
      });
      return { revision: updated.revision, revokeAll, incident };
    },
    { isolationLevel: 'Serializable' },
  );
}
