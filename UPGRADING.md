# Upgrading OpenClockwork

OpenClockwork 2.0.0 is a deliberately chosen product-generation milestone;
its major version does not imply that every 1.4.0 Team integration is
incompatible. Subsequent releases follow semantic versioning according to
their documented compatibility impact. Read the release notes for the target
version and every skipped version before upgrading. A release may call out
required intermediate versions or manual steps.

For 2.0.0, also read [operating modes](docs/OPERATING_MODES.md),
[Solo mode](docs/SOLO_MODE.md) and [Team mode](docs/TEAM_MODE.md). This major
version introduces Solo alongside the existing Team product. It does not
require a fresh database or an automatic conversion to Solo.

The production Docker Compose stack keeps PostgreSQL data in the named volume
`openclockwork-db-data-prod` and local request attachments in
`openclockwork-attachments-prod`. `docker compose up -d` replaces application
containers without deleting either volume. Keep `OPENCLOCKWORK_DB_VOLUME` and
`OPENCLOCKWORK_ATTACHMENTS_VOLUME` unchanged in `.env.prod` across upgrades.
See the [container deployment guide](docs/CONTAINER_DEPLOYMENT.md) for host
requirements and production configuration.

The example volume names are not a backup or a deletion lock. Its named volumes
are Compose-managed unless you explicitly configure them as external. A custom
deployment can use separately provisioned `external: true` volumes to keep
Compose from managing their deletion, but this does not protect against manual
volume removal, pruning unused volumes, Docker data loss or host failure. Do
not replace a populated installation's volume with a new name during an upgrade.

## Upgrading to 2.11.1

From 2.11.0, back up and verify the installation as usual, keep the same
project, volumes, profile and role overlay, and update both verified images
to `2.11.1`. No new migration, activation, balance reset or historical import
is required. For older versions, follow the skipped upgrade steps below.
Check API and web health and refresh installed clients.

