import type { Prisma } from '@prisma/client';
/** The sole runtime identity must be unable to grant itself maintenance rights. */
export async function assertRestrictedRole(
  db: Prisma.TransactionClient,
  role?: string,
) {
  if (
    !role &&
    (process.env.MIGRATION_DATABASE_URL ||
      process.env.TERMINAL_RUNTIME_DB_PASSWORD ||
      process.env.POSTGRES_PASSWORD)
  )
    throw new Error('Remove database setup credentials from the API');
  const [rights] = await db.$queryRaw<Array<{ safe: boolean }>>`
  SELECT r.rolcanlogin AND NOT (r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolbypassrls OR r.rolreplication
    OR pg_has_role(r.oid,d.datdba,'MEMBER')
    OR has_schema_privilege(r.oid,current_schema(),'CREATE')
    OR EXISTS(SELECT FROM pg_auth_members WHERE member=r.oid)
    OR EXISTS(SELECT FROM pg_shdepend WHERE refclassid='pg_authid'::regclass AND refobjid=r.oid AND deptype='o')
    OR has_table_privilege(r.oid,'"TerminalAuditEvent"','UPDATE,DELETE,TRUNCATE,TRIGGER,REFERENCES')
    OR has_any_column_privilege(r.oid,'"TerminalAuditEvent"','UPDATE')
    OR has_table_privilege(r.oid,'"AccountSecurityEvent"','UPDATE,DELETE,TRUNCATE,TRIGGER,REFERENCES')
    OR has_any_column_privilege(r.oid,'"AccountSecurityEvent"','UPDATE')
    OR has_table_privilege(r.oid,'"AttachmentTransition"','INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER')
    OR has_table_privilege(r.oid,'"SecurityPolicy"','INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER')
    OR has_any_column_privilege(r.oid,'"SecurityPolicy"','UPDATE,INSERT')
    OR has_table_privilege(r.oid,'"_prisma_migrations"','INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER'))
    AND has_table_privilege(r.oid,'"TerminalAuditEvent"','INSERT')
    AND has_table_privilege(r.oid,'"TerminalAuditEvent"','SELECT')
    AND has_table_privilege(r.oid,'"AccountSecurityEvent"','INSERT')
    AND has_table_privilege(r.oid,'"AccountSecurityEvent"','SELECT')
    AND has_table_privilege(r.oid,'"SecurityPolicy"','SELECT') AS safe
    FROM pg_roles r JOIN pg_database d ON d.datname=current_database() WHERE r.rolname=coalesce(${role ?? null}::name,current_user)`;
  if (!rights?.safe)
    throw new Error(
      'Unsafe runtime role: separate migration owner, protected policy and append-only audit required',
    );
}
