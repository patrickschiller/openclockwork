# OpenClockwork v2.11.1

## Bug fixes

- [#110](https://github.com/patrickschiller/openclockwork/issues/110):
  The Team overtime account now respects the inclusive tracking start date.
  Before tracking begins, the personal dashboard and HR account view show
  the opening balance and a notice instead of deducting untracked days.
  A later employment start still takes precedence.

## Upgrade and compatibility

Update API and web together. No new database migration from 2.11.0, no
balance reset and no changes to stored history. Without a tracking date,
the original calculation applies. The account response may now include
`trackingNotStarted: true`.
[Upgrade guide](https://github.com/patrickschiller/openclockwork/blob/v2.11.1/UPGRADING.md#upgrading-to-2111)

## Known limits

Accounts remain year-to-date. Earlier bookings are not automatically carried
over. Check any manual opening balance used to offset the previous deficit.

## Docker images

- `ghcr.io/patrickschiller/openclockwork-api:2.11.1`
- `ghcr.io/patrickschiller/openclockwork-web:2.11.1`

# OpenClockwork v2.11.0

## Highlights

- [#106](https://github.com/patrickschiller/openclockwork/issues/106):
  A fresh-install overlay stages only PostgreSQL. Inspect, migrate and
  explicitly activate security before starting the application.
- [#107](https://github.com/patrickschiller/openclockwork/issues/107):
  Team HR can set an inclusive comparison start and preview confirmed
  contracts through the end of that month without changing balances.
- [#108](https://github.com/patrickschiller/openclockwork/issues/108):
  Optional direct HR decisions for new booking reviews and time corrections,
  including eligible bulk requests. Existing reviews keep their route;
  self-approval and bypassing duration warnings remain blocked.

## Upgrade and compatibility

Two additive database migrations from 2.10.2. Both Team settings are opt-in.
Deploy the matching verified image pair after a tested backup. No breaking
change to the default workflow. Review the new comparison state and audit
labels before opting in. Do not downgrade over active direct HR reviews.
[Upgrade guide](https://github.com/patrickschiller/openclockwork/blob/v2.11.0/UPGRADING.md#upgrading-to-2110)

## Known limits

The [Standalone procedure](https://github.com/patrickschiller/openclockwork/blob/v2.11.0/docs/CONTAINER_DEPLOYMENT.md#portainer-fresh-install)
requires explicit one-off commands. Portainer UI-only operation, Swarm and
Synology have not been qualified. There is no unattended security activation.

## Docker images

- `ghcr.io/patrickschiller/openclockwork-api:2.11.0`
- `ghcr.io/patrickschiller/openclockwork-web:2.11.0`

# OpenClockwork v2.10.2

## Bug fixes

- A cached employee web app can reload once after the updated service worker
  takes control and the deployed web and API versions match. Genuine version
  conflicts still block startup. Kiosk pairing is preserved. [PR #103](https://github.com/patrickschiller/openclockwork/pull/103)
- Production Compose checks table and enum ownership before Prisma deploys
  migrations. A conflict stops startup before Prisma records a failed attempt.
  Existing failures require [review and recovery](https://github.com/patrickschiller/openclockwork/blob/v2.10.2/docs/MIGRATION_OWNERSHIP.md).
  [Issue #104](https://github.com/patrickschiller/openclockwork/issues/104) · [PR #105](https://github.com/patrickschiller/openclockwork/pull/105)

## Upgrade

No new database migration from 2.10.1. Back up and test the restore, then
deploy both verified images with the matching Compose files. Keep the
runtime-role or PIN overlay for restricted database logins.
[Upgrade guide](https://github.com/patrickschiller/openclockwork/blob/v2.10.2/UPGRADING.md#upgrading-to-2102)

## Docker images

- `ghcr.io/patrickschiller/openclockwork-api:2.10.2`
- `ghcr.io/patrickschiller/openclockwork-web:2.10.2`

# OpenClockwork v2.10.1

## Team booking corrections and account integrity

- HR can void an approved booking for another employee from **Working times**.
  The original interval, approvals, actor and mandatory reason remain in
  the authorised history. Open corrections and outdated revisions block the
  action. [Issue #101](https://github.com/patrickschiller/openclockwork/issues/101)
- Team accounts exclude rejected and voided entries before applying daily
  rules and breaks. Recheck historical balances, regenerate affected reports
  and reconcile previous ERP imports by booking ID. Existing files and
  external systems are unchanged.
- For intervals over 24 elapsed hours, managers and HR must each review
  both timestamps and confirm individually. Bulk approval skips these items.
  [API clients](https://github.com/patrickschiller/openclockwork/blob/v2.10.1/docs/TEAM_MODE.md#void-an-approved-booking)
  must send the current confirmation or receive HTTP 409.
- **About and licence** follows **Account security** in the account menu
  with consistent alignment. [PR #100](https://github.com/patrickschiller/openclockwork/pull/100)

## Upgrade

No new database migration or bulk data update from 2.10.0. Back up first,
verify both images, deploy them together and reload the PWA. Earlier versions
must complete the 2.10.0 upgrade first. Solo permissions are unchanged.
[Upgrade guide](https://github.com/patrickschiller/openclockwork/blob/v2.10.1/UPGRADING.md#upgrading-to-2101)

## Docker images

- `ghcr.io/patrickschiller/openclockwork-api:2.10.1`
- `ghcr.io/patrickschiller/openclockwork-web:2.10.1`

# OpenClockwork v2.10.0

## Security and post-quantum readiness

**Before updating:** reserve downtime and stop writers. Keep current volumes,
roles, configuration and historical keys. Verify the two image digests, take
an encrypted recovery set, restore it in isolation and run the target image's
read-only preflight **before** starting migrations. Do not copy the fresh
environment over a live one. After migration or the first new hash or file,
**switching back only the images is not a rollback**. Restore the complete old
set and reconcile subsequent writes and revocations before reopening.
[Required 2.10.0 procedure](https://github.com/patrickschiller/openclockwork/blob/v2.10.0/UPGRADING.md#required-for-2100)

- Two additive migrations. New passwords and safe completed legacy sign-ins
  use Argon2id. At 72 UTF-8 bytes and above, replace ambiguous legacy
  credentials explicitly. No blanket password/PIN reset, mandatory pairing or
  automatic bulk encryption. JSON bearer, QR/PIN devices, ERP and cron
  continue in the compatibility profile. A cached 2.9 app shell may require
  an update and one fresh login even in compatibility mode; reopen online
  without clearing kiosk storage.
- Activate protected same-origin browser sessions and optional WebAuthn
  second factors separately. Expect re-login, a PWA refresh and one handover
  per installed kiosk storage context. Verify replacement access before
  enforcing HR/owner MFA. Shared demos cannot register credentials.
- Versioned application keys, read-only secret sources and optional separate
  database roles. The new HTTPS template needs explicit initial activation.
  Existing deployments retain their settings.
- Opt in to AES-256-GCM attachments; plan key escrow and spare space for
  legacy conversion. Encrypted backup/restore is an operator procedure,
  not a scheduled service. Database fields and old exports are not encrypted
  by this change.
- Optional hybrid X25519MLKEM768 TLS 1.3 key exchange at the edge and
  separate ML-DSA-65 signatures for offline audit archives. Test each hop,
  ERP client and device before strict admission; old clients may be excluded.
  This does not upgrade certificate signatures or guarantee quantum safety.
- Verify both container images, their provenance and component inventories
  before use. These are conventional supply-chain signatures.
- The black W-hand mark now appears in the app, kiosk, Team PDFs and
  Solo printouts. Custom installation logos still take priority. Project
  quantities, their units and the edit button line up in reports.
  [PR #98](https://github.com/patrickschiller/openclockwork/pull/98)
- Fixed the iPad kiosk handover on restart. Reopen the original Home Screen
  app without clearing website data. If a separate proxy sets response
  headers, check the [iPad guide](https://github.com/patrickschiller/openclockwork/blob/v2.10.0/docs/IPAD_TERMINAL_SETUP.de.md).

[Cryptography reference](https://github.com/patrickschiller/openclockwork/blob/v2.10.0/docs/POST_QUANTUM_CRYPTOGRAPHY.md)
· [Deutsch](https://github.com/patrickschiller/openclockwork/blob/v2.10.0/docs/POST_QUANTUM_CRYPTOGRAPHY.de.md)
· [Installation](https://github.com/patrickschiller/openclockwork/blob/v2.10.0/docs/INSTALLATION.md)
· [Account and key operations](https://github.com/patrickschiller/openclockwork/blob/v2.10.0/docs/ACCESS_OPERATIONS.md)
· [Files and recovery](https://github.com/patrickschiller/openclockwork/blob/v2.10.0/docs/SECURITY_OPERATIONS.md)
· [Hybrid TLS](https://github.com/patrickschiller/openclockwork/blob/v2.10.0/docs/HYBRID_TLS.md)
· [PIN and archives (German)](https://github.com/patrickschiller/openclockwork/blob/v2.10.0/docs/TERMINAL_AUTH_OPERATIONS.de.md)
· [Verify images](https://github.com/patrickschiller/openclockwork/blob/v2.10.0/docs/VERIFY_IMAGES.md)
· [OpenAPI](https://github.com/patrickschiller/openclockwork/blob/v2.10.0/apps/api/openapi.json)

## Docker images

- `ghcr.io/patrickschiller/openclockwork-api:2.10.0`
- `ghcr.io/patrickschiller/openclockwork-web:2.10.0`

# OpenClockwork v2.9.0

## Weekly shift plans, optional accounts, branding and activity quantities

- HR can prepare and activate a weekly schedule, manually or from a CSV.
  A published assignment overrides the usual schedule only on its effective
  dates. Changes during the week preserve completed days.
  [Issue #92](https://github.com/patrickschiller/openclockwork/issues/92)
- Team employees can record time by PIN without an email address or password.
  HR can add or remove web access without recreating the employee. Removing it
  invalidates existing sessions. QR scanning still requires a login.
  [Issue #65](https://github.com/patrickschiller/openclockwork/issues/65)
- Set your own installation name, logo, accent colour and operator support
  link. Login, navigation, the PWA, terminals and HR working-time PDFs use
  the same settings. OpenClockwork attribution is retained.
  [Issue #57](https://github.com/patrickschiller/openclockwork/issues/57)
- At PIN terminals, optionally enter a quantity for the completed activity
  within 30 seconds after a switch or one-tap clock-out. Time is already
  saved; skipping is always possible. The recorded unit stays with its
  segment. Correct quantities without changing attendance or approvals and review
  customer report and CSV totals by person, activity and unit. This is off
  by default; review employee participation, access and retention before use.
  [Issue #84](https://github.com/patrickschiller/openclockwork/issues/84)
- The new controls are available in German, English and Swedish.
  [Feature guide and CSV example](https://github.com/patrickschiller/openclockwork/blob/v2.9.0/docs/TEAM_290.md)

## Before you try it

- In the shared demos, branding is a private preview, not a way to publish
  an operator identity. Test installation, PIN pairing and custom PDF headers
  on your own instance. Use only synthetic data in the public demos.
- A previously installed shortcut may keep its old icon. Reload the page
  after the update and try a new shortcut before removing an old one.
  Do not clear the paired kiosk's browser storage.

## Upgrading from 2.8.0

Back up PostgreSQL and attachments and deploy matching API and web images.
Five migrations preserve existing credentials and schedules. Integrations
must accept a null employee email and must not assume every worker can
authenticate. No existing installation is opted into quantity capture.
Refresh open tabs and installed PWAs. Keep the existing PIN secrets and
apply the runtime-role grants when using the PIN overlay. To roll back,
restore the matching database backup as well as the earlier images.
[Upgrade guide](https://github.com/patrickschiller/openclockwork/blob/v2.9.0/UPGRADING.md#required-for-290)
· [Container setup](https://github.com/patrickschiller/openclockwork/blob/v2.9.0/docs/CONTAINER_DEPLOYMENT.md)
· [PIN operations (German)](https://github.com/patrickschiller/openclockwork/blob/v2.9.0/docs/TERMINAL_AUTH_OPERATIONS.de.md)
· [OpenAPI](https://github.com/patrickschiller/openclockwork/blob/v2.9.0/apps/api/openapi.json)

## Docker images

- `ghcr.io/patrickschiller/openclockwork-api:2.9.0`
- `ghcr.io/patrickschiller/openclockwork-web:2.9.0`

# OpenClockwork v2.8.0

## Booking corrections and Swedish translation

- In **Working times**, direct managers and HR can ask an employee to check a
  specific Team booking. Include a reason and, optionally, suggested times.
  The employee can edit those times in **My requests** before submitting the
  correction. The booking changes only after normal approval, including HR
  confirmation when required. An outdated request cannot overwrite a newer
  booking. [Issue #93](https://github.com/patrickschiller/openclockwork/issues/93)
- Select **Svenska** in the web app to use Swedish in Solo and Team mode
  and in HR working-time PDFs. Language selection does not change the working
  timezone, schedule or holiday calendar. Thanks to
  [Claes Norin](https://github.com/Infraverket) for the Swedish translation.
  [Issue #94](https://github.com/patrickschiller/openclockwork/issues/94)

## Upgrading from 2.7.2

Back up PostgreSQL and attachments. Deploy matching 2.8.0 images and verify
migration `20261218210000_correction_prompts`. Existing bookings and requests
need no backfill. Clients with exhaustive request, state or event enums must
handle the new values. Reopen browser and PWA tabs.
[Upgrade guide](https://github.com/patrickschiller/openclockwork/blob/v2.8.0/UPGRADING.md#required-for-280)

## Docker images

- `ghcr.io/patrickschiller/openclockwork-api:2.8.0`
- `ghcr.io/patrickschiller/openclockwork-web:2.8.0`

# OpenClockwork v2.7.2

## Team terminal setup

- Employee profiles show whether clocked terminal breaks are configured in the
  selected work schedule, or in the default schedule when none is assigned.
  The read-only status does not indicate whether the break action is available
  in the current shift. The German troubleshooting guide explains how to set
  up flexible clocked breaks without automatic deductions.
  [Issue #89](https://github.com/patrickschiller/openclockwork/issues/89)
- Removed the GitHub Sponsors link from the README.
  [PR #90](https://github.com/patrickschiller/openclockwork/pull/90)

## Upgrading from 2.7.1

- Back up PostgreSQL and attachments, deploy matching 2.7.2 API and web images,
  and reopen browser and PWA tabs. No database migrations or breaking changes.
  Terminal booking and break calculation are unchanged.
  [Upgrade guide](https://github.com/patrickschiller/openclockwork/blob/v2.7.2/UPGRADING.md#required-for-272)

## Docker images

- `ghcr.io/patrickschiller/openclockwork-api:2.7.2`
- `ghcr.io/patrickschiller/openclockwork-web:2.7.2`

# OpenClockwork v2.7.1

## Container security updates

- Update the API runtime and both image build stages from Node.js 24.22.3
  to 24.24.0 LTS; CI and release verification use the same patched version.
  [Node.js security release](https://nodejs.org/en/blog/release/v24.24.0)
- Update the unprivileged web runtime from nginx 1.30.8 to 1.30.9.
  Both base images remain pinned to verified registry manifest digests.
  The updated Node.js Alpine image uses Alpine 3.25 (previously 3.24).
  [nginx security advisories](https://nginx.org/en/security_advisories.html)

## Upgrading from 2.7.0

- Back up PostgreSQL and attachments and deploy matching 2.7.1 API and web
  images. This patch changes no application behavior or database migrations.
  Preserve operating mode, volumes, timezone and credentials. If skipping
  older releases, follow their upgrade requirements too.
  [Upgrade guide](https://github.com/patrickschiller/openclockwork/blob/v2.7.1/UPGRADING.md#required-for-271)

## Docker images

- `ghcr.io/patrickschiller/openclockwork-api:2.7.1`
- `ghcr.io/patrickschiller/openclockwork-web:2.7.1`

# OpenClockwork v2.7.0

## Team bookings and approvals

- Employees with direct web booking permission can switch to another assigned
  project or service order during a running booking. The segments share the
  same boundary and the break calculation follows the whole attendance.
  [PR #81](https://github.com/patrickschiller/openclockwork/pull/81)
- An assigned HR admin can review an employee's time booking or correction as
  supervisor and then confirm it as HR when required. The steps have separate
  audit entries and the employee cannot approve their own submission.
  [PR #82](https://github.com/patrickschiller/openclockwork/pull/82)
- The Team Cockpit can focus on one employee across booking status, approvals,
  requests and history. It shows the employee's overtime and vacation accounts.
  Authorised reviewers can edit the allocation of a running booking while
  retaining the clock-in time. HR can edit vacation allowance and opening
  overtime balance.
  [PR #83](https://github.com/patrickschiller/openclockwork/pull/83)

## Working-time comparison

- Expand the covered absence days for an employee to see sickness, training,
  approved vacation and approved special leave, along with full- or half-day
  coverage, target reduction and net time booked. The report uses confirmed
  contractual schedules, so weekends count where scheduled. Public holidays
  and contractual days off do not reduce the target.
  [PR #80](https://github.com/patrickschiller/openclockwork/pull/80)

## Upgrading from 2.6.0

- Back up PostgreSQL and attachments, deploy matching 2.7.0 API and web images,
  and reopen browser and PWA tabs. This release adds no database migrations.
  [Upgrade guide](https://github.com/patrickschiller/openclockwork/blob/v2.7.0/UPGRADING.md#required-for-270)
- The OpenAPI contract adds covered absence details and documents running
  project switches in Team mode.
  [OpenAPI contract](https://github.com/patrickschiller/openclockwork/blob/v2.7.0/apps/api/openapi.json)

## Docker images

- `ghcr.io/patrickschiller/openclockwork-api:2.7.0`
- `ghcr.io/patrickschiller/openclockwork-web:2.7.0`

# OpenClockwork v2.6.0

## Employee administration in Team mode

- HR can find employees by name, personnel number or email and filter by
  account status. The directory uses a compact table on wider screens and
  stacked rows in narrow desktop windows. Returning from a profile restores
  the search, filter and keyboard focus.
- Open an employee directly to manage their personal details, working time,
  contract history and account access. Work schedule assignments are saved
  explicitly and confirmed contract periods are preserved. The profile also
  provides role, password, terminal PIN and activation controls.
- Employee administration is available on desktop and wide tablets. On small
  touch screens, direct links open an **Open on desktop** page with an option
  to copy the exact destination. Employees can still book time, scan QR codes,
  manage requests and open the calendar on mobile.
  [Team mode guide](https://github.com/patrickschiller/openclockwork/blob/v2.6.0/docs/TEAM_MODE.md#manage-an-employee-profile)

## Other changes

- Documented the optional commercial provider listing and aligned the Apache
  License 2.0 text and attribution notices.
  [PR #78](https://github.com/patrickschiller/openclockwork/pull/78)

## Upgrading from 2.5.0

- Deploy matching 2.6.0 API and web images using the existing database schema,
  database volume and attachment volume. Reopen browser and PWA tabs to load
  the new interface.
  [Upgrade guide](https://github.com/patrickschiller/openclockwork/blob/v2.6.0/UPGRADING.md#required-for-260)
- The OpenAPI document carries version 2.6.0 with the existing employee
  endpoints, payloads and server-side authorization rules.
  [OpenAPI contract](https://github.com/patrickschiller/openclockwork/blob/v2.6.0/apps/api/openapi.json)

## Docker images

- `ghcr.io/patrickschiller/openclockwork-api:2.6.0`
- `ghcr.io/patrickschiller/openclockwork-web:2.6.0`

# OpenClockwork v2.5.0

## Vacation cancellation and birthday greetings in Team mode

- Employees and HR administrators can cancel pending vacation requests or
  approved vacations. For approved leave, cancellation is available until the
  first day begins in the installation's timezone. HR can search by employee
  and vacation dates. Cancellation
  restores the applicable vacation balance, updates the calendar and retains
  the approval and cancellation history.
  [PR #73](https://github.com/patrickschiller/openclockwork/pull/73)
- HR administrators can optionally record or clear an employee's birth date.
  Employees see a dismissible greeting after signing in on their birthday.
  The greeting respects reduced-motion preferences. The full birth date is
  available only in the HR employee detail view.
  [PR #76](https://github.com/patrickschiller/openclockwork/pull/76)

## Security

- In Team mode, managers can access other employees' time entries only for
  their direct reports. Project and work-schedule administration requires
  the appropriate authenticated roles.
  [PR #70](https://github.com/patrickschiller/openclockwork/pull/70)
- Authentication now uses revocable sessions with refresh-token rotation and
  replay protection. Repeated failed sign-ins are rate limited.
  [PR #71](https://github.com/patrickschiller/openclockwork/pull/71)
- Realtime events signal changes without including record data. The server
  rechecks sessions and disconnects clients whose access is no longer valid.
  [PR #72](https://github.com/patrickschiller/openclockwork/pull/72)

## Upgrading from 2.4.0

- Back up PostgreSQL and attachments, then apply the two forward migrations
  for authentication sessions and optional employee birth dates. Deploy
  matching 2.5.0 API and web images and reopen existing browser and PWA
  tabs. Keep the PIN overlay where configured so the migration service
  reapplies runtime database grants.
  [Upgrade guide](https://github.com/patrickschiller/openclockwork/blob/v2.5.0/UPGRADING.md#required-for-250)
- The upgraded API rejects refresh tokens issued before 2.5.0. Users may
  need to sign in again when their current access tokens expire.
- Custom realtime clients should treat events as signals to fetch current
  data from the authenticated API. Check the updated project and
  work-schedule permissions and handle HTTP 429 with the `Retry-After` header
  for password sign-ins.
  [OpenAPI contract](https://github.com/patrickschiller/openclockwork/blob/v2.5.0/apps/api/openapi.json)

## Docker images

- `ghcr.io/patrickschiller/openclockwork-api:2.5.0`
- `ghcr.io/patrickschiller/openclockwork-web:2.5.0`

# OpenClockwork v2.4.0

## Project activities at PIN terminals

- Team managers and HR can create a catalog of activities, rename or
  deactivate them, and delete activities with no bookings. Each project can
  use a catalog or service orders. Authorised users can also allocate an
  existing Team booking to a catalog activity in the web app. [PR #60](https://github.com/patrickschiller/openclockwork/pull/60)
- HR can enable activity selection per PIN terminal. After identifying,
  employees can choose an activity from an assigned project's catalog. They
  can apply it when they confirm clock-in, remember a choice for later, or
  switch activities during a running booking. The kiosk suggests the last
  eligible choice.
- A switch closes one project segment and opens the next within the same
  attendance booking. Breaks are calculated across the complete booking.
  Project reports show the catalog activity, and ERP exports retain the
  separate free-text activity description.

## Scheduled workday accounting in Team mode

- HR can opt fixed daytime schedules into scheduled workday calculation.
  Early clock-ins remain recorded, and credited time starts at the later of
  the scheduled start and the employee's actual clock-in. Employees clock
  out themselves. Time after the scheduled end is credited and shown
  separately. [PR #68](https://github.com/patrickschiller/openclockwork/pull/68)
- The calculation applies one configured break deduction across the day's
  eligible bookings. Changes to this calculation take effect the next local
  day and preserve the rules used for earlier dates. Choose either this
  calculation or terminal break stamping per schedule.
- The time account and working-time comparison include the calculated net
  time. The **Working Times** table and CSV show credited gross time and
  time after the scheduled end. The PDF uses its booking-day calculation.
  [Team mode guide](https://github.com/patrickschiller/openclockwork/blob/v2.4.0/docs/TEAM_MODE.md#scheduled-workday-calculation)

## Other changes

- Updated the attribution in Settings and administration. [PR #67](https://github.com/patrickschiller/openclockwork/pull/67)
- Refreshed the documentation for terminal breaks and booking permissions.
  [PR #62](https://github.com/patrickschiller/openclockwork/pull/62)
- Removed the retired standalone Solo test stack. Use the shared Compose
  test stack for Solo and Team. [PR #63](https://github.com/patrickschiller/openclockwork/pull/63)

## Upgrading from 2.3.0

- Back up PostgreSQL and attachments, then apply the three forward migrations
  for project activity catalogs, PIN activity selection and scheduled workday
  policies. For PIN deployments, keep the existing Compose overlay so its
  migration service reapplies runtime database grants.
- Deploy matching 2.4.0 API and web images and reopen browser, PWA and kiosk
  tabs. Activity selection and scheduled workday calculation are opt-in.
  [Upgrade guide](https://github.com/patrickschiller/openclockwork/blob/v2.4.0/UPGRADING.md#required-for-240)
- API clients can use the updated contract for activity catalogs, PIN
  selection, booking allocation and working-time report fields.
  [OpenAPI contract](https://github.com/patrickschiller/openclockwork/blob/v2.4.0/apps/api/openapi.json)

## Docker images

- `ghcr.io/patrickschiller/openclockwork-api:2.4.0`
- `ghcr.io/patrickschiller/openclockwork-web:2.4.0`

# OpenClockwork v2.3.0

## Terminal booking in Team mode

- Employees can start and end breaks at enabled QR and PIN terminals. An
  optional work schedule defines start times, break windows and tolerances.
  The original punches remain visible alongside the assessed times. HR and
  responsible managers can review flagged cases.
  [Discussion #40](https://github.com/patrickschiller/openclockwork/discussions/40)
- HR can disable direct browser and PWA attendance booking per employee.
  The setting covers clock-in, clock-out and daily blocks. QR and PIN
  terminal booking, the dashboard, booking history and requests remain
  available. Direct web booking is enabled by default.
  [Discussion #54](https://github.com/patrickschiller/openclockwork/discussions/54)
- Saving a new or edited terminal closes the setup editor directly, including
  when it first activates the terminal.

## Upgrading from 2.2.2

- Back up PostgreSQL and attachment data, then apply both additive
  migrations with the existing migration service. They add terminal break
  capture and the employee's web-booking setting. Existing employees keep
  web booking enabled.
- Deploy matching API and web images. Keep the installation's existing
  data and follow the steps in the [upgrade guide](UPGRADING.md).
  The release retains Node.js 24 LTS and nginx 1.30.8 from v2.2.2.

## Docker images

- `ghcr.io/patrickschiller/openclockwork-api:2.3.0`
- `ghcr.io/patrickschiller/openclockwork-web:2.3.0`

# OpenClockwork v2.2.2

## Container security update

- Build the application and run the API on Node.js 24 LTS, replacing the
  end-of-life Node.js 20 base. CI and release checks use the same Node.js version.
- Serve the web application on the patched nginx 1.30.8 non-root image. The
  container still listens on port 8080.

## Upgrading from 2.2.1

- Back up your PostgreSQL databases and attachment volumes. Deploy the matching
  API and web images. If deploying them separately, apply the API image first
  and check that `/api/health` reports `2.2.2` before replacing the web image.
- No new database migrations, configuration changes, or seed/reset operations
  are required for this patch.

## Docker images

- `ghcr.io/patrickschiller/openclockwork-api:2.2.2`
- `ghcr.io/patrickschiller/openclockwork-web:2.2.2`

# OpenClockwork v2.2.1

## Requests and approvals in Team mode

- Employees can reopen, edit, save and resubmit returned requests. The draft
  retains its ID, attachments, history and the reason it was returned.
  Reconnecting preserves unsaved edits. Editing only the reason preserves the
  original timestamps, including at daylight-saving transitions. [PR #46](https://github.com/patrickschiller/openclockwork/pull/46)
- A closed time booking outside its permitted working frame requires approval
  first from the employee's currently assigned manager and then from HR.
  Employees and reviewers can see the next stage and decision history. The
  approval view uses the full capture to calculate breaks for split bookings.
  If no eligible manager is assigned, HR must correct the assignment before approval
  can proceed. [PR #47](https://github.com/patrickschiller/openclockwork/pull/47)
- Employees can request a correction to a specific existing booking and
  reviewers can see the proposed changes. Final approval updates that booking
  in place, retaining its ID and recording the before/after values. Revision and
  overlap checks protect the booking if its data changed during review.
  [PR #48](https://github.com/patrickschiller/openclockwork/pull/48)

## Working-time comparison and Team cockpit

- The working-time report compares contractual target with recorded net
  working time for a selected week, month or custom period. It includes
  employees with zero recorded hours. HR confirms effective-dated contract
  periods and the working-day and holiday rules used in the calculation. Gaps
  in confirmed history leave target and difference unknown. Completed pending
  bookings count towards the provisional actual total. The difference covers
  the selected period and excludes carried balances.
  [PR #49](https://github.com/patrickschiller/openclockwork/pull/49)
- The Team cockpit gives managers access to their current direct reports and
  HR an organisation-wide view. It shows today's booking status and known
  core-time obligations, brings both booking approval workflows together, and
  offers employee history and a calendar. A running booking records clock
  activity. Physical presence is unverified.
- Managers and HR can start a timer, record a past interval or record
  permitted absences and requests on behalf of an employee in scope. The
  audit records the acting person, employee, action, values and reason.
  Normal approval rules still apply. Use the organisation's access and
  retention controls for employee histories and include only operationally
  necessary information in reasons.
  [PR #50](https://github.com/patrickschiller/openclockwork/pull/50)

## Upgrading from 2.2.0

- Take a consistent backup and apply four additive migrations. They add review
  markers for existing bookings, references and snapshots for targeted
  corrections, confirmed contract periods and proxy audit history. Existing
  pending outside-frame bookings start at manager review. The upgrade leaves
  historical contract facts for HR to confirm and records proxy audit events
  from actual actions. Keep the database, attachment volumes, credentials and
  working timezone. Production uses its existing data without a seed or reset.
- Use matching API and web images. When updating them separately, deploy the
  API and migrations first, check that `/api/health` reports `2.2.1`, then
  deploy the matching web image and reopen browser or PWA tabs. PIN installations
  keep their existing Compose overlay so its migration service reapplies
  runtime grants. Follow the
  [upgrade guide](https://github.com/patrickschiller/openclockwork/blob/v2.2.1/UPGRADING.md).
- Review the [updated API contract](https://github.com/patrickschiller/openclockwork/blob/v2.2.1/apps/api/openapi.json)
  for booking approvals, request revisions, working-time comparisons and
  cockpit operations. The Working Times table and CSV count only time within
  the selected period. HR PDFs include complete bookings selected by their
  local start day. See the
  [working-time export guide](https://github.com/patrickschiller/openclockwork/blob/v2.2.1/docs/WORKING_TIME_EXPORTS.de.md)
  for the distinction. QR/PIN tablet workflows remain available.

## Docker images

- `ghcr.io/patrickschiller/openclockwork-api:2.2.1`
- `ghcr.io/patrickschiller/openclockwork-web:2.2.1`

Use the same pinned release or verified image digests in production. The
release workflow also publishes the `latest` image tags.

# OpenClockwork v2.2.0

## Working-time PDFs for HR

- HR can download a working-time PDF alongside the existing CSV export for one
  employee, several selected employees, or all employees in the chosen period.
  Historical records of inactive employees remain selectable. Each employee
  starts on a new page in a combined document.
- Reports include the employee's name and personnel number, reporting period,
  export timestamp, installation timezone, full start/end dates and UTC offsets,
  gross time, rule-based break deductions, net time, booking status and totals.
  Elapsed time retains second precision in the report. Stored break-rule
  snapshots determine deductions; changing a schedule does not rewrite history.
- Pending completed bookings are labelled provisional. Open bookings are
  flagged and excluded from totals; rejected and cancelled entries are omitted.
  Overnight work belongs to its booking's start day, so daily subtotals are
  booking-day totals rather than calendar-day compliance checks. Full dates and
  UTC offsets make overnight work and daylight-saving transitions traceable.
- PDF downloads enforce HR authorization and organization scope. Location data,
  free-text notes and project details are excluded. Combined PDFs contain
  personal data for several employees: restrict access and share them only with
  the intended recipients.
- Requested in [Discussion #37](https://github.com/patrickschiller/openclockwork/discussions/37).
  A [two-page example PDF](https://github.com/user-attachments/files/33845433/openclockwork-arbeitszeitnachweis-beispiel.pdf)
  uses synthetic data only. Read the
  [German working-time export guide](https://github.com/patrickschiller/openclockwork/blob/v2.2.0/docs/WORKING_TIME_EXPORTS.de.md)
  for selection, calculations and limitations.

## Legal context in Germany

- Employers must generally record the beginning, end and duration of daily
  working time. German law does not prescribe a universal PDF layout or a
  general PDF-export requirement for these records. See the
  [BMAS working-time recording FAQ](https://www.bmas.de/DE/Arbeit/Arbeitsrecht/Arbeitnehmerrechte/Regelungen-zur-Arbeitszeit/Fragen-und-Antworten/faq-arbeitszeiterfassung.html)
  and the [BAG decision of 13 September 2022, 1 ABR 22/21](https://www.bundesarbeitsgericht.de/entscheidung/1-abr-22-21/).
- [Section 16(2) ArbZG](https://www.gesetze-im-internet.de/arbzg/__16.html)
  requires the records specified there, including work beyond the working-day
  limit under section 3 sentence 1, to be retained for at least two years.
  [Section 17(1) MiLoG](https://www.gesetze-im-internet.de/milog/__17.html)
  separately requires covered employers, notably for specified marginal
  employment and sectors, to record beginning, end and duration by the end of
  the seventh following calendar day and retain the records for at least two
  years. Its scope and exemptions matter: this seven-day deadline is not a
  general deadline for every employment relationship.
- Automatic break deductions do not prove that breaks were actually taken.
  The PDF states this limitation; it does not record actual break intervals.
  Employers remain responsible for accurate, complete records, actual breaks,
  lawful processing, access and retention. The export is a documentation aid,
  not a certification of legal compliance or a complete payroll statement.
  For minimum-wage documentation,
  [BMAS confirms that signatures are not required](https://www.bmas.de/DE/Arbeit/Arbeitsrecht/Mindestlohn/Dokumentationspflicht/dokumentationspflicht.html).
  The cited rules prescribe neither PDF/A nor export certification;
  sector-specific rules and agreements may apply.
  Legal sources were reviewed on 22 October 2026.

## Upgrade and compatibility

- Upgrading from 2.1.0 adds no database migrations and requires no seed, reset,
  new secret or change to the working timezone. Preserve existing data,
  attachment volumes, configuration and historical migrations. When skipping
  older releases, follow their intervening requirements, including the 2.1.0
  PIN migration. See the
  [upgrade guide](https://github.com/patrickschiller/openclockwork/blob/v2.2.0/UPGRADING.md).
- Deploy matching API and web images. If deployed separately, update the API
  first, wait for `/api/health` to report `2.2.0`, then deploy the web image.
  Reopen existing browser/PWA tabs to load the new export controls. The API
  contract and generated web client include the PDF endpoint; existing CSV
  exports, working-time accounts, approvals and break policies remain supported.
- The PIN/QR functionality introduced in 2.1.0 and personnel-data access controls
  introduced in 2.0.1 are retained. PIN deployment still requires its independent
  secrets, restricted runtime role and operator-managed audit retention.

## Docker images

- `ghcr.io/patrickschiller/openclockwork-api:2.2.0`
- `ghcr.io/patrickschiller/openclockwork-web:2.2.0`

The release workflow also updates each image's `latest` tag. Pin `2.2.0` or a
verified digest for production and use the same release for both images.

# OpenClockwork v2.1.0

## PIN tablet terminals

- Team installations can offer personal-number/PIN identification alongside
  the existing smartphone QR flow. HR chooses QR, PIN or both per terminal.
  Employees identify at the paired tablet and explicitly confirm clock-in or
  clock-out; identifying alone never books time. No employee smartphone is
  required for PIN.
- HR can generate an independent eight-digit terminal PIN, see it once, reset
  it, disable it or unlock a temporary lockout. PINs preserve leading zeros and
  use salted Argon2id hashes with an independent versioned pepper. Account
  passwords and employee sessions remain separate.
- Device-bound challenges and short-lived booking grants, shared database rate
  limits and lockouts protect the flow. Credential/device/method changes revoke
  pending permissions. Atomic booking and bounded identical retries prevent
  duplicate time entries after a lost network response.
- German and English kiosk/HR screens clear identity and credentials after
  completion, cancellation, backgrounding or timeout. There is no offline
  booking queue. Existing QR, geofence and working-time rules remain supported;
  shared terminals remain unavailable in Solo mode.

## Audit and operations

- HR has a filtered terminal audit view. Events record operations and outcomes
  without PINs, personal numbers, access tokens or booking grants. An HMAC chain,
  database mutation protection and a restricted runtime role support export and
  integrity verification. Successful PIN bookings and their audit commit together.
- The release includes runtime-role configuration, audit export/verification
  tooling and a production PIN Compose overlay. Independently protected external
  audit anchors, retention and key custody remain operator responsibilities;
  local file permissions do not provide a WORM or compliance guarantee.
- [README](https://github.com/patrickschiller/openclockwork/blob/v2.1.0/README.md),
  [FEATURES](https://github.com/patrickschiller/openclockwork/blob/v2.1.0/FEATURES.md)
  and [ROADMAP](https://github.com/patrickschiller/openclockwork/blob/v2.1.0/ROADMAP.md)
  document shipped PIN support and the separate planned RFID extension.

## Upgrade and compatibility

- One additive migration, `20260930090000_terminal_pin_credentials`, extends
  2.0.1. Existing terminals retain QR-only defaults; no employee PIN is invented
  and PIN is not enabled automatically. Preserve existing database/attachment
  volumes, configuration and working timezone. Back up before migration; do not
  seed or reset an existing installation.
- Enabling PIN requires independent `TERMINAL_PIN_PEPPER` and
  `TERMINAL_AUDIT_KEY` values plus separate migration and restricted runtime
  database roles. Existing QR-only installations do not require those new keys.
  See [upgrade instructions](https://github.com/patrickschiller/openclockwork/blob/v2.1.0/UPGRADING.md)
  and [PIN operations](https://github.com/patrickschiller/openclockwork/blob/v2.1.0/docs/TERMINAL_AUTH_OPERATIONS.de.md).
- Deploy matching API and web images. If deployed separately, update the API
  first, wait for `/api/health` to report `2.1.0`, then deploy the web image.
  Reopen existing browser/PWA tabs to load the new interface. The personnel-data
  access controls introduced in 2.0.1 are retained.
- This delivers the PIN-first increment of
  [Issue #33](https://github.com/patrickschiller/openclockwork/issues/33).
  RFID/keyboard-wedge readers and RFID plus PIN remain future work.

## Docker images

- `ghcr.io/patrickschiller/openclockwork-api:2.1.0`
- `ghcr.io/patrickschiller/openclockwork-web:2.1.0`

The release workflow also updates each image's `latest` tag. Pin `2.1.0` or a
verified digest for production and use the same release for both images.

# OpenClockwork v2.0.1

## Security fix

- Fixes read authorization in Team mode for personnel records, time accounts, vacation
  balances, leave allowances, absences and working-time violations in
  [PR #34](https://github.com/patrickschiller/openclockwork/pull/34), following a
  finding from Codex Security Cloud. Employee lists and individual personnel
  records now follow the authenticated actor's permitted scope. The related
  account, vacation-balance, leave-allowance, absence and violation reads require
  authentication and enforce access to the actor's own data, their direct reports
  or the HR administrator's permitted scope. Absence lists without an employee
  filter are scoped as well; an explicit unauthorized employee filter is rejected.
- Keeps substitute selection and project assignment working through an
  authenticated employee directory containing only IDs, first names and last
  names. These selectors no longer require the full personnel-record list.
- Updating existing installations to 2.0.1 is recommended. See the
  [security advisory](https://github.com/patrickschiller/openclockwork/security/advisories/GHSA-4f2x-4pf8-wwx6)
  for affected endpoints and mitigation.

## Upgrade and compatibility

- There are no new database migrations when upgrading from 2.0.0. Keep the
  existing database, attachment volumes, identities, configuration and working
  timezone. Do not seed or reset an existing installation for this update.
  When upgrading from an older release, also follow its intervening migration
  and upgrade requirements.
- Read the [upgrade guide](https://github.com/patrickschiller/openclockwork/blob/v2.0.1/UPGRADING.md)
  and take a consistent backup before updating. Deploy matching API and web
  images. If deploying them separately, deploy the API first and wait for
  `/api/health` to report `2.0.1`, then deploy the web image. Reopen existing PWA
  or browser tabs if they continue using a cached bundle.
- Custom API clients must handle `401` and `403` responses and must not assume
  `GET /api/employees` exposes every employee's personnel record. Use
  `GET /api/employees/directory` for names and IDs needed by substitute and
  project-assignment selectors. Keep personnel, account, vacation-balance,
  `GET /api/employees/:employeeId/leave-allowances`, `GET /api/absences` and
  `GET /api/violations` reads authenticated and within the actor's permitted
  scope. Consult the
  [OpenAPI contract](https://github.com/patrickschiller/openclockwork/blob/v2.0.1/apps/api/openapi.json)
  for the updated directory response.

## Docker images

- `ghcr.io/patrickschiller/openclockwork-api:2.0.1`
- `ghcr.io/patrickschiller/openclockwork-web:2.0.1`

The release workflow also updates each image's `latest` tag. Pin `2.0.1` or a
verified digest for production and use the same release for both images.

# OpenClockwork v2.0.0

OpenClockwork 2.0 introduces two explicit ways to run the same application:
**Solo** for one person's work and customer time, and **Team** for established
employee, schedule, leave and approval workflows. This is a product-generation
major release, not a replacement of the existing Team application.

Existing 1.4.0 installations can upgrade directly: their data and identities are
retained, they stay in Team mode, and no Solo owner is invented. The new Solo
contracts and deliberately stricter maintenance tools are described below;
existing Team requests are not universally required to adopt Solo-only fields.

## Highlights

- A focused Solo workspace with authenticated owner setup, personal overview,
  timer, time history, calendar, customers, projects, reports and settings.
- One shared timer across browser sessions, atomic project switching, manual
  entries, corrections with reasons, cancellation and auditable history.
- Stable automatic break deduction across a capture group: splitting work or
  changing project does not restart the break threshold or deduct the same
  break twice. Calculations retain sub-minute precision.
- Customer and internal project allocation, service orders, billable time,
  filtered gross/break/net reports, CSV and printable customer statements.
- Optional, effective-dated personal targets, leave accounts and carry-over,
  holiday dates, break rules, daily target blocks, GPS and frame/core-time hints.
- Stronger session validation, protected last-administrator changes and
  conflict-aware updates, while preserving the existing Team data model's history.
- Separate public guides for
  [choosing an operating mode](https://github.com/patrickschiller/openclockwork/blob/v2.0.0/docs/OPERATING_MODES.md),
  [Solo mode](https://github.com/patrickschiller/openclockwork/blob/v2.0.0/docs/SOLO_MODE.md)
  and [Team mode](https://github.com/patrickschiller/openclockwork/blob/v2.0.0/docs/TEAM_MODE.md).

## Solo and Team workflows

### A personal workspace without fabricated HR processes

- A fresh Solo installation has one active owner. New Solo targets, leave
  accounting, break deductions, daily blocks, GPS and personal hints start
  disabled; enable only the rules you intend to use. Owner setup does not
  require an employee-management matrix or a manager approval workflow.
- Start, switch and stop the personal timer, or enter a completed interval
  manually. Future completed work and overlapping effective intervals are
  rejected. Corrections require a reason; cancellation retains the record and
  its history while removing its effect on totals.
- Personal days support free time, vacation, sickness and training, including
  half-day boundaries, editing, cancellation and history. These are direct
  personal records rather than requests sent to an imaginary approver.
- The interface supports English and German, light/dark themes, responsive
  layouts, keyboard-accessible confirmation dialogs and explicit pending/error
  states. Customer statements have a dedicated print layout, usable with the
  browser's print or Save as PDF function.

### Deliberate mode transitions

- Team retains employee administration, work schedules, leave requests,
  approvals, accounts and terminal workflows. Upgrade alone does not disable
  them or convert past Team entries into Solo entries.
- Administrators preview a mode change before applying it. Open timers block
  switching; entry into Solo also requires resolving other active employees,
  pending requests/time approvals and active terminals.
- Transitions preserve identities and records. Eligible active projects are
  assigned to the Solo owner without requiring a separate assignment step.
  Switch to Team before adding another active employee.
- Access mode changes immediately. If the current working-timezone day already
  contains effective work or time off, the accounting-mode change starts on
  the following calendar day. Its effective date is recorded so switching
  access mode does not rewrite that day's targets or leave treatment.
- Solo restrictions are enforced by the API, not merely hidden navigation:
  Team/HR routes and another person's private data do not become available by
  guessing a URL.

## Personal rules, precision and historical accounting

- Personal policies are versioned by effective date. Past policy changes are
  rejected, and a day with recorded accounting activity is protected against
  replacement by a new same-day policy. Future versions remain visible in
  settings. Existing time entries retain their captured break rules.
- A weekly target is distributed over the configured working days. Work from
  periods before target activation, or after its deactivation, is not silently
  turned into overtime. Historical mode and policy versions determine which
  work and targets belong in the account.
- Leave supports an annual base, explicit carry-over, optional carry-over
  expiry, and reasoned positive or negative adjustments tied to an allowance
  year. Only unused carry-over expires; consumed carry-over is not deducted
  again, and year-specific carry/adjustments do not recur in the next year.
- Personal summaries account for half days, year boundaries and inherited
  approved Team leave/absence history without double-counting overlapping
  sources. Enabling an account does not apply today's rules indiscriminately
  to earlier personal days.
- Core-time and frame checks are personal hints, not approval requirements.
  They evaluate completed past days, omit open/current-day work and avoid
  inventing missing attendance on empty or excused days.
- Capture groups use actual elapsed time. Their total automatic break is
  shared proportionally across segments, including repeated splits and
  project changes. Legacy ungrouped Team entries retain their existing
  calculation behavior. Rounding is a presentation concern, so the sum of
  rounded display rows can differ slightly from a separately rounded total.
- Reports clip intervals at local day and period boundaries using UTC
  instants. The entry form rejects nonexistent local times and requires an
  explicit UTC-offset choice for ambiguous repeated times around daylight
  saving changes.

## Customers, billable work and private exports

- Customers can be linked to projects; internal work does not require a
  customer. Projects have a default billable flag, service orders can override
  it, and the selected billable value is recorded on each time entry.
- New Solo projects are assigned to their owner transactionally. Where a
  project has active service orders, a booking must select an active order.
  Archived customers/projects remain available in history but cannot receive
  new bookings; archiving a running timer's target is blocked. A booked
  project's customer cannot be silently reassigned.
- `GET /api/reports/solo` and `GET /api/reports/solo.csv` are owner-scoped and
  filter by period, customer, project, service order, billable status or
  unassigned work. They distinguish gross interval time, allocated breaks,
  net working time and billable net time.
- Open timers, rejected entries and cancelled/voided work are excluded from
  final totals. Filtering a segment does not recalculate its capture group's
  break threshold from only the visible subset.
- Customer reports include customer-facing activities but omit internal
  notes and location details. CSV exports use UTF-8 with a BOM, quoted
  semicolon-delimited fields, timezone/period metadata and protection against
  spreadsheet-formula interpretation of dangerous text prefixes. Print
  layout omits navigation, filters and internal administrative controls.
- The billable flag classifies time only: it does not set a price, calculate
  tax, create an invoice or establish a payment claim.

## Authentication, concurrency and API compatibility

- HTTP authentication and token refresh check the employee's current active
  state, role and session version instead of relying on a stale role claim.
  Password changes and administrative/recovery resets invalidate earlier
  access and refresh tokens. Legacy tokens without a version are treated as
  version zero and stop working after the employee's session version changes.
- Realtime connections reject refresh tokens, enforce access-token expiry and
  check current employee/session/owner eligibility. Authorization is checked
  again before broadcasts; invalid sessions are disconnected and Solo events
  do not expose another employee's activity. HTTP remains the source of truth.
- Concurrent administrator changes cannot demote or deactivate the last active
  administrator. Solo employee-management restrictions also apply inside
  write transactions, not only at the controller boundary.
- Updates to existing Solo time entries, timer switches/stops, personal days
  and installation settings use revision checks. Stopping a Solo timer also
  identifies the open entry; Solo range allocation supplies the affected
  entry IDs/revisions. Stale state returns a conflict instead of overwriting
  a newer change. Clients should reload and ask the user to retry deliberately.
- Solo-only requirements do not make those fields mandatory for every legacy
  Team operation. Integrators should use the regenerated
  [OpenAPI contract](https://github.com/patrickschiller/openclockwork/blob/v2.0.0/apps/api/openapi.json),
  handle authentication/conflict failures, and reauthenticate after password
  changes rather than retrying a revoked session.
- Initial-owner bootstrap works only with an empty employee table. A separate
  trusted-operator recovery command resets the existing active Solo owner's
  password without replacing their identity or history; it is not a general
  account-creation or mode-bypass mechanism.

## Database migrations from 1.4.0

All five forward migrations run through normal `prisma migrate deploy`:

| Migration                              | Purpose                                                                                                                                                                                                                                                                                                                                                                        |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `20260908120000_solo_mode`             | Adds operating mode, installation settings/events, personal policy/day records, customers and time-entry audit history; adds project/customer and billable defaults, service-order inheritance, time-entry revision/void/capture-group/approval-mode fields, foreign keys and overlap/open-timer constraints. Existing installations receive a Team setting, not a Solo owner. |
| `20260908130000_solo_session_version`  | Adds `Employee.authVersion` with default zero for session invalidation.                                                                                                                                                                                                                                                                                                        |
| `20260908140000_solo_leave_versions`   | Adds explicit carry-over, expiry, adjustment/reason and allowance-year fields to personal policy versions.                                                                                                                                                                                                                                                                     |
| `20260908150000_solo_personal_windows` | Adds personal frame/core-time configuration and database validation of its stored shape.                                                                                                                                                                                                                                                                                       |
| `20260908160000_solo_required_target`  | Requires a non-null, positive, bounded weekly target whenever the personal target feature is enabled.                                                                                                                                                                                                                                                                          |

Existing employees, times, leave records and identifiers are retained. Historical
time entries receive neutral Solo metadata: non-billable, revision zero, no void
timestamp, no capture group and no Solo approval-mode classification. The new
migrations do not replace their existing 1.4.0 break snapshots or calendars.
No intermediate 1.5.0 release or demo reseed is required.

## Deployment, upgrade and rollback

- Read the [upgrade guide](https://github.com/patrickschiller/openclockwork/blob/v2.0.0/UPGRADING.md)
  before applying 2.0.0. Keep the current database/attachment volume identities,
  credentials and explicit working `TZ`; do not apply UTC merely because it
  is the default for a new installation.
- Pause writers and take a consistent database/attachment backup before the
  first upgraded API starts. Use unique timestamped destinations outside the
  checkout and Docker storage, protect configuration/secrets, encrypt backups,
  keep an off-machine copy, and test restoration into a separate empty target.
- Deploy matching API and web images, API first when deploying separately;
  wait for `/api/health` to report `2.0.0`. Existing PWA/browser tabs may need
  reopening after an update. Normal production startup migrates, never seeds
  or resets, but an image change can therefore trigger a schema migration.
- Do not run `docker compose down -v`, volume-pruning/removal commands, Prisma
  resets or demo seeds against production. Named volumes alone are not a
  backup or a deletion lock; external volumes protect against Compose-managed
  deletion, not a Docker administrator or loss of the host.
- A new production Solo installation should have its own project, credentials,
  network and persistent volumes, with no published database port. Existing
  development or acceptance data must not be erased to manufacture an empty
  installation. Production backup scheduling, encryption, off-machine storage
  and recovery policy remain operator responsibilities.
- Forward migrations are not automatically reversible. This release does not
  declare a migrated 2.0.0 database safe to run with 1.4.0 binaries. For a full
  rollback, stop writers and restore the matching pre-upgrade database,
  attachments and configuration to an isolated recovery target before a
  deliberate cutover; retain the failed state for investigation.

## Deliberately stricter maintenance tools

Development/test/demo commands now require explicit non-production targets and
operation-specific opt-ins. E2E runs must identify a matching test database
explicitly; seed/reset commands reject production execution and unclassified
database names. Existing scripts that relied on a generic database name or
inherited production `DATABASE_URL` need updating rather than weakening the
guard. In particular, a demo-reset job running with `NODE_ENV=production` is
not a supported exception. These are intentional maintenance-tool compatibility
changes, not a new requirement for ordinary Team HTTP requests.

Development Compose no longer seeds automatically and starts with demo mode
disabled. Scheduled demo resets require an explicit opt-in and run against a
separate disposable database in a non-production environment. Existing
databases keep their names.

See the exact configuration and migration steps in the
[maintenance section of the upgrade guide](https://github.com/patrickschiller/openclockwork/blob/v2.0.0/UPGRADING.md#development-test-and-demo-maintenance).
The guards provide defense in depth; they do not make a privileged database
credential or destructive Docker command safe to share with a development shell.

## Validation and known limits

Validation covers automated domain/API/UI regressions plus separate Docker
upgrade/restore and representative browser workflows, including grouped break
deduction, cross-tab timers, revisions, policy history, leave expiry, timezone
boundaries and customer report output. Print-to-PDF output was also checked.
This is not a claim that every device/browser, operational recovery procedure
or long-running production scenario has received a universal manual sign-off.

- CAUR agent-usage accounting, automated model/token/runtime collection,
  invoice creation, prices, tax calculations and combined human/agent billing
  remain outside this release.
- Solo is one owner in one installation, not multi-tenant SaaS or a customer
  self-service portal. Team remains the mode for multiple active employees.
- One deployment working timezone governs day and policy boundaries; there
  are no independent per-employee working timezones. Changing display language
  does not change the working calendar or timezone.
- Maintained holiday presets cover German states. Other calendars can use
  explicit custom dates, supplied for each applicable year. There is no claim
  of automatic worldwide employment-law or accounting compliance.
- Optional targets, breaks and hints are configurable behavior, not legal
  advice. Current-day core hints are intentionally deferred, and the overview
  account cards show the current year through today rather than an arbitrary
  historical/future account-date selector.
- CSV/PDF output is a time statement, not an invoice. Browser printing/download
  behavior and access to local attachments still depend on the deployed
  environment. No automatic off-site backup or zero-data-loss guarantee is
  enabled by choosing Solo mode.

## Docker images

- `ghcr.io/patrickschiller/openclockwork-api:2.0.0`
- `ghcr.io/patrickschiller/openclockwork-web:2.0.0`

Pin a release version or verified image digest; do not use `latest` or a mutable
development image tag for unattended production upgrades.

# OpenClockwork v1.4.0

## Highlights

- Makes work policies country-neutral: employees can use no holiday calendar,
  an optional German state preset, or explicit custom holiday dates. New employee
  forms and bootstrap accounts start with an explicit zero-day leave allowance.
- Adds configurable automatic break deductions to work schedules. New schedules
  start without deduction rules; time entries capture the active rules so later
  schedule edits do not change their historical break deductions.
- Preserves existing installations through a forward migration of employee
  calendars, schedule policies, and time-entry break snapshots.
- Detects the browser's English or German language, falls back to English, and
  respects supported regional date formats. Fixes date-only leave displays and
  upcoming-leave filtering across timezone and year boundaries.
- Establishes UTC as the default deployment and new-terminal timezone, with an
  explicit `TZ` setting for Docker installations.
- Adds a prominent [roadmap](https://github.com/patrickschiller/openclockwork/blob/v1.4.0/ROADMAP.md)
  for complete Solo mode, customer invoicing, CAUR usage accounting, and combined
  human/agent billing. These capabilities are planned, not implemented in 1.4.0.

## Upgrade notes

- Back up PostgreSQL and request attachments before upgrading. Keep existing
  data and attachment volume names; do not use `docker compose down -v`.
- **Set `TZ` explicitly to the installation's existing working timezone before
  upgrading.** Use `Europe/Berlin` if that was the previous implicit default.
  Existing terminal timezones stay unchanged.
- Set `OPENCLOCKWORK_VERSION=1.4.0` and follow the
  [upgrade guide](https://github.com/patrickschiller/openclockwork/blob/v1.4.0/UPGRADING.md),
  including the notes for any skipped releases.
- Review calendars, contractual leave allowances, and schedule break rules after
  upgrading. Existing allowances and German calendar behaviour are retained;
  neutral defaults apply when creating new records.
- Update external clients to use `holidayCalendar`, `holidayDates`, and
  `breakRules` from the regenerated OpenAPI contract. The deprecated `bundesland`
  alias remains supported for German state selections, but responses can now
  contain `null`. Conflicting legacy and canonical calendar selections are rejected.
- When API and web are deployed separately, deploy the `1.4.0` API first and
  wait for `/api/health` to report version `1.4.0`; then deploy the web image.
  Docker Compose performs this ordering automatically. Close and reopen existing
  PWA/browser tabs if they continue displaying a cached application version.

## Database migrations

- `20260907120000_international_work_policies` adds employee holiday calendars
  and custom dates, schedule break rules, and time-entry break-rule snapshots.
- Existing state selections become their equivalent `DE-XX` preset. Legacy
  invalid state values retain the previous resolver's `DE-NW` fallback.
- Existing schedules and entries retain the previous 360-minute/30-minute and
  540-minute/45-minute deduction thresholds. Employees who relied on an implicit
  schedule receive an explicit preserving schedule when no default schedule exists.
- The migration allows nullable legacy `bundesland` values and changes only the
  default for newly created terminals to UTC. It retains existing rows and runs
  atomically during normal API startup; no manual SQL is required.

## Compatibility and changed defaults

- New employees default to `holidayCalendar: "NONE"` and `holidayDates: []`;
  new schedules default to `breakRules: []`. Clients and setup procedures that
  relied on automatic German holidays, break deductions, or a 30-day allowance
  must now configure their intended policies explicitly.
- API clients must tolerate nullable `bundesland` responses. Persisted time-model
  enum identifiers remain compatible; their UI labels are translated.
- UTC replaces the implicit Europe/Berlin deployment fallback. Explicitly retaining
  the existing working timezone is required to preserve day and schedule boundaries.

## Docker images

- `ghcr.io/patrickschiller/openclockwork-api:1.4.0`
- `ghcr.io/patrickschiller/openclockwork-web:1.4.0`

## Known limitations

- The API still uses one installation working timezone for day and schedule
  boundaries. Per-workspace and per-employee working timezones remain planned.
- Maintained holiday presets currently cover German states. Other calendars can
  use explicit custom dates, supplied separately for each relevant year.
- The UI currently supports English and German. Country-neutral configuration
  does not imply automatic compliance with a jurisdiction's work or billing rules.
- Solo mode, invoice creation, and CAUR-based agent billing remain roadmap items.