If a [Team tracking start](docs/TEAM_MODE.md#team-settings) is set, compare
the dashboard and the employee account in Team Cockpit. Before the start,
both show the stored opening balance, not a deficit for untracked days.
Review any manual offset previously entered to compensate for the deficit;
the upgrade does not modify it. Without a start date nothing changes.

## Upgrading to 2.11.0

From 2.10.2, stop all writers, back up database, attachments, roles, keys
and environment, and verify a restore. Follow skipped upgrade steps first.
Keep the existing project, volumes, profile and role overlay. Verify both
2.11.0 images and use their matching Compose files. **Do not** use the
fresh-install overlay or empty-installation activation on an upgrade.

Run the owner migration job for `20261231120000_team_tracking_start` and
`20261231121000_direct_hr_time_approval` before restarting the app.
Both are additive. No start date is inferred and existing reviews retain
their route. Check migration status, API/web health and pending approvals,
then refresh installed clients. Enable [Team settings](docs/TEAM_MODE.md#team-settings)
only after review. Turning direct HR off affects new workflows, not pending
ones. Do not run older application code against direct HR workflows. For a
technical rollback restore the complete matching pre-upgrade backup and
image pair with writers stopped; reconcile subsequent activity separately.

## Upgrading to 2.10.2

From 2.10.1 there is no new database migration. For older installations,
review the [2.10.1 upgrade steps](#upgrading-to-2101) and complete earlier
prerequisites first. Stop writers, back up the database, attachments, roles,
configuration and keys, and test the restore. Verify the [signed image pair](docs/VERIFY_IMAGES.md).
Update both image references and use the 2.10.2 Compose files with your
existing project, volumes and overrides. Check ownership before deployment.
After the update verify the API, web app and browser profile all report
2.10.2, then check bookings and terminal access before reopening ingress.

### Check migration ownership before starting services

Use the Compose files from the same release as the images. With restricted
database access, keep the runtime-role or PIN overlay on **every** command.
The base file alone uses the API login for legacy migrations. Setting
`MIGRATION_DATABASE_URL` alone does not switch it to the owner.

Before any deploy, follow [migration ownership and recovery](docs/MIGRATION_OWNERSHIP.md).
This includes older installations with different owners for tables and enums,
PostgreSQL `42501` on `RequestType` and Prisma `P3009`. Stop on an unexpected
owner or unfinished migration. The guard ships with 2.10.2. Older images
require manual inspection before following their version-specific steps.

### A cached app after a version change

If the browser reports a web/API mismatch, first check both image versions
and the version returned by `/api/health`. Deploy the verified pair together.
With 2.10.1, a previously installed app can show the old version on the first
visit after an update. Allow the service worker to update, then choose
**Try again**. If necessary, close the app and its tabs and reopen it. Keep
site data intact to preserve terminal pairing.

Starting with 2.10.2, a cached employee web app can reload once after a
matching API profile is available and the new service worker takes control. A real
version mismatch still blocks access. Kiosks retain their separate startup
and update procedure.

## Upgrading to 2.10.1

From 2.10.0 there is no new migration or data rewrite. From earlier releases,
complete the [2.10.0 procedure](#required-for-2100) first. Back up the database,
attachments, key material and configuration. Verify the [signed pair](docs/VERIFY_IMAGES.md)
for 2.10.1, update both image references and refresh installed web clients.
Use the matching backup helper with the actual source version.

Check Team balances before and after the update. Previously counted voided or
rejected bookings can change historical totals and break deductions. Review
every affected month, regenerate reports and reconcile prior ERP imports by
booking ID across all pages. Existing files are unchanged. Clients approving
intervals over 24 hours must support the [confirmation step](docs/TEAM_MODE.md#void-an-approved-booking).
If you must suspend the rollout, stop additional voids and preserve audit records.
Older account calculations can count voided time again. Reconcile all writes
before restoring any backup.

## Required for 2.10.0

**Read before pulling or starting services.** Upgrade from the verified
2.9.0 state. First finish any skipped procedures using the matching releases.
Do not start a new API against the live database to see whether it works.
The base stack can run migrations on startup. A new login can already write
an Argon2id hash that the old API cannot read. Reserve a maintenance window
for a stop, complete backup, restore rehearsal, both new images and acceptance.
Budget extra time for the largest documents and the restore, not just SQL.

### What changes on a normal update

- Keep the existing private configuration, exact Compose project, mounts,
  volume names, key bytes and identifiers, timezone, API URL and HTTPS proxy.
  **Do not copy the new example over an existing environment.** Do not reuse
  the new-installation switch. Check scheduled jobs and non-browser clients.
- Two additive migrations introduce security state and key bindings. No mass
  password reset, PIN reissue, terminal re-pairing, bulk file conversion,
  mandatory passkey, key rotation, TLS change or new database field encryption.
  Separate roles stay separate. Legacy JSON login, bearer, kiosk, ERP
  (`X-Api-Key`) and scheduler (`X-Cron-Key`) clients retain their contracts
  for compatible accounts and profiles.
- **Automatic:** new and reset passwords use Argon2id. Fully authenticated,
  unambiguous bcrypt logins are conditionally upgraded. The bcrypt boundary
  is **72 UTF-8 bytes**, not characters. At or beyond it, do not infer which
  suffix was originally used. The existing verifier remains until an explicit
  replacement through a verified factor, HR reset or local Solo recovery.
  Do not force a global reset. People with no web login do not get one.
- **Cached 2.9 PWA:** close all tabs and reopen online in the original app.
  If a stale service worker serves the old shell, use **Update and reload**
  and sign in again, even in compatibility mode. This clears only the old
  local employee session, not the terminal device key. If the update cannot
  finish, keep the kiosk storage and repair connectivity before retrying.
- **Separate decisions:** read [access and key operations](docs/ACCESS_OPERATIONS.md)
  before changing sessions, MFA, domains, roles or secrets. Expect re-login
  at cookie/MFA cutover, a coordinated PWA reload, and a separate handover in
  each installed kiosk context. Secure the replacement route **before**
  enforcing a factor. [File protection](docs/SECURITY_OPERATIONS.md) starts
  with new writes only; count and deliberately migrate legacy files later.
  Keep key history, including for exported archives. Choose [hybrid TLS](docs/HYBRID_TLS.md)
  only after old browser, iPad and ERP tests. [Audit signing](docs/TERMINAL_AUTH_OPERATIONS.de.md)
  is offline, additive, not a rewrite of history.

### Window and read-only stop point

1. Record the running API, web and database image **digests**, source version,
   active proxy and certificates, all overrides, file paths and volume names,
   actual database name/owner/runtime role and independent archive checkpoint.
   Check the mounted names against the configuration **before** Compose can
   allocate an empty replacement. Preserve private material in protected escrow,
   separately from data. Verify the [target image pair](docs/VERIFY_IMAGES.md).
   Confirm disk protection for PG, WAL, files, temporary files, swap and all
   export/download locations. Inventory old dumps and copies; protect, retain
   and expire them under the site's policy. File conversion cannot recall them.
2. Block ingress, drain requests, stop all old web/API instances, workers,
   scheduled jobs and integrations that can write. Keep the **old** database
   running. Confirm the last booking and audit sequence. Make and independently
   restore [one complete encrypted generation](docs/SECURITY_OPERATIONS.md#encrypted-generations-and-isolated-recovery).
   Include roles, exact configuration, external anchors and **every** key
   reference. Never use an intermediate plaintext dump or tar. Rehearse on
   isolated encrypted volumes with a different project and network, no outgoing
   jobs or clients, the old image digests, matching keys and old settings.
   Missing keys, unreadable documents or an untested restore **stop the upgrade**.
3. Use the 2.10.0 Compose files, target image pair and preserved environment.
   Change only version/image references initially. Keep all existing overrides,
   including the PIN overlay where used. In this **base** example, run each
   command separately. Adapt the function once and keep it for the entire window.

```sh
oc() {
  docker compose --env-file .env.prod -f docker-compose.prod.yml "$@"
}
oc config --quiet
oc config --images
oc run --rm --no-deps security preflight
```

This one-off target does not run migration or the API. It uses a read-only
transaction and mount. Expect the **2.9 schema**, the intended mode, volume
names, version, pending migrations `20261222230000_security_profiles` and
`20261222234000_security_key_binding`, source role, required key IDs and
inventory. Stop on unknown schema, partial migration, unexpected empty data,
wrong mounts, missing objects/keys, unexpected counts, version mismatch or
blocked `baseUpgrade`. Resolve warnings and missing historical evidence
before the affected activation. A separate `activation: blocked` is normal
before migration. A declared version is not verification of the web digest.
External TLS, volume encryption and real devices remain `unverified` until
checked independently. The operator confirmation switch is not a restore.
Keep the report private. Do not copy full environment, logs or credentials
into tickets.

### Migrate and accept

**Until migration starts** and while the source is unchanged, abandon the
new configuration and resume the intact old stack if needed. Beyond this
point, keep the old recovery set immutable. Never allow old and new writers
at the same time.

- Base owner-based 2.9 deployment: run
  `oc run --rm --no-deps api ./node_modules/.bin/prisma migrate deploy`.
  This is the compatibility path only; schedule a separate restricted role
  cutover. On the existing PIN deployment **instead** run
  `oc run --rm --no-deps migrate` using the PIN overlay, its owner URL and
  refreshed grants. Do not put that URL in the API.
- Re-run `oc run --rm --no-deps security preflight`; verify no pending
  migrations, healthy counts, required historical versions and, for PIN,
  `checks.protectedRole: ready`. Do **not** run activation just for an
  ordinary upgrade. Keep optional switches unchanged. Start the matching pair
  with `oc up -d --wait` only after review, behind closed ingress. Check
  `oc ps`, HTTP 200 on `/api/health`, exact version and loaded web build.
- Compare IDs, mode and owner, accounts without login, running timers,
  historical entries, balances, requests, schedules, branding, quantities
  and authorized attachment **bytes** against the frozen baseline. Verify
  sign-in, refresh/logout, ERP result and scheduler on a test copy. For PIN
  and QR, verify device binding, old PIN, one booking/receipt, replay refusal,
  chain and external anchor. Check DE/EN/SV, offline sign-out, PWA update,
  real iPad sleep/wake and the installed app separately from Safari. Perform
  synthetic write checks only on the isolated rehearsal copy. Record actual
  devices and exceptions. Release ingress and jobs once, after acceptance.
  Take a new encrypted generation after each approved cutover.

### Failed migration, new hashes or files

Stop all writers and isolate the failed installation. Preserve its database,
files, keys, receipts, external evidence and incident timeline separately.
**Do not downgrade the container tags, remove a flag, edit the ledger or
restore over the only copy.** Restore the entire pre-window generation to new
isolated volumes with its **old** digests, roles, keys, proxy settings,
configuration and anchors. Test login, document bytes and consistency there.
Compare every later booking, time edit, approval, role change, lock, reset,
revocation, deletion decision, document and audit checkpoint. Do not silently
resurrect revoked access or deleted records, rewind a signed chain or merge
two writable histories. Block promotion until a responsible operator has
reconciled each difference and recovery-point loss, revoked unsafe credentials
and accepted the resulting state. If that cannot be done, recover forward.
Keep both sources protected until formally released.

**Historical guidance below** is for earlier versions. For 2.10 use the
encrypted procedure above, not the older dump/tar examples.

## Required for 2.9.0

From 2.8.0, back up the database, attachments and configuration together.
Verify recovery in an isolated environment before upgrading. Keep existing
PIN peppers, audit and signing keys, credentials and volume names. Deploy
matching 2.9.0 web and API images. Apply migrations as the database owner;
for PIN deployments use the existing runtime-role overlay to refresh grants.

Verify that all five migrations applied:

- `20261221090000_optional_employee_login`: existing login pairs are retained;
  consumers of employee data must handle a null email. Only the Employee
  role may have neither credential. Do not populate placeholder addresses.
- `20261221091000_installation_branding`: empty configuration retains
  OpenClockwork identity. Branding is visible before login; do not put
  secrets or private information in operator names, logos or links.
- `20261221092000_weekly_shift_plans`: no backfill or changes to direct or
  default schedules. Confirm the deployment timezone before publishing plans.
- `20261221093000_activity_quantities`: capture defaults to off. No historical
  output is inferred. Disabling hides existing quantities without deleting them.
- `20261221094000_terminal_quantity_grants`: adds a device-bound, one-use
  continuation to short-lived PIN receipts. Leave the new fields empty for
  previous receipts. Do not log request or response bodies on terminal routes.

Check the health version, reopen installed PWAs, test a normal login and
existing bookings, and review the [feature guide](docs/TEAM_290.md).
With custom branding, test a newly saved shortcut as well as the app and
terminal manifests. Do not clear browser storage on a paired terminal.
For a shared demo, verify that branding can be previewed but not published.
If reverting after adding workers without credentials, restore the matching
backup and images together. An earlier API can assume a non-null email and
password hash. Do not delete employee records to make a downgrade work.

## Required for 2.8.0

From 2.7.2, back up PostgreSQL and attachments and follow the
[deployment procedure](#1-prepare-and-back-up) using matching 2.8.0 API and web
images. Keep the operating mode, volumes, timezone and credentials unchanged.
If skipping earlier versions, follow the intervening requirements as well.

- Verify that `20261218210000_correction_prompts` completed before accepting
  traffic. It adds request states and events, optional proposed times and a
  link from a targeted correction to the original prompt. It does not rewrite
  existing booking times, requests or their history. No manual backfill is
  required. With the optional PIN overlay, use the matching migration image.
- API integrations with exhaustive enum handling must accept the request type
  `CorrectionPrompt`, workflow states `PendingEmployee` and `Answered`,
  status `Answered`, and events `CorrectionRequested` and `CorrectionAnswered`.
  A prompt is not a request for approval. Create it via
  `POST /api/requests/correction-prompts`; a reply is a `TimeAdjustment`
  with `correctionPromptId` and the original target ID and revision.
- Reopen browser and PWA tabs. Check language selection and, in a Team test
  installation, [request a correction](docs/TEAM_MODE.md#request-a-booking-correction)
  and confirm the booking stays unchanged until final approval.

## Required for 2.7.2

Back up PostgreSQL and attachments, then follow the standard
[deployment procedure](#1-prepare-and-back-up) using matching 2.7.2 API and web
images. Preserve operating mode, volumes, timezone and credentials. This
release adds no migrations or breaking changes. Reopen browser and PWA tabs
and, in Team mode, verify the terminal-break configuration in an employee
profile. Follow the intervening requirements when skipping releases.

## Required for 2.7.1

Back up PostgreSQL and attachments, then follow the standard
[deployment procedure](#1-prepare-and-back-up) using matching 2.7.1 API and web
images. This security patch updates Node.js and nginx without adding migrations
or changing application behavior. Preserve operating mode, volumes, timezone
and credentials. Follow the intervening requirements when skipping releases.

## Required for 2.7.0

From 2.6.0, back up PostgreSQL and attachments and follow the
[deployment procedure](#1-prepare-and-back-up) using matching 2.7.0 API and web
images. This release adds no database migrations. Keep the existing operating
mode, volumes, timezone and credentials. If you skip an older release, follow
its requirements below.

Reopen browser and PWA tabs. In a Team test installation, switch projects during
a running web booking and verify that the segments adjoin. Check the employee
filter and accounts in the Team Cockpit, both approval stages for an assigned HR
admin, and the absence details in the working-time comparison.

## Required for 2.6.0

From 2.5.0, back up PostgreSQL and attachments and follow the
[deployment procedure](#1-prepare-and-back-up) using matching 2.6.0 API and web
images. This release uses the 2.5.0 database schema. Use the existing mode,
volumes, working timezone and credentials. If you skip an older release, follow
its requirements below.

Reopen browser and PWA tabs. In Team mode, verify that HR can open existing
employee profiles and view confirmed contract periods on desktop. Try a direct
profile link on a compact touch screen and check the desktop handoff. Verify
mobile booking with a test employee.
[Team mode guide](docs/TEAM_MODE.md#manage-an-employee-profile)

## Required for 2.5.0

From 2.4.0, pause writers, back up PostgreSQL and attachments, and follow the
[deployment procedure](#1-prepare-and-back-up) using matching 2.5.0 API and web
images. Keep the installation's existing mode, volumes, timezone and
credentials. When skipping releases, read the requirements below and the
[release notes](RELEASE_NOTES.md) for all intervening versions.

### Two forward migrations from 2.4.0

| Migration                                       | Effect                                                                                                                         |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `20261205120000_auth_sessions_and_login_limits` | Adds revocable authentication sessions and shared login-attempt limits in PostgreSQL.                                          |
| `20261206120000_employee_birth_date`            | Adds a nullable calendar date for the optional Team-mode birthday greeting. Existing employees begin with an empty birth date. |

Production deployment applies both migrations through `prisma migrate deploy`.
Keep the PIN overlay where configured so its migration job reapplies runtime
grants. If you manage database roles yourself, grant the API runtime role
access to the new authentication tables using the existing
[PIN operations procedure](docs/TERMINAL_AUTH_OPERATIONS.de.md#datenbankrechte-und-audit).

### Check sign-in, integrations and Team workflows

- Reopen existing browser and PWA tabs. Refresh tokens issued before 2.5.0
  are rejected. Users may need to sign in again after their existing access
  tokens expire. Test login, refresh and logout with a test account.
- Custom password-authenticated clients should handle HTTP 429 and honor
  the `Retry-After` header. Custom realtime consumers should fetch fresh data
  from the authenticated API when notified because events carry no record
  payload. Verify role permissions for project and work-schedule reads.
  ERP time-entry exports continue to use the configured `x-api-key` header.
- In Team mode, check that managers see only their direct reports'
  time entries. On a non-production installation, cancel a test vacation
  from each supported role and verify the balance, calendar and history.
  If using the birthday greeting, use a test employee to verify HR-only
  access to the full date and the greeting at interactive sign-in.

If a rollback is required after migration, follow the
[restore procedure](#rollback) with the matching pre-upgrade database,
attachments and application images.

## Required for 2.4.0

From 2.3.0, pause writers, back up PostgreSQL and attachments, and follow the
[deployment procedure](#1-prepare-and-back-up) with matching 2.4.0 API and web
images. Keep the installation's operating mode, volumes, working timezone,
and credentials. The new features use the existing configuration and secrets.
If you are skipping releases, read the requirements below and the
[release notes](RELEASE_NOTES.md) for all intervening versions.

### Three forward migrations from 2.3.0

| Migration                                     | Effect                                                                                                                                                       |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `20261127235453_terminal_activity_catalog`    | Adds project activity catalogues, an optional activity reference on time entries, the employee's last selected terminal activity, and a per-terminal opt-in. |
| `20261128021500_terminal_activity_redemption` | Extends the existing challenge and booking grant constraints to record activity choices alongside attendance and break actions.                              |
| `20261203220000_scheduled_workday_accounting` | Adds the optional scheduled workday rule and effective-dated per-employee policy versions.                                                                   |

Production deployment applies pending migrations through
`prisma migrate deploy`. Keep the PIN overlay where configured so its
migration job reapplies runtime grants after the schema changes. If you manage
database roles yourself, grant access to new application tables using the
[PIN operations procedure](docs/TERMINAL_AUTH_OPERATIONS.de.md#datenbankrechte-und-audit).
Existing installations continue with their current schedule calculations and
PIN terminal activity selection starts disabled. Existing free-text activity
descriptions remain usable.

### Check the upgrade and enable features as needed

- Check a historical time entry, an existing schedule and its applicable
  breaks, employee time accounts, and an export. Verify that mode and terminal
  pairing still match the pre-upgrade installation.
- To use project activities, first create a catalogue on an eligible assigned
  project, then enable activity selection on a PIN terminal. Test clock-in,
  a switch between activities, and clock-out. Check the segments under
  **Working times** and the project report and CSV.
  [PIN activity setup](docs/TEAM_MODE.md#project-activities-at-pin-terminals)
- To use scheduled workdays, configure a fixed daytime schedule with
  **Calculate scheduled workdays**. Effective-dated changes apply from the next
  calendar day in the working timezone. Test early clock-in, gaps between
  bookings, one daily automatic deduction, and work after the scheduled end.
  Check the employee time account, HR target/actual comparison, and the
  additional working-time table and CSV fields. The PDF retains its own
  calculation. [Scheduled workday setup](docs/TEAM_MODE.md#scheduled-workday-calculation)

For a rollback after applying the 2.4.0 migrations, follow the
[restore procedure](#rollback) with the matching pre-upgrade database,
attachments, and application images.

## Required for 2.3.0

Upgrading from 2.2.2 applies two forward migrations:

| Migration                                  | Effect                                                                                                      |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| `20261125210000_terminal_break_stamping`   | Adds optional terminal break rules and capture, original punches and assessed times.                        |
| `20261128010000_employee_web_time_booking` | Adds the per-employee direct web booking permission. It defaults to enabled for existing and new employees. |

Keep both migrations when upgrading to a later release. Preserve the existing
terminal setup and PIN overlay where used. Verify existing QR/PIN terminal
actions and any enabled break schedule. See the [2.3.0 release notes](RELEASE_NOTES.md#openclockwork-v230).

## Required for 2.2.1

Take a consistent backup and deploy matching 2.2.1 API and web images. Preserve
the existing mode, PostgreSQL and attachment volumes, credentials and working
timezone. Follow each applicable section below when skipping an older release.

### Four forward migrations

| Migration                                  | Effect                                                                                                                                                                           |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `20261107031000_time_entry_frame_approval` | Adds nullable review markers. Existing pending Team bookings outside their permitted frame start at the manager stage. Existing final approvals and their history are preserved. |
| `20261107040000_targeted_time_corrections` | Adds optional links between a correction request, the booking it targets and the resulting audit event. Existing requests for missing bookings retain their original behaviour.  |
| `20261107050000_employee_contract_periods` | Adds confirmed contract periods and their audit history. HR confirms the applicable facts for each period. A gap leaves the reported target and difference unknown.              |
| `20261107060000_team_proxy_audit`          | Adds auditable actions taken on behalf of an employee. The history starts with actions actually recorded by the upgraded application.                                            |

Follow the [deployment procedure](#1-prepare-and-back-up) below so
`prisma migrate deploy` runs before the API serves requests. Retain every
applied migration. Production upgrades require no seed or database reset.
For PIN deployments, include the existing overlay so its migration service
reapplies runtime grants. Recheck any custom database roles for access to the
new tables.

### Check Team workflows after deployment

- Confirm pending outside-frame bookings appear for the assigned manager and
  then for HR. Resolve missing or inactive manager assignments before approval.
- Open an existing returned draft and verify its reason, attachments and
  history. Sample a correction to a specific booking in a backed-up
  non-production installation and verify the booking ID is preserved.
- HR confirms known contract periods under **Employees**. Check prefilled
  values against contract records before confirmation. Verify **Working Times**
  shows provisional net actual time and flags dates where the target is unknown.
- Check **Team cockpit** with separate HR and manager accounts. The latter
  should see only current direct reports. Review the organisation's access and
  retention policies for records of actions performed on an employee's behalf.
- Reopen browser/PWA tabs. Verify an existing working-time CSV/PDF export and
  the configured terminal methods. Custom clients can use the
  [updated OpenAPI contract](apps/api/openapi.json).

## Required for 2.2.0

Version 2.2.0 adds HR working-time PDF exports for one, selected, or all
employees alongside CSV. Upgrading from 2.1.0 adds **no database migrations** and
requires no seed, reset, new secret or timezone change. Preserve the existing
database, attachment volumes, configuration and all applied migration files.
Take a consistent backup and deploy matching 2.2.0 API/web images. If upgrading
from an older version, also follow every intervening requirement below,
including the 2.1.0 PIN migration where not yet applied.

Deploy the API first when components are updated separately; wait for
`/api/health` to report `2.2.0`, then deploy the web image. Reopen browser/PWA
tabs to load the new PDF controls. Custom clients can use the updated
[OpenAPI contract](apps/api/openapi.json); the PDF endpoint requires HR access.
Verify exports for an individual and a selection of employees, employee page
boundaries, totals and the configured working timezone before sharing reports.

Review the [German export guide](docs/WORKING_TIME_EXPORTS.de.md) before using
the PDF as a working-time record. Automatic break deductions do not prove
actual breaks, pending bookings remain provisional, and overnight bookings are
assigned to their start day. A downloaded PDF alone does not establish legal
compliance or fulfill an installation's retention obligations. Combined PDFs
contain personal data from several employees and need appropriate access and
sharing controls. Existing CSV exports, working-time policies, approvals,
accounts, QR/PIN support and personnel-data access restrictions are retained.

## Required for 2.1.0

Version 2.1.0 adds personal-number/PIN identification to paired Team terminals.
Upgrade directly from 2.0.1 with matching 2.1.0 API/web images. The 2.0.1
personnel-data access restrictions described below remain in effect.

The additive migration `20260930090000_terminal_pin_credentials` adds terminal
authentication configuration, PIN credentials, shared attempt counters,
short-lived booking grants and immutable terminal audit events. Existing
terminals default to QR-only, and existing challenges retain their QR purpose.
Employee, terminal and time-entry identities and historical snapshots remain.
Solo does not gain terminal access. Keep all existing migration files unchanged;
run `prisma migrate deploy`, never a reset or seed. A local preview that already
applied this migration must retain it and its data rather than recreate it.

### Opting in to PIN

QR-only installations can upgrade without the new PIN/audit secrets. Enabling
PIN is an explicit operator and HR configuration step:

1. Provide independent `TERMINAL_PIN_PEPPER` and `TERMINAL_AUDIT_KEY` values of
   at least 32 characters to every API instance. Neither may equal the other or
   the existing JWT/QR secrets. Keep the same versioned keyset across instances,
   preserve historical verification keys and back them up separately from the
   database. Do not change the installation's working timezone.
2. Separate the migration/role-administration connection from the API runtime
   connection. Use `docker-compose.terminal-pin.yml` together with the existing
   production Compose configuration. `MIGRATION_DATABASE_URL` supplies the
   privileged migration job; `DATABASE_URL` must use the restricted runtime
   role and its matching `TERMINAL_RUNTIME_DB_PASSWORD` of at least 20 characters.
   The job applies migrations and grants before the API starts. The API must not
   receive the migration credentials. Reapply runtime grants after migrations;
   the production API refuses unsafe audit ownership or modification rights.
3. Before production PIN use, configure and verify an independently retained
   audit archive, its retention, access controls, regular exports, monitoring
   and recovery procedure. The supplied local export/anchor adapter tests the
   integrity chain; a file in the app's volume is not an immutable external
   archive. These are deployment requirements, not services provisioned by
   installing or publishing the release.
4. In HR administration, enable PIN for the selected terminal and issue each
   employee a separate terminal PIN. Confirm identity first, then explicitly
   select clock-in or clock-out. Verify QR, reset/revocation, retries and any
   configured geofence on the deployment's actual kiosk devices.

Include the PIN overlay in every subsequent Compose operation, including
backup and upgrade commands. See the [PIN operations guide](docs/TERMINAL_AUTH_OPERATIONS.de.md)
for role setup, key rotation and audit verification, and the
[isolated local test guide](docs/LOCAL_PIN_DOCKER_TEST.de.md) for synthetic tests.
RFID is not part of 2.1.0.

## Required for 2.0.1

Version 2.0.1 fixes read access in Team mode to personnel records, time accounts, vacation
balances, leave allowances, absences and working-time violations. Updating
existing installations is recommended. From 2.0.0,
this update adds no database migrations and requires no seed or reset.
Keep the existing data, volumes, configuration and working timezone, take a
consistent backup, and deploy matching API/web versions. These access changes
also apply when upgrading directly to a later release. Follow the additional
requirements above and the deployment procedure below.

Custom API clients must handle `401` and `403` responses and the scoped
`GET /api/employees` list. Use the authenticated `GET /api/employees/directory`
names/IDs response for substitute and project-assignment selectors instead
of reading full personnel records. Personnel, account, vacation-balance,
`GET /api/employees/:employeeId/leave-allowances`, `GET /api/absences` and
`GET /api/violations` reads require authentication and remain within the
actor's own data, direct reports or HR administrator scope. Unfiltered absence
lists are scoped too; explicit unauthorized employee filters are rejected.
See the updated [OpenAPI contract](apps/api/openapi.json).

When upgrading from a version older than 2.0.0, also follow the 2.0.0
requirements below and the release notes for every skipped version.

## Required for 2.0.0

### Existing 1.4.0 installations

- Upgrade directly from 1.4.0; no intermediate 1.5.0 release or reseed is needed.
  Existing installations remain **Team**, with setup marked complete and no
  invented Solo owner. Employee, project, time, leave and terminal identities
  and existing historical policy snapshots are retained.
- **Retain the installation's explicit working `TZ`.** For example, keep
  `Europe/Berlin` if that is the timezone used by the existing data.
- The new time-entry metadata starts neutral: `billable=false`, `revision=0`,
  `voidedAt=null`, `captureGroupId=null` and `approvalMode=null`. Existing Team
  work is not relabelled as self-approved Solo work or retrospectively grouped
  for a different break calculation.
- Preserve the same application secrets unless deliberately rotating them.
  Password changes and administrator/recovery resets invalidate the affected
  employee's previous access/refresh sessions; plan to sign in again.
- New Solo revisions and timer identifiers are mode-specific requirements,
  not newly mandatory fields for every existing Team request. Check the
  [OpenAPI contract](apps/api/openapi.json) for the operations your integration
  uses. Handle revoked sessions and revision conflicts explicitly.

### Five forward migrations

The upgraded API runs the following pending migrations before serving traffic:

| Migration                              | Operational effect                                                                                                                                                                                                                                                                                                                                      |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `20260908120000_solo_mode`             | Adds installation mode/settings/events, personal policies/days, customers and time-entry audit records; project/customer and billable defaults; service-order billable inheritance; time-entry revision, void, capture-group and approval-mode metadata. Updates constraints to account for voided work and initializes existing installations as Team. |
| `20260908130000_solo_session_version`  | Adds the employee session version with a zero default; older versionless tokens are interpreted as version zero until a password/session-version change invalidates them.                                                                                                                                                                               |
| `20260908140000_solo_leave_versions`   | Adds allowance-year-specific carry-over, expiry and reasoned adjustments to Solo policy versions.                                                                                                                                                                                                                                                       |
| `20260908150000_solo_personal_windows` | Adds personal frame/core-time settings and database checks for their stored representation.                                                                                                                                                                                                                                                             |
| `20260908160000_solo_required_target`  | Tightens the target constraint: an enabled personal target requires a non-null value greater than zero and no more than 10,080 weekly minutes.                                                                                                                                                                                                          |

These are forward migrations, not a database replacement. Do not edit or delete
already applied migration files. If a development/preview installation contains
invalid custom data and a constraint fails, stop the upgrade, inspect the
failure and correct it deliberately with a recoverable plan. Do not drop the
constraint or reset the database to make startup appear successful.

### Choosing Solo without losing Team history

An administrator can explicitly preview and request a mode change after the
upgrade. Open timers block a transition; entering Solo also requires resolving
other active employees, pending requests/time approvals and active terminals.
Existing records and IDs remain. Eligible active projects are assigned to the
owner, and the first personal policy for an existing worker may inherit their
current target/leave/calendar/break settings; review it before recording more
work. Fresh Solo defaults, by contrast, leave optional features disabled.

The live access mode changes immediately. Accounting changes use an explicit
effective date; if today's working-timezone day already has effective work or
time off, the change starts on the next calendar day. Personal rule versions
also protect past/recorded days. Do not change timestamps or system clocks to
bypass that protection. Switch to Team before adding another active employee.

Only run initial-owner/administrator bootstrap on an empty employee table.
It is not an upgrade or recovery step for an existing installation. If creating
a separate new production Solo installation, provision its own database,
credentials, network and persistent volumes rather than deleting a development
or acceptance database. Use the normal Solo bootstrap, not a demo seed or a
historical test fixture. Keep the production database off published host ports.

## 1. Prepare and back up

Record the current API/web image versions or digests, PostgreSQL major version,
Compose project name, exact Compose file set, volume names, working timezone and
attachment backend. Resolve the actual running resources before issuing any
command; a different project name or omitted override can select a different
installation. Production credentials must not be copied into the development
checkout's `.env`, E2E configuration or a globally exported `DATABASE_URL`.

Choose a protected backup directory **outside both the source checkout and
Docker-managed storage**. Use unique timestamped backup sets; do not overwrite
the previous recovery point. Database dumps contain personal data, and copied
configuration contains secrets. Restrict filesystem access, encrypt retained
backups, keep an off-machine copy and store recovery keys separately. The
application does not automatically configure those services for you.

For a consistent database/attachment pair, pause all writers: browser/API
traffic, scheduled jobs, imports, integrations and any direct database writers.
The example below stops the standard web/API services but leaves PostgreSQL
running for its consistent logical dump. Stop any additional writer separately.
Do not treat a running timer as automatically stopped by a container restart;
coordinate the maintenance window with users.

The following commands assume the standard local attachment mount
`/app/data/attachments`. Run them in a dedicated shell, supplying the **existing**
deployment's values; do not use development/test Compose files. If multiple
Compose files are required, include all of them in the `oc` function in the same
order as the deployed stack. If your previous installation used remote storage
for attachments, see [Moving attachments from a previous storage service](#moving-attachments-from-a-previous-storage-service)
for the file backup and restore steps.

```bash
set -eu
umask 077

: "${OC_PROJECT:?Set the existing Compose project name}"
: "${OC_COMPOSE_FILE:?Set the absolute path to the existing production Compose file}"
: "${OC_ENV_FILE:?Set the absolute path to its private environment file}"
: "${OC_BACKUP_ROOT:?Set an existing protected absolute directory outside the checkout and Docker storage}"

oc() {
  docker compose -p "$OC_PROJECT" -f "$OC_COMPOSE_FILE" \
    --env-file "$OC_ENV_FILE" "$@"
}

oc ps
oc images
oc_backup_dir="$(mktemp -d "$OC_BACKUP_ROOT/openclockwork-$(date -u +%Y%m%dT%H%M%SZ)-XXXXXX")"

oc stop web api

oc exec -T db sh -c \
  'exec pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom' \
  > "$oc_backup_dir/database.dump"

# The one-off command only archives files: it does not start the API,
# run migrations or start its dependencies. Existing images are reused.
oc run --rm --no-deps --pull never -T --entrypoint tar api \
  -czf - -C /app/data attachments \
  > "$oc_backup_dir/attachments.tar.gz"

# These files contain secrets. Keep the whole backup set private.
cp "$OC_ENV_FILE" "$oc_backup_dir/deployment.env"
oc config > "$oc_backup_dir/compose.resolved.yml"
oc images > "$oc_backup_dir/images.txt"

# Readability checks are useful, but do not replace a restore test.
oc exec -T db pg_restore --list < "$oc_backup_dir/database.dump" \
  > "$oc_backup_dir/database-toc.txt"
tar -tzf "$oc_backup_dir/attachments.tar.gz" > /dev/null
```

Back up any external secret references and additional PostgreSQL roles required
for recovery. `pg_dump` covers the individual database. Cluster-wide roles and
point-in-time recovery require separate backups.

Do not proceed after a failed dump, archive or validation. The files produced
above are local, unencrypted backup material until protected by your chosen
encryption/backup system. Complete the encrypted off-machine copy and record
checksums, versions and capture time. Retain earlier backup generations.

### Test restoration before relying on the backup

Restore into a **separate empty database/volume and attachment target**, using
the compatible PostgreSQL major version and the pre-upgrade application image.
Do not test by overwriting the live database. Restore the required database
owner/roles, run `pg_restore` with error checking, then restore the matching
attachment archive with the correct application ownership/permissions. Keep
this recovery environment private and disconnected from real email, terminals,
scheduled jobs and integrations.

Check migrations, IDs and representative full record values, time/leave
history, policy snapshots, logins and attachment readability. Record which
backup set was restored and the outcome. A successful dump exit code alone
does not establish recoverability. Encrypted backups are useful only if their
decryption keys and configuration can also be recovered.

### Moving attachments from a previous storage service

If the installation currently keeps attachments outside the filesystem, pause
all writers and export the files together with a backup of the corresponding
database. Restore the files to the API's persistent attachment volume at
`/app/data/attachments`. Keep each file's exact storage key as its relative
path, including any intermediate directories. OpenClockwork uses these keys
to find the files for existing database records.

Make the volume readable and writable by the API's container user. With the
files and database restored, remove the old `STORAGE_BACKEND` setting before
starting the new API. If you set `ATTACHMENTS_DIR`, use the directory on the
mounted volume where you restored the files. In a private instance, verify
downloads of existing attachments and test a new upload and download before
reopening traffic. Retain the source backup for rollback.

## Required when adding QR terminal support

Before starting a release that contains the tablet terminal feature, add a new
independent secret to `.env.prod`:

```dotenv
TERMINAL_QR_SECRET=replace-with-an-independent-random-value-of-at-least-32-characters
```

Do not reuse `JWT_SECRET`. The production Compose file intentionally refuses to
start without this value because it derives pairing and rotating QR material.
Store it with the same backup and access controls as the other application
secrets.

Existing releases from 1.2.0 onward also harden the live-booking API. `GET /api/timeentries`,
`POST /api/timeentries/clock-in`, and `POST /api/timeentries/clock-out` now
require an employee bearer token. Clock-in/out always use the employee identity
from that token; a legacy `employeeId` in the request body is ignored. Update
external clients before rollout and regenerate them from
`apps/api/openapi.json` where applicable.

## Required for 1.3.0

All employee-directory and request-workflow endpoints now require a JWT bearer
token. Request creation, approval, rejection, substitution, cancellation, and
bulk operations derive the acting employee from that token instead of trusting
`employeeId` or `actorId` in a request body. Update external clients to
authenticate these calls and use the regenerated OpenAPI contract before the
rollout.

Release 1.3.0 adds nullable clock-in and clock-out terminal-location snapshots
to `TimeEntry`. The forward migration backfills labels for entries that still
reference a terminal. No manual SQL is required; normal API startup applies the
migration before serving traffic.

## Required for 1.4.0

The migration `20260907120000_international_work_policies` introduces explicit
holiday calendars, custom holiday dates, and configurable automatic break
deductions. Normal API startup applies it before serving traffic. Back up the
installation and explicitly retain its working timezone before deploying 1.4.0.

- Existing employee state selections become the equivalent `DE-XX` calendar.
  Existing German calendar behaviour remains in place. New employees default
  to `holidayCalendar: "NONE"` and an empty `holidayDates` list.
- Existing schedules retain the previous 360-minute/30-minute and
  540-minute/45-minute deduction thresholds. If employees previously relied on
  an implicit schedule and no default schedule exists, the migration assigns
  them an explicit schedule preserving that policy. New schedules default to
  an empty `breakRules` list.
- Existing time entries receive a snapshot of the previous deduction policy.
  New entries capture the active schedule policy; changing a schedule later
  does not recalculate those stored entries' break deductions.
- External clients should use `holidayCalendar` and `holidayDates`. The
  deprecated `bundesland` field remains accepted for German state selections;
  responses can now return `null` there. Conflicting legacy and canonical calendar
  selections are rejected. Regenerate clients from `apps/api/openapi.json` and
  configure new schedule `breakRules` explicitly where deductions are required.
  Persisted time-model enum identifiers remain compatible; the UI translates
  their labels.
- Bootstrap and employee forms no longer assume a 30-day leave entitlement.
  Enter the contractual allowance explicitly. Existing allowances are retained.
- The container default becomes `UTC`. **Set `TZ` explicitly to your existing
  working timezone before upgrading**, especially if you previously relied on
  the implicit `Europe/Berlin` default. Existing terminal display timezones
  stay unchanged.

Review calendars and break policies after the upgrade. Custom holidays are
explicit dates rather than recurring rules: supply each relevant year. The API
still uses one deployment working timezone for day and schedule boundaries.

## Development, test and demo maintenance

Version 2.0.0 deliberately tightens repository maintenance commands. This is
separate from the data-preserving production `prisma migrate deploy` startup.
The project guards fail closed for `NODE_ENV=production`, unclassified database
names, unsupported/ambiguous connection settings and non-`public` schemas.
They do not control a database administrator, a directly invoked Prisma/SQL
command or Docker volume deletion.

| Command / operation         | Required non-production configuration                                                                                                                                                                                                                                         |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API E2E                     | `E2E_DATABASE_URL` is required. Its database must be `openclockwork_test` or that name followed by underscore-separated lowercase alphanumeric suffixes, such as `openclockwork_test_upgrade`. If `DATABASE_URL` is also set, it must identify the same canonical connection. |
| E2E database administration | `E2E_ADMIN_DATABASE_URL` is optional; otherwise it is derived from the test connection using the `postgres` database. An explicit admin connection must use the same host/port and the `postgres` database.                                                                   |
| `pnpm db:seed`              | A classified `openclockwork_dev`, `openclockwork_demo` or `openclockwork_test` database, optionally with lowercase alphanumeric underscore-separated suffixes, plus `OPENCLOCKWORK_SEED_CONFIRM_DATABASE` exactly matching its database name.                                 |
| `pnpm db:reset`             | The same classified target rules, plus `OPENCLOCKWORK_RESET_CONFIRM_DATABASE` exactly matching its database name. This remains destructive, accepts no pass-through CLI flags and no longer seeds automatically after resetting.                                              |
| `pnpm db:demo-reset`        | The classified target and reset confirmation above, plus `DEMO_RESET_ENABLED=true` and `DEMO_RESET_CONFIRMATION=DELETE-AND-RESEED-OPENClockwork-DEMO`. Its subsequent seed uses the already verified target.                                                                  |

E2E checks run before application initialization and again before table
truncation, including a check of the actual connected database/schema. Seed
and demo-reset also verify their connected database before writes. Nevertheless,
a name/confirmation is only a guardrail: do not put real data into a disposable
test/demo database or expose production credentials to a test process.

If an existing local development database is named simply `openclockwork`, it
is intentionally not a valid destructive maintenance target. Do not rename,
reset or repurpose it to satisfy a check. Keep it and provision a separate
explicitly disposable dev/test/demo database when needed. Remove inherited
production `DATABASE_URL` values from the test shell and set the test connection
per invocation. No default test URL is assumed anymore.

The development Compose stack no longer seeds automatically and defaults
`DEMO_MODE` to `false`. Creating synthetic demo data is now an explicit,
separately confirmed maintenance operation on a disposable database.

Review CI, local scripts and scheduled demo jobs before the next run. Disable
any demo-reset jobs using `NODE_ENV=production` or an unclassified database
such as `openclockwork`. For automated demo resets, use a separate disposable
demo database, run the job in a non-production runtime, and supply the explicit
opt-ins listed above.

## 2. Select and pull the release

Set `OPENCLOCKWORK_VERSION` in `.env.prod` to the exact version from the GitHub
Release, **`2.9.0` for this upgrade**, after preserving the old configuration in
the backup set. Pin matching API/web versions or verified digests. Do not use
`latest`, a mutable `:local` image, or a source-build override for an unattended
production upgrade. Keep the same PostgreSQL major version; a PostgreSQL major
upgrade is a separate procedure, not an application-image update.

Use the `oc` function and exact deployment configuration selected in step 1:

```bash
oc pull api web
```

With the PIN overlay, also run `oc pull migrate`; its image must match the API
version. The `oc` function must include the same overlay as the deployed stack.

## 3. Apply the update

```bash
oc up -d
```

The standard stack waits for PostgreSQL and runs `prisma migrate deploy` before
starting the API. With the PIN overlay, the separate `migrate` service applies
migrations and runtime grants; the API waits for its successful completion.
Prisma records applied migrations in `_prisma_migrations` and skips them on
subsequent starts. Production startup never seeds or resets the database.
If API/web are deployed independently, deploy the API first, wait for its
health endpoint to report the target version, then deploy the matching web
image. Keep additional writers paused until verification completes.

Do not run any of the following during an upgrade:

```text
docker compose down -v
prisma migrate reset
pnpm db:reset
pnpm db:demo-reset
pnpm db:seed
docker volume prune --all
```

Do not remove existing volumes manually or change their names. Neither a clean
development database nor a successful test run authorizes deletion of an
existing installation. Keep production isolated from demo/reset workflows.

## 4. Verify the installation

```bash
oc ps
oc exec -T api wget -qO- http://127.0.0.1:3000/api/health
```

Check migration status with the migration-capable connection. For the standard
QR-only stack, run `oc exec -T api ./node_modules/.bin/prisma migrate status`.
With the PIN overlay, use its separate migration service instead:

```bash
oc run --rm --no-deps -T migrate ./node_modules/.bin/prisma migrate status
```

The PIN runtime role deliberately has no access to `_prisma_migrations`; do not
broaden its permissions to run this maintenance check from the API container.

Confirm the target version through the public web/proxy health route as well as
the container check. Sign in and verify the actual deployed mode, a known
employee, an existing time entry, historic break totals, leave balances and
configured attachment storage. A 1.4.0 upgrade must still be Team unless an administrator
has explicitly switched it. Reopen old PWA/browser tabs if they show a cached
bundle, and verify that exports/printing work in the browsers you operate.

On a QR-only upgrade, confirm terminals remain QR-only and existing pairing
works. If PIN was deliberately enabled, verify PIN identification makes no time
entry, an explicit action books once, resets/revocations invalidate outstanding
grants, and audit export verifies against the independently retained anchor.

For an intentional Solo transition, verify the owner, inherited or deliberately
disabled personal rules, customer/project eligibility, timer state and history.
Confirm existing records remain accessible in their intended mode. Do not
substitute a synthetic fixture's expected values for the installation's real
baseline. Resume scheduled jobs and integrations only after the selected
backup, migration, identity and functional checks succeed.

## Rollback

Application containers can only be changed back to an earlier
`OPENCLOCKWORK_VERSION` when the release notes explicitly declare the database
compatible with that version. Forward migrations are not automatically
reversed. **2.0.0 does not declare its migrated database backward-compatible
with 1.4.0 application binaries.** Do not simply point an older API at it.
Likewise, 2.1.0 does not declare a downgrade to 2.0.1 safe after PIN migration
and use. To stop using PIN, disable the terminal's PIN method in HR, explicitly
enable QR and verify the kiosk while retaining the schema and audit history.

For a full rollback:

1. Stop all writers and record the failure, current images and migration state.
   Preserve the failed database/attachments; do not erase the evidence.
2. Restore the matching pre-upgrade database, attachments and protected
   configuration into a separate empty recovery target, using the previous
   application version and a compatible PostgreSQL version. Keep its external
   integrations disabled while checking it.
3. Verify identities, representative historical values, balances and attachment
   access. Confirm the recoverable backup point and explicitly account for any
   changes made after that point; restoring does not merge later work.
4. Perform a deliberate, documented cutover to the verified recovery target.
   Only overwrite or delete an existing target under an explicitly authorized
   incident plan. Keep the original state and older backups until the recovery
   has been accepted and retention requirements allow cleanup.

This procedure is not automatic rollback or point-in-time recovery. Backup
frequency, off-machine storage, encryption, retention, alerting and recovery
objectives must be configured and tested by the operator.

## Migration policy for contributors

- `prisma/schema.prisma` and committed migrations are the database source of
  truth.
- Never edit a migration that has already reached `main`; add a new migration.
- Prefer expand/contract changes when old and new application versions may
  overlap during deployment.
- Backfill existing rows before adding a required constraint that they do not
  yet satisfy.
- Every schema-changing pull request must pass the Base-to-Head upgrade test
  with existing sentinel data.
