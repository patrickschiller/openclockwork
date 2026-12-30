// Use the very same datasource and generated object names as Prisma Migrate.
// Normal startup can only inspect. Ownership repair is a separate operator action.
import { Prisma, PrismaClient } from '@prisma/client';

const name = (entry) => entry.dbName ?? entry.name;
const tables = [
  '_prisma_migrations',
  ...Prisma.dmmf.datamodel.models.map(name),
];
const enums = Prisma.dmmf.datamodel.enums.map(name);
const runtime = process.env.TERMINAL_RUNTIME_DB_ROLE || 'openclockwork_runtime';
const args = process.argv.slice(2);
const repair = args[0] === 'repair';
class Blocked extends Error {}
const useOverlay =
  'Use the separate migration owner and the runtime-role or PIN overlay.';

// Zero steps alone does not exclude partial DDL. Keep the operator's separate
// comparison with the restored schema and never change Prisma history here.
async function untouchedCorrectionPrompt(tx) {
  const [row] = await tx.$queryRaw`
    SELECT 1 FROM pg_constraint original
    WHERE original.conrelid='public."Request"'::regclass
      AND original.conname='Request_correction_target_complete' AND original.convalidated
      AND pg_get_constraintdef(original.oid) LIKE '%TimeAdjustment%'
      AND pg_get_constraintdef(original.oid) NOT LIKE '%CorrectionPrompt%'
      AND NOT EXISTS (
        SELECT FROM pg_enum e JOIN pg_type t ON t.oid=e.enumtypid
        WHERE t.typnamespace='public'::regnamespace AND (t.typname, e.enumlabel) IN (
          ('RequestType','CorrectionPrompt'), ('WorkflowState','PendingEmployee'),
          ('WorkflowState','Answered'), ('RequestStatus','Answered'),
          ('RequestEventKind','CorrectionRequested'), ('RequestEventKind','CorrectionAnswered')))
      AND NOT EXISTS (
        SELECT FROM pg_attribute WHERE attrelid=original.conrelid AND NOT attisdropped
          AND attname IN ('suggestedFrom','suggestedTo','correctionPromptId'))
      AND NOT EXISTS (
        SELECT FROM pg_constraint WHERE conrelid=original.conrelid AND conname IN (
          'Request_correctionPromptId_fkey', 'Request_correction_prompt_suggestion',
          'Request_correction_prompt_state', 'Request_correction_prompt_response'))
      AND to_regclass('public."Request_correctionPromptId_key"') IS NULL
      AND to_regclass('public."Request_targetTimeEntryId_expectedTargetRevision_idx"') IS NULL`;
  return !!row;
}

