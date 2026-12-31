# OpenClockwork Features

OpenClockwork 2.11.1 provides **Solo** personal work tracking and **Team** time and
attendance in one responsive, self-hosted application. Both keep deployment,
data, and configuration under the operator's control, with German, English,
and Swedish UI.

[Fixed in 2.11.1](docs/TEAM_MODE.md#team-settings) — Team overtime accounts
respect the tracking start date. Until then, employees and HR see the opening
balance and a notice that tracking has not started.

[New in 2.11.0](docs/TEAM_MODE.md#team-settings) — Team HR can set an
inclusive reporting start date, preview confirmed contracts for the start
month and enable direct HR decisions on new time reviews. A separate
[fresh-install overlay](docs/CONTAINER_DEPLOYMENT.md#portainer-fresh-install)
holds back writers during explicit Standalone security activation.

[New in 2.10.1](docs/TEAM_MODE.md#void-an-approved-booking) — Team HR can void
an approved booking with a reason and retained approval history. Reviews over
24 hours require individual confirmation. Rejected and voided bookings no
longer affect time balances or break calculations.

[New in 2.10.0](UPGRADING.md#required-for-2100): Argon2id password writes,
optional cookie sessions and passkeys, key rotation, encrypted attachments,
recovery tooling, hybrid TLS and independently verifiable release and audit
evidence. Existing deployments do not silently switch profiles.

[New in 2.9.0](docs/TEAM_290.md): HR weekly shift plans with import, Team
employees without a web login, optional activity quantities with separate
unit totals, and installation-wide operator branding. Quantity capture stays
off until a manager or HR explicitly enables it.
[Release notes](RELEASE_NOTES.md#openclockwork-v290) · [Upgrade guide](UPGRADING.md#required-for-290)

Since 2.6.0, Team employee administration has a searchable directory and dedicated HR
profiles. From an employee's profile, HR can assign a work schedule, review
confirmed contract periods and manage account access.
[Release notes](RELEASE_NOTES.md#openclockwork-v260) · [Upgrade guide](UPGRADING.md#required-for-260)

<p align="center">
  <img src="assets/screenshots/tablet/kiosk.png" alt="Paired OpenClockwork tablet kiosk with a rotating QR code" width="100%">
</p>

<p align="center">
  <img src="assets/screenshots/mobile/booking.png" alt="Mobile booking view" width="30%">
  <img src="assets/screenshots/mobile/terminal.png" alt="Mobile terminal scanner" width="30%">
  <img src="assets/screenshots/mobile/navigation.png" alt="Role-aware mobile navigation and overflow menu" width="30%">
</p>

## At a glance

| Audience          | Main capabilities                                                                                                                |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Solo owner        | Personal timer, direct corrections, calendar, customers, billable projects/orders, timesheets, optional effective-dated accounts |
| Employees         | Clock in/out, record terminal breaks, book permitted daily targets, manage requests and absences, and view time accounts         |
| Managers          | Review team requests, booking corrections and flagged punches, use bulk actions, and inspect project data                        |
| HR administrators | Manage employees, booking permissions, schedules, leave, projects, reports, terminal methods, PINs, and authentication audits    |
| Kiosk devices     | Pair once, offer QR or PIN, confirm attendance and breaks, offer optional PIN activity selection, and clear personal data        |
| Integrations      | Consume documented REST endpoints, generated types, realtime events, ERP exports, and health checks                              |

Employee, manager, HR, kiosk, and ERP capabilities in the table refer to Team.
Solo exposes only the owner's authorised personal endpoints; old Team routes
are blocked by the server, not just removed from the menu.

## Solo owner workflow

| Capability                | What it provides                                                                                                               |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Owner bootstrap and setup | One explicit owner, generated initial password, working-timezone confirmation, no mandatory HR policy                          |
| Personal navigation       | Overview, Times, Calendar, Customers, Projects, Reports, and Settings                                                          |
| Time capture              | One running timer, manual completed intervals, atomic running-project switch, optional activity and separate private notes     |
| Corrections and splits    | Direct owner edits, reasoned correction/cancellation, capture-group break preservation, revision conflicts, and audit history  |
| Calendar                  | Completed net time plus free days, vacation, sickness, and training; first/last half-day flags and cancellation history        |
| Customers                 | Name, optional code/internal note, archive/reactivation, and deletion protection for referenced records                        |
| Projects and orders       | Customer or internal projects, automatic owner assignment, service orders, planned-hour budgets, and net actual totals         |
| Billability               | Project default, inheritable order override, and per-booking billable/non-billable value; no monetary calculation              |
| Reports                   | Date/customer/project/order/billable/unassigned filters; gross, break, net, and billable-net totals; CSV and browser print/PDF |
| Optional policies         | Weekly target, leave account, holiday dates, break rules, personal frame/core hints, daily target blocks, and GPS              |
| Policy history            | Effective dates, scheduled versions, annual leave carry-over/expiry/adjustments, and recorded mode-accounting boundaries       |
| Identity and recovery     | Self-service profile/password changes and a local operator CLI limited to the existing active Solo owner                       |

Fresh Solo installations begin without target or leave accounts, automatic
breaks, regional holiday presets, time-window hints, daily blocks, or GPS.
Personal hints do not become Team approval obligations. Closed intervals cannot
overlap or end in the future; ambiguous manual/correction times require an
explicit offset during daylight-saving changes.

Reports exclude open timers and cancelled work from final totals and never
include private notes. Archive operations cannot strand a running timer on an
unbookable customer/project/order. A booked project cannot be reassigned to a
different customer; create a new project instead.

## Safe operating-mode changes

An upgrade retains the installation's mode. A mode preview checks blockers without
changing configuration; confirmation repeats the checks transactionally.
Entering Solo requires one remaining active administrator, no running timers,
no unresolved requests/time approvals, and no active terminals. Entering Team
requires completed timers before adding further people.

Identities, customers, projects, bookings, and history are retained. Solo work
keeps its original approval mode. Access changes immediately; when today already
contains effective work or time off, the accounting mode starts on the next
working-timezone calendar date. See [the mode guide](docs/OPERATING_MODES.md).

Solo customer management and personal billable reports are available in Solo
mode. The Team screens for employee approvals, terminals and organisation
reporting are available in Team mode.

## Mobile PWA

The React application is installable as a Progressive Web App with layouts for
desktop, tablet, and narrow phone screens. The compact profile icon
opens an identity menu with name, email, role, and logout. German, English,
and Swedish can be switched from the login, employee shell, and kiosk.

The primary phone navigation is intentionally task-focused. Solo uses
**Overview, Times, Calendar, Reports, More**; customers, projects, and settings
remain available from More. Team uses:

1. Dashboard
2. Booking
3. Terminal
4. Requests
5. More

Calendar, substitutes, absences, approval inboxes, project areas, and other HR
tools are available through the role-aware **More** menu. On a compact
touchscreen, a direct link to the employee directory, creation form or profile
shows **Open on desktop**. HR can use **Copy link** to continue at that address
on a computer or select the address manually if the browser blocks clipboard
access.

<p align="center">
  <img src="assets/screenshots/mobile/calendar.png" alt="Mobile annual absence calendar" width="45%">
  <img src="assets/screenshots/mobile/vacation-request.png" alt="Mobile vacation request with live leave balance" width="45%">
</p>

The PWA is online-first: mutations require server confirmation and are not
queued as offline bookings. A running server timer survives a disconnected
client. Downloads and print/PDF depend on the browser/OS handoff: verify the
actual saved file or print result in your deployment's browser, especially when
using an embedded browser surface.

The screenshots on this page show the Team and kiosk workflows.

## QR/PIN tablet terminals (Team)

OpenClockwork turns a standard tablet into a shared, branded time-clock display
without requiring RFID badges, proprietary readers, or biometrics. The mounted
device never acts as an employee and cannot call normal HR or time-entry APIs.

<p align="center">
  <img src="assets/screenshots/admin/terminals.png" alt="Terminal administration with geofence, pairing, and device state" width="100%">
</p>

| Capability             | What it provides                                                                                                                      |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Terminal configuration | Internal name, visible location, custom message, optional PNG/JPEG/WebP logo, IANA time zone, active state, and QR/PIN/both methods   |
| Optional GPS           | Run without any geofence, or require a fresh position inside a configured radius and maximum accuracy                                 |
| One-time pairing       | Short-lived code and kiosk URL; a new pairing revokes the previous active device                                                      |
| Kiosk PWA              | Dedicated manifest and full-screen view with time, date, location, custom branding, connection state, and automatic challenge refresh |
| Employee scanner       | Select clock-in, clock-out, or an available break action before scanning; use GPS when the terminal requires it                       |
| Device operations      | Last-seen monitoring, re-pairing, immediate device revocation, terminal deactivation, and permanent deletion                          |
| Time-zone handling     | IANA selection with the browser timezone suggested, UTC fallback, and server-side validation                                          |
| PIN identification     | Personal number and separate eight-digit PIN, shared lockout, and short-lived device-bound permission                                 |
| HR PIN management      | Generate a random PIN shown once, reset, disable, and unlock; no employee password reuse                                              |
| Shared-screen privacy  | Minimal confirmation identity, no employee session, and cleanup after completion, cancellation, inactivity, or background changes     |
| Booking confirmation   | Confirm the selected PIN action after identification; retry an uncertain response without duplicating the booking                     |
| PIN activity selection | Select a project and activity when clocking in, switch during a shift, or remember a choice for the next eligible PIN clock-in        |
| Authentication audit   | HR-filtered events, restricted runtime role, signed chain, and independent-anchor export/verification tooling                         |
| Durable audit trail    | Historical bookings retain terminal/GPS evidence snapshots even when kiosk-only records are removed                                   |

HR chooses QR, PIN, or both for each Team terminal. Saving a terminal closes
its setup editor, including on first activation. PIN requires independent
secrets and restricted runtime database rights. Operators administer the
independent archive and configure any required write-once retention.
Authentication audit events omit PINs, personal numbers, and booking grants.
See the [PIN operations guide](docs/TERMINAL_AUTH_OPERATIONS.de.md) for setup,
rotation, retention, and audit limits.

HR enables **Record breaks at the terminal** on an assigned work schedule. The
schedule can define scheduled starts, fixed break windows, a short break, and
tolerances. The configuration applies from the next shift. During an open shift,
employees select the break action before scanning QR or choose the available
action on the tablet after PIN identification. **Booking** shows the recorded and
assessed times under **Terminal punches**. See the
[terminal break guide](docs/TERMINAL_AUTH_OPERATIONS.de.md#gestempelte-pausen-und-zeitraster).

HR enables activity selection per PIN terminal. Eligible projects are active,
assigned to the employee, have an active activity and no service orders, and
have an active customer or no customer. The kiosk shows projects before their
activities. Clock-out remains directly available. Switching during an open
shift closes the previous segment and opens the new one at the same instant.
For activities with a configured unit, an optional keypad accepts a quantity
for the completed segment for up to 30 seconds. Skipping it never undoes
the time booking. A project report keeps different units separate.
See [PIN terminal activity setup](docs/TEAM_MODE.md#project-activities-at-pin-terminals).

The local iPad pilot includes a trusted-HTTPS Compose overlay, generated test
CA/server certificates, loopback-only raw service ports, an Nginx TLS gateway,
Guided Access guidance, a site acceptance checklist, and MDM recommendations.
See [the German iPad setup guide](docs/IPAD_TERMINAL_SETUP.de.md).

## Employee experience (Team)

| Capability                        | What it provides                                                                                                |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Personal dashboard                | Leave balance, overtime account, current booking, open requests, and detected core-time violations              |
| Clock in and out                  | PWA booking with optional GPS and project/service-order selection when direct web time booking is enabled       |
| QR terminal booking               | Scan a short-lived kiosk challenge and let the server validate identity, replay state, and optional geofence    |
| PIN terminal booking              | Identify with a personal number and separate PIN, then confirm the available attendance or break action         |
| Direct daily-target block         | Book the contractual daily target as one approved block when HR enables both direct web and daily-block booking |
| Core-time violation details       | Date, affected core window, violation type, boundary, and uncovered minutes                                     |
| Project and service-order booking | Book only to assigned active projects; active service orders become the required booking level                  |
| Activity per booking              | Store a customer-facing description or select a catalogue activity at an enabled PIN terminal                   |
| Retroactive booking changes       | Change the allocation and catalogue activity or free text on completed and approved entries                     |
| Entry splitting                   | Split a closed entry at a chosen time when work changes between projects                                        |
| Retroactive range booking         | Assign a past interval to a project; coverage is validated and existing entries are split as required           |
| Automatic break accounting        | Configurable schedule thresholds and deductions; no automatic deduction for new schedules by default            |
| Time accounts                     | Calculated target hours, actual hours, overtime, and opening balances                                           |
| Annual calendar                   | Year view for vacation, home office, special leave, sickness, training, and flextime                            |
| Requests                          | Vacation, home-office, special-leave, and time-adjustment workflows                                             |
| Vacation cancellation             | Employees and HR can cancel pending requests or upcoming approved vacations, with balance and history updates   |
| Half-day vacation                 | Independent first-day and last-day half-day selection                                                           |
| Live leave preview                | Available, approved, submitted, and calculated leave shown while creating a request                             |
| Substitute inbox                  | Accept or decline requests when named as a substitute                                                           |
| Absence records                   | Record sickness, training, and flextime days without mobile layout overflow                                     |
| Theme preference                  | Light, dark, or operating-system theme                                                                          |

**Allow direct web time booking** is enabled by default for new and existing
employees. HR can turn it off per employee to require QR or PIN for clock-in and
clock-out and disable direct daily blocks. The dashboard, booking history, and
requests stay available. See the [Team guide](docs/TEAM_MODE.md#employee-workday).

## Approval workflows (Team)

OpenClockwork models approvals as explicit state transitions instead of one
approved/rejected flag.

```text
Employee submits
  -> optional substitute confirmation
  -> manager approval
  -> optional HR confirmation
  -> approved
```

- Manager and HR inboxes from desktop and mobile navigation
- Substitute acceptance and rejection
- Manager approval, rejection, and return for correction
- Editing and resubmitting returned requests with their original history and
  attachments
- HR confirmation and rejection
- An HR admin assigned as an employee's supervisor can make both decisions in
  sequence from the same account. Each stage has its own audit entry.
- Bulk approval and rejection
- Request cancellation
- Complete workflow-event history
- Manager approval followed by required HR confirmation for closed bookings
  outside configured frames
- [Booking correction requests](docs/TEAM_MODE.md#request-a-booking-correction)
  from a direct manager or HR, with a reason, optional suggested times and
  an employee reply. Suggestions alone never change recorded hours.
- Corrections to specific existing bookings update the same booking on final
  approval and retain the prior and new values in its audit history
- File attachments for supported request types
- Daily-target blocks are approved directly when the employee has both booking
  permissions and all schedule, holiday, absence, conflict, frame, and break
  checks pass

## Team cockpit

Managers see their current direct reports and HR sees the organisation. The
cockpit shows today's booking status, applicable core-time windows and approved
absences. It marks unclear obligations when contract or schedule facts are
missing. A running timer records clock activity. Physical presence is unverified.

Use the person selector at the top to filter today's booking status, pending
time bookings and time corrections. Selecting a person also shows overtime,
remaining and approved annual leave, and leave awaiting approval. Open
**Pending absence requests** to review that person's applications or
**History and proxy actions** to see records and act on their behalf. In
**Today’s booking status**, select **Edit running booking allocation** to
update the project, order, or activity while keeping the original punch time. HR can
update the annual leave entitlement and opening overtime balance under
**Edit account settings**, and cancel eligible vacation requests in the history.

Managers and HR can review booking and correction approvals, start a timer or
add completed time, and record eligible absences or submit requests on an
employee's behalf within their scope. The history and calendar show bookings,
requests, absences and recorded actions for the selected employee and period.
Actions taken on an employee's behalf record the actor, employee, time, values
and reason. Existing approval requirements apply to those actions.

In **Working times**, responsible managers and HR can confirm an assessed start,
credit the original clock-in, or supply a missing break end. They record a
reason for the review, and the original punches remain visible.

## HR and administration (Team)

On a desktop browser or wide tablet, HR can open **Employees** and search by
name, employee number or email. **Account status** filters the directory to
**Active**, **Inactive** or **All**. Opening a profile and returning to the
directory preserves the search, filter and keyboard focus.

| Capability              | What it provides                                                                                                       |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Master data             | Name, employee number, email, optional birth date and manager                                                          |
| Working time            | Time model, weekly hours, leave, holidays, work schedule and direct web or daily-block booking permissions             |
| Contract history        | View and confirm historical contract periods independently of the current work schedule                                |
| Account & access        | Set roles and passwords, manage terminal PINs, and deactivate or reactivate accounts                                   |
| Roles                   | Employee, Manager, and HRAdmin access levels with role-aware navigation and endpoint guards                            |
| Time models             | Full-time, part-time, trust-based working time, and flextime                                                           |
| Work schedules          | Working-day masks, permitted frames, core-time windows, optional stamped breaks or scheduled workdays                  |
| Schedule assignment     | Assign individual schedules or bulk-assign by time model                                                               |
| Leave allowances        | Base leave, carry-over, adjustments, expiry dates, and adjustment reasons                                              |
| Holiday calendars       | Optional regional presets and custom dates used in target hours and vacation calculations                              |
| Absence administration  | Record and review sickness, training, and flextime entries                                                             |
| Approval operations     | Manager/HR inboxes, bulk actions, correction loops, and workflow history                                               |
| Terminal administration | Configure, activate, pair, monitor, revoke, re-pair, deactivate, or permanently delete tablet kiosks                   |
| Working-time reports    | HR-only CSV/PDF reporting for one, selected, or all employees. Optional locations appear in the table and CSV.         |
| Birthday greeting       | Optional per-employee birth date with a post-login banner and short fireworks when the installation-local date matches |

[Employee profile guide](docs/TEAM_MODE.md#manage-an-employee-profile)

Production starts with an empty database. The interactive
`prisma/create-admin.ts` bootstrap offers Solo or Team and creates exactly one
first owner/HR administrator,
prints a random initial password once, and refuses to run after any employee has
been created.

## Project management and reporting (Team)

Projects combine employee assignments, service orders, planned hours, actual
bookings, and customer-facing activity reports in one administrative workflow.

<p align="center">
  <img src="assets/screenshots/projects.png" alt="Project overview with PLAN/IST progress and service orders" width="100%">
</p>

- Project number, title, description, lifecycle, and optional PLAN hours
- Employee-by-project assignment matrix controlling booking eligibility
- Active/inactive service orders with their own PLAN hours, or a project
  activity catalogue with named activities that can be activated or deactivated
- Protection against deleting activities referenced by time entries
- PLAN/IST progress indicators at project and service-order level
- Protection against deleting referenced projects or service orders
- Detailed evaluations filtered by period, employee, project, and order
- Customer-facing activity report and CSV export showing catalogue activity
  names or free-text descriptions and the time segments booked to the project
- Project-independent HR working-time report for all closed, non-rejected entries
- Week, month or custom comparison of recorded provisional net time with the
  target from HR-confirmed contract periods. The report includes employees
  without bookings and flags dates with missing contract facts.
- Direct PDF download for individual employees or a bulk selection, with separate
  employee sections, personnel numbers, explicit timezone, full timestamps,
  booking-day/period totals, approval state, and warnings for open timers.
  The PDF is localised into the selected interface language (German, English,
  or Swedish).
- Historical inactive employees remain selectable for working-time exports
- Opt-in clock-in and clock-out locations in the report table and CSV export,
  combining durable terminal labels with available GPS coordinates and accuracy

PDFs exclude locations, project details, and private notes. For terminal breaks,
the PDF shows the assessed deduction and recorded break duration, with labels
for a corrected or missing break end. Where automatic deductions apply, the PDF
labels them and uses the policy stored with the booking.
See [German export requirements and limitations](docs/WORKING_TIME_EXPORTS.de.md).

Exports contain employee names and working-time data and must be handled as
personal data under the organisation's access and retention policies. Exact
clocking locations are excluded by default and require an explicit HR action;
operators must document a lawful purpose and suitable retention period before
using them.

## Configurable working-time rules (Team)

Working-time rules are visible in code and covered by focused tests. Operators
remain responsible for validating their organisation's exact policies.

- Configurable break calculation with explicit thresholds and deduction minutes
- Optional terminal rules for assessed starts and stamped breaks
- Optional scheduled workdays for fixed daytime schedules, with prospective
  policy versions, credited gross time, one daily automatic break deduction,
  and a separate after-scheduled-end duration in the working-time table and CSV
- Target/actual accounting derived from weekly hours and working-day masks
- Opening overtime balances and employee start dates
- Configurable working frames and multiple core-time windows
- Direct daily-target validation against holidays, absences, requests, existing
  entries, permitted frames, and automatic breaks
- Detailed core-time violation detection
- Special approval handling for out-of-frame entries
- Working-day and selected-holiday aware vacation calculation
- Half-day leave and carry-over expiry processing
- Multi-stage request workflows and workflow events

New employees start with no regional holiday preset and no assumed annual leave
entitlement. German state calendars remain optional presets; custom dates
support other national, regional, or company calendars. New schedules start
without automatic break deduction. Upgrade migrations preserve existing
employee calendars and break policies.

Working-day and schedule calculations use the deployment's configured `TZ`
(UTC by default). Per-employee working timezones and more built-in regional
calendars are planned; see [ROADMAP.md](ROADMAP.md). Operators must validate
local rules and calendar coverage for each period in use.

## Languages, accessibility, and responsive design

- German, English, and Swedish UI across login, Solo, employee, manager, HR,
  and kiosk routes
- Central translation catalogue for labels, validation, states, and empty views
- Browser-language detection with English fallback and regional date formatting
- Persistent language and theme preferences
- Localised working-time PDF exports in the selected interface language
- Keyboard-operable account and mobile overflow menus
- Semantic labels for navigation, forms, buttons, progress indicators, and QR
  images
- Narrow-screen layouts, including compact Solo navigation below 360 px, with
  regression coverage for 320/375 px layout constraints
- Accessible in-app confirmations for Solo calendar cancellation and unused
  record deletion, with Cancel initially focused and pending actions disabled

## Security and data handling

- Short-lived JWT access plus rotating refresh credentials; optional
  host-only, HttpOnly cookie renewal and in-memory access in the browser
- Optional password plus user-verified WebAuthn passkey; checked recovery
  and an owner/HR enforcement switch. Separate kiosk credentials
- Restricted database role for Solo/QR as well as PIN; versioned application
  keys, private file sources and an explicit incident procedure
- Employee identity taken from the authenticated token for live booking APIs
- Role-based guards for employee, manager, and HR endpoints
- Personnel and account access scoped to self, direct reports, or HR.
  Colleague selectors use an authenticated names-only directory.
- Dedicated API-key protection for machine-to-machine ERP exports
- Authenticated Socket.IO notifications with session validation before delivery
- Password hashing and durable login throttling by account and request source
- Server-side refresh sessions with token rotation, replay detection, and
  revocation for logout and credential changes
- Owner-only Solo access and stale-revision checks on personal mutations
- Separate `TERMINAL_QR_SECRET` for kiosk pairing and QR signing material
- Hash-only device credential storage and immediate revocation
- Separate Argon2id terminal PINs, shared attempt limits and lockouts, and
  device-bound booking permissions invalidated by credential/configuration changes
- Explicit PIN booking actions and transactional duplicate protection; shared
  tablets do not receive employee access or refresh tokens
- Authentication audit with a signed chain, restricted database writes, and
  export/verification tools; external archive and retention remain operator setup
- Short-lived challenges, daily key rotation, rate limiting, expiry, and
  per-employee replay protection
- Optional server-enforced geofences with maximum-accuracy validation
- Historical position/accuracy/radius snapshots retained when a terminal is
  deleted; pairing codes, devices, credentials, and QR challenges are removed
- Private filesystem storage with optional authenticated AES-256-GCM file
  encryption; separate operators' tools for encrypted backups and restore
- Optional X25519MLKEM768 at the TLS edge and offline ML-DSA-65 audit
  signatures. Neither changes certificate issuance or encrypts database fields
- Public demo reset controls that are explicitly disabled by default

OpenClockwork provides technical controls, but operators remain responsible for
TLS, secrets, access policy, legal basis, retention, backups, monitoring, and
incident response.

## API and integrations

The generated and committed OpenAPI specification lives at
[`apps/api/openapi.json`](apps/api/openapi.json).

- Authenticated employee clock-in/out, QR terminal actions, and terminal punch
  review for responsible managers and HR
- HR terminal/device lifecycle endpoints and least-privilege kiosk endpoints
- HR PIN reset/disable/unlock and paginated authentication audit; device-only
  challenge, PIN identification, project/activity options, and explicit booking
  and activity-selection endpoints
- Project activity-catalogue management and eligible activity lookup
- Per-employee direct web booking permission, plus daily-target eligibility and
  block creation
- Paginated ERP time-entry exports with project, service-order, and activity
  references
- Socket.IO invalidations prompt clients to fetch fresh data through the API
- Health endpoint for deployment checks
- Generated TypeScript client types for the web application
- Language-neutral API values translated by the web catalogue
- Solo installation/settings, personal days/history, owner time mutations,
  customers, and personal reports, protected by the active mode and owner identity

Machine-to-machine Team exports and terminal capabilities are not enabled by a
Solo API token. CAUR ingestion is not a hidden or experimental public endpoint
in this release.

## Self-hosting and operations

- Node.js 24 LTS application builds and API runtime, with unprivileged nginx
  1.30.8 for the web runtime
- Host-independent production Docker Compose with versioned API and web images
- Development Compose and a production-shaped build from source
- Trusted-HTTPS iPad overlay with runtime-configuration validation
- PostgreSQL with versioned Prisma migrations
- Separate persistent volumes for PostgreSQL data and request attachments
- Explicitly guarded synthetic seed data for disposable local evaluation only;
  normal development startup does not seed automatically
- Empty production bootstrap with a one-time Solo owner/Team administrator command
- Dedicated terminal QR signing secret configured through Compose
- Optional PIN Compose overlay separating database migration and runtime roles,
  independent PIN/audit secrets, and a separate local QR/PIN test stack
- [Container deployment guide](docs/CONTAINER_DEPLOYMENT.md) and
  [backup, migration, and rollback procedures](UPGRADING.md)
- Nx targets for lint, type-check, build, unit, integration, E2E, and browser
  tests

## Explore the project

- [Main README and installation guide](README.md)
- [Choose an operating mode](docs/OPERATING_MODES.md)
- [Use Solo mode](docs/SOLO_MODE.md)
- [Use Team mode](docs/TEAM_MODE.md)
- [Delivery history and roadmap](ROADMAP.md)
- [Set up and test an iPad terminal](docs/IPAD_TERMINAL_SETUP.de.md)
- [Operate PIN terminals and verify their audit](docs/TERMINAL_AUTH_OPERATIONS.de.md)
- [Upgrade an existing installation](UPGRADING.md)
- [Review published releases](https://github.com/patrickschiller/openclockwork/releases)
- [Contribute with DCO sign-off](CONTRIBUTING.md)
- [Review the security policy](SECURITY.md)
- [Inspect the OpenAPI specification](apps/api/openapi.json)
