# Migration ownership and recovery

PostgreSQL requires ownership to [alter an enum](https://www.postgresql.org/docs/16/sql-altertype.html)
or [alter a table](https://www.postgresql.org/docs/16/sql-altertable.html).
In [#104](https://github.com/patrickschiller/openclockwork/issues/104), the API
login owned tables but the migration login owned the enums. The first
`ALTER TYPE "RequestType"` failed with `42501`. Prisma recorded a failed
migration and blocked retries with `P3009`. This migration predates 2.10.1.
Changing the image or restarting cannot clear an unfinished migration.

## Check the connection before deploy

Keep the existing Compose project, named volumes, secrets and overrides.
Use matching image and Compose versions, including in Portainer. For Solo or
Team/QR with separate roles, use the following command wrapper. For PIN
replace the second file with `docker-compose.terminal-pin.yml`.

```sh
oc() {
  docker compose --env-file .env.prod -f docker-compose.prod.yml \
    -f docker-compose.runtime-role.yml "$@"
}
oc config --quiet
oc config --images
```

- `migrate` uses `MIGRATION_DATABASE_URL` for the owner. The API uses
  `DATABASE_URL` for a dedicated restricted login matching `TERMINAL_RUNTIME_DB_ROLE`.
  Verify both target the same database and `public` schema. Keep owner
  credentials out of the API. Review [database identities](ACCESS_OPERATIONS.md#database-identities).
- On the legacy base stack alone, `migrate` **only checks** the API login.
  The API repeats the check after key validation and runs migrations itself.
  A restricted login needs the overlay, even if the owner URL is set.
- With the new files, a one-shot check blocks startup before Prisma can
  write a failure. It checks direct ownership of existing Prisma tables,
  `_prisma_migrations` and enums, schema privileges and unfinished migrations.
  An empty database can pass. Always confirm the expected data and volume.
  A raw `prisma migrate deploy` bypasses the check.

With only the existing database running, inspect through the owner service.
This command does not run migrations or grant permissions.

```sh
ownership() {
  oc run --rm --no-deps migrate node ops/migration-ownership.mjs "$@"
}
ownership
```

**2.10.1 images predate the guard.** Keep their matching Compose files.
For a manual check with the 2.10.1 role overlay, review and pin a local
copy of [the helper](../ops/migration-ownership.mjs) from a trusted checkout.
Use this wrapper in place of the one above. Never pipe downloaded code
directly to an owner connection.

```sh
ownership() {
  oc run --rm --no-deps -T migrate node --input-type=module - "$@" < ops/migration-ownership.mjs
}
ownership
```

## Stop before changing ownership or migration state

Follow the [upgrade and restore procedure](../UPGRADING.md#window-and-read-only-stop-point).
Stop all writers and restart loops, keep PostgreSQL running, record row counts,
last booking and audit IDs and independently restore a complete encrypted
backup including roles, configuration, attachments and keys. Rehearse on an
isolated copy. Inspect both owners and schema definitions there. Stop for
unexpected objects, untrusted definitions, shared accounts or missing data.
Never reset, seed, delete migration rows, grant the runtime superuser rights
or transfer enums to it to unblock an upgrade.

For a failed deployment, inspect the following privately as an authorized
database administrator **before** repair or resolution. For the specific
first-statement failure, expect only `20261218210000_correction_prompts`
with zero steps and `first_statement = true`. The next three results must be
empty. The final result must contain only the validated original
`Request_correction_target_complete` matching [the old definition](../prisma/migrations/20261107040000_targeted_time_corrections/migration.sql).
Zero steps alone cannot rule out partial changes.

```sql
BEGIN READ ONLY;
SELECT migration_name, applied_steps_count, started_at,
       logs LIKE '%Database error code: 42501%' AND
       logs LIKE '%must be owner of type "RequestType"%' AS first_statement
FROM public._prisma_migrations
WHERE finished_at IS NULL AND rolled_back_at IS NULL;

SELECT t.typname, e.enumlabel FROM pg_enum e JOIN pg_type t ON t.oid=e.enumtypid
WHERE t.typnamespace='public'::regnamespace AND (t.typname, e.enumlabel) IN (
  ('RequestType','CorrectionPrompt'), ('WorkflowState','PendingEmployee'),
  ('WorkflowState','Answered'), ('RequestStatus','Answered'),
  ('RequestEventKind','CorrectionRequested'), ('RequestEventKind','CorrectionAnswered'));
SELECT attname FROM pg_attribute WHERE attrelid='public."Request"'::regclass
  AND NOT attisdropped AND attname IN ('suggestedFrom','suggestedTo','correctionPromptId');
SELECT indexname FROM pg_indexes WHERE schemaname='public' AND tablename='Request'
  AND indexname IN ('Request_correctionPromptId_key','Request_targetTimeEntryId_expectedTargetRevision_idx');
SELECT conname, convalidated, pg_get_constraintdef(oid) FROM pg_constraint
WHERE conrelid='public."Request"'::regclass AND conname IN (
  'Request_correction_target_complete', 'Request_correctionPromptId_fkey',
  'Request_correction_prompt_suggestion','Request_correction_prompt_state',
  'Request_correction_prompt_response');
COMMIT;
```

If anything differs, stop. Have a DBA reconcile the
[actual migration](../prisma/migrations/20261218210000_correction_prompts/migration.sql)
against the restored baseline or recover the complete verified backup.
Do not mark it applied or rolled back on assumption.

## Repair only a confirmed ownership split

Skip this step if ownership already matches. The following **example**
requires the exact database name and dedicated runtime login. Use the role
overlay with the database owner as migration login. The login must already
be authorized to transfer the objects. If it lacks rights, involve the DBA.

```sh
ownership repair openclockwork openclockwork_runtime --writers-stopped --restore-tested
```

Only recognized application tables (including Prisma history) and enums in
`public` owned by the named runtime move to the connected database owner.
A third owner, unexpected runtime ownership elsewhere, missing privilege or
lock failure aborts the transaction. Repeating a successful transfer changes
zero objects. No application rows, grants for new objects or migration
records are written. Keep the API stopped until grants are refreshed.

## Resolve only the verified failure and resume

**Skip resolution** if there is no unfinished migration, including an
already recovered site. Only for the verified first-statement failure above,
repeat the SQL inspection and follow [Prisma's recovery procedure](https://www.prisma.io/docs/orm/prisma-migrate/workflows/patching-and-hotfixing)
as the migration owner. This records the failed attempt as rolled back.
It cannot undo SQL changes.

```sh
oc run --rm --no-deps migrate ./node_modules/.bin/prisma migrate resolve --rolled-back 20261218210000_correction_prompts
```

Run `ownership` again. Resume the [version-specific upgrade](../UPGRADING.md)
in order, including all intermediate checks. At the migration step for the
role overlay, run each command separately and stop on failure.

```sh
oc run --rm --no-deps migrate
oc run --rm --no-deps migrate ./node_modules/.bin/prisma migrate status
oc run --rm --no-deps security preflight --runtime
```

For 2.10 and later require current migration status, `baseUpgrade: ready` and
`checks.protectedRole: ready`. Use the matching checks on earlier versions.
Compare booking and audit IDs, balances, requests, row counts and attachment
access with the baseline before admitting writes. Keep the report private.