async function check(tx) {
  if (!repair) await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
  await tx.$executeRawUnsafe("SET LOCAL lock_timeout = '3s'");
  const [target] = await tx.$queryRaw`
    SELECT current_schema()::text AS schema, current_database()::text AS database,
      current_user = ${runtime} AS runtime, datdba = current_user::regrole AS owner,
      has_schema_privilege('public','CREATE') AND has_schema_privilege('public','USAGE') AS ddl
    FROM pg_catalog.pg_database WHERE datname=current_database()`;
  if (target.runtime) throw new Blocked(useOverlay);
  if (target.schema !== 'public' || !target.ddl)
    throw new Blocked(
      'The migration login needs USAGE and CREATE on the public schema.',
    );

  await tx.$executeRawUnsafe('SET LOCAL search_path = pg_catalog');
  const objects = await tx.$queryRaw`
    WITH objects AS (
      SELECT 'TABLE' AS kind, relname::text AS name, relowner AS owner, relkind='r' AS valid,
        'pg_class'::regclass AS catalog, oid
      FROM pg_class WHERE relnamespace='public'::regnamespace AND relname=ANY(${tables}::text[])
      UNION ALL
      SELECT 'TYPE', typname::text, typowner, typtype='e', 'pg_type'::regclass, oid
      FROM pg_type WHERE typnamespace='public'::regnamespace AND typname=ANY(${enums}::text[])
    )
    SELECT kind, name, owner=current_user::regrole AS owned, pg_get_userbyid(owner)=${runtime} AS runtime,
      valid AND NOT EXISTS (SELECT FROM pg_depend d WHERE d.classid=o.catalog AND d.objid=o.oid AND d.deptype='e') AS supported
    FROM objects o ORDER BY kind, name`;
  if (objects.some((obj) => !obj.supported))
    throw new Blocked(
      'Unexpected object kind or extension membership. Request a database review.',
    );
  const has = (key) => objects.some((obj) => obj.name === key);
  const mismatches = objects.filter((obj) => !obj.owned);
  if (!repair && mismatches.length)
    throw new Blocked(
      'Migration login does not own ' +
        mismatches.map((obj) => obj.kind + ' ' + obj.name).join(', ') +
        '.',
    );
  if (objects.length && !has('_prisma_migrations'))
    throw new Blocked(
      'Existing objects without Prisma history. Verify the database and restore.',
    );

  // Never resolve or edit Prisma history. During a manual repair, allow only
  // the reported first-statement failure, after the operator's schema review.
  const unfinished = has('_prisma_migrations')
    ? await tx.$queryRaw`
    SELECT migration_name='20261218210000_correction_prompts' AND applied_steps_count=0
      AND logs LIKE '%Database error code: 42501%' AND logs LIKE '%must be owner of type "RequestType"%' AS recognized
    FROM public."_prisma_migrations" WHERE finished_at IS NULL AND rolled_back_at IS NULL LIMIT 2`
    : [];
  if (
    unfinished.length &&
    (!repair ||
      unfinished.length !== 1 ||
      !unfinished[0].recognized ||
      !(await untouchedCorrectionPrompt(tx)))
  )
    throw new Blocked(
      'Unfinished Prisma migration. Inspect partial changes before any retry.',
    );

  if (repair) {
    if (
      !target.owner ||
      target.database !== args[1] ||
      ![
        '_prisma_migrations',
        'Employee',
        'Request',
        'TimeEntry',
        'RequestType',
      ].every(has) ||
      mismatches.some((obj) => !obj.runtime)
    )
      throw new Blocked(
        'Expected the named database, its owner and only the dedicated runtime as previous owner.',
      );
    const [role] = await tx.$queryRaw`
      SELECT 1 FROM pg_roles r WHERE rolname=${runtime} AND rolcanlogin AND NOT
        (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls)
        AND NOT EXISTS (SELECT FROM pg_auth_members WHERE member=r.oid)`;
    if (!role)
      throw new Blocked('A dedicated, unprivileged runtime login is required.');
    for (const { kind, name } of mismatches) {
      // Only identifiers selected from the generated allowlist, never a URL or role argument.
      const quoted = '"' + name.replaceAll('"', '""') + '"';
      await tx.$executeRawUnsafe(
        `ALTER ${kind} public.${quoted} OWNER TO CURRENT_USER`,
      );
    }
  }
  // Match the restricted grant step before deploy, including ownership of
  // functions, schemas or other databases that this tool must never transfer.
  if (args[0] !== '--legacy') {
    const [remaining] = await tx.$queryRaw`
      SELECT 1 FROM pg_shdepend d JOIN pg_roles r ON r.oid=d.refobjid
      WHERE d.refclassid='pg_authid'::regclass AND d.deptype='o' AND r.rolname=${runtime} LIMIT 1`;
    if (remaining)
      throw new Blocked(
        'Runtime owns other objects. Request a database review.',
      );
  }
  return { changed: mismatches.length, unfinished: unfinished.length };
}

const client = new PrismaClient({ log: [] });
try {
  if (
    repair
      ? args.length !== 5 ||
        args[2] !== runtime ||
        args[3] !== '--writers-stopped' ||
        args[4] !== '--restore-tested'
      : args.length > 1 || (args.length && args[0] !== '--legacy')
  )
    throw new Blocked(
      'Check the operation, target and required confirmations.',
    );
  if (args[0] !== '--legacy' && !/^[a-z][a-z0-9_]{0,62}$/.test(runtime))
    throw new Blocked('Check the dedicated runtime role name.');
  if (args[0] === '--legacy' && process.env.OCW_RESTRICTED_RUNTIME === 'true')
    throw new Blocked(useOverlay);
  const result = await client.$transaction(check, { timeout: 30000 });
  if (repair) console.log('Ownership transfers committed: ' + result.changed);
  if (result.unfinished)
    console.warn(
      'Migration still blocked. Review the unfinished migration separately. See docs/MIGRATION_OWNERSHIP.md.',
    );
  else console.log('Migration ownership check passed.');
} catch (error) {
  console.error(
    'Migration blocked. ' +
      (error instanceof Blocked
        ? error.message
        : 'Verify the migration connection, privileges and locks.') +
      ' See docs/MIGRATION_OWNERSHIP.md.',
  );
  process.exitCode = 1;
} finally {
  await client.$disconnect();
}
