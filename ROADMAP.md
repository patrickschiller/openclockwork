# OpenClockwork Roadmap

OpenClockwork is a public, Apache-2.0 self-hosted application for personal work
and Team time and attendance. Version **2.6.0** introduces a searchable Team
employee directory and dedicated HR profiles for working time, contract history
and account access. [Release notes](RELEASE_NOTES.md#openclockwork-v260)

The roadmap describes planned scope and dependencies. See
[FEATURES.md](FEATURES.md) for available capabilities, the
[mode comparison](docs/OPERATING_MODES.md) for Solo and Team boundaries, and
[README.md](README.md) for installation.

## Delivery order

| Stage | Scope                                              | Status / dependency              |
| ----- | -------------------------------------------------- | -------------------------------- |
| 1     | Country-neutral configuration and defaults         | Released in 1.4.0                |
| 2     | Personal Solo workflow alongside Team              | Released in 2.0.0                |
| 3     | Team terminals, approvals and working-time reports | Released across 2.1.0–2.6.0      |
| 4     | Optional RFID terminal extension                   | Planned independently of billing |
| 5     | Customer billing and invoice creation              | Planned for Solo and Team        |
| 6     | CAUR usage import, attribution, and review         | Can progress alongside stage 5   |
| 7     | Agent billing and combined customer invoices       | Depends on stages 5 and 6        |

## 1. International foundation and remaining work

Implemented foundations include:

- [x] German and English UI, browser-language detection, English fallback, and
      locale-aware display formatting.
- [x] Explicit installation working timezone and independently configured kiosk
      display timezone, with UTC as the neutral deployment default.
- [x] Optional holiday calendars and custom dates; German regional calendars
      remain presets rather than defaults selected by language.
- [x] Configurable break thresholds and deductions, without imposing an
      automatic break policy on newly created schedules.
- [x] Explicit leave allowances and working-day masks, with no assumed annual
      leave entitlement for new employee records.
- [x] Preservation of existing calendars/schedules and stored break evidence.
- [x] Effective-dated personal policies and yearly leave information for Solo,
      including accounting boundaries during mode transitions.

Remaining internationalisation work:

- [ ] Multiple simultaneous employee/workspace working timezones. The current
      API uses one installation timezone for working-day and schedule boundaries.
- [ ] Maintained regional calendar imports/updates with visible coverage years;
      custom date lists require operators to maintain the periods in use.
- [ ] Additional UI languages, configurable regional week-start preferences, and
      an English equivalent of the German iPad operations guide.
- [ ] Broader effective-dated Team schedule and leave-policy administration,
      building on confirmed Team contract periods, break snapshots, and
      effective-dated Solo policies.
- [ ] Currency, address, tax, and invoice-format settings independent of UI
      language, as part of a future billing feature.

## 2. Solo and Team in 2.0.0

[The Solo guide](docs/SOLO_MODE.md) documents the shipped personal workflow.
[The Team guide](docs/TEAM_MODE.md) explains organisation setup and daily use.

- [x] Explicit first-owner bootstrap, authenticated setup, profile/password
      management, and local recovery of an existing active Solo owner.
- [x] Personal Overview, Times, Calendar, Customers, Projects, Reports, and
      Settings navigation without Team approval or terminal screens.
- [x] Live timer, manual intervals, direct reasoned corrections/cancellations,
      splitting, running project changes, revisions, and audit history.
- [x] Optional targets, leave accounting, holiday dates, break rules, personal
      time-window hints, daily blocks, and GPS.
- [x] Customer/internal projects, service orders, planned-hour budgets, billable
      classification, private notes, and protected archive/delete operations.
- [x] Owner reports with period/allocation filters, gross/break/net/billable-net
      distinctions, CSV output, and browser print/PDF.
- [x] Guarded mode previews and explicit transitions preserving history and
      defining accounting-effective dates.
- [x] Existing Team workflows retained, with existing installations remaining
      Team after upgrade.
- [x] Automated domain/API/UI regression coverage and local Docker acceptance
      work. Browser file/print handoffs and operator-specific rules still require
      validation in the actual deployment; see release notes for scope.

### Follow-up work

- [ ] Shared Team customer management and billable reporting beyond the current
      Solo-only screens, with explicit billing permissions.
- [ ] Invitations and guided onboarding of additional team members. Team
      currently uses administrator-created employee accounts.
- [ ] Rate management and invoice linking, delivered with the billing foundation.
- [ ] Further device/PWA coverage and any additional export delivery formats.
      The open proposal for mobile offline booking covers local storage and
      synchronisation. [Issue #55](https://github.com/patrickschiller/openclockwork/issues/55)

## 3. Team terminals, approvals and working-time reports

### QR/PIN terminals in 2.1.0

- HR chooses QR, PIN, or both for each Team terminal and manages separate
  eight-digit employee PINs. Successful identification gives the employee a
  short-lived, device-bound permission for an explicit booking action.
  [Issue #33](https://github.com/patrickschiller/openclockwork/issues/33)
- Terminal authentication uses shared attempt limits and supports revocation. HR
  can inspect authentication events. Operators can export the signed event chain
  for verification against an independent archive anchor.
  [PIN and audit operations](docs/TERMINAL_AUTH_OPERATIONS.de.md)

### Reporting and review in 2.2.x

- HR can export working-time PDFs for one, several, or all employees. The
  period report compares recorded net working time with contractual targets
  from HR-confirmed contract periods. [Working-time reports](docs/WORKING_TIME_EXPORTS.de.md)
- The Team cockpit shows today's bookings and pending reviews for managers'
  direct reports and gives HR an organisation-wide view. Managers and HR can
  record eligible entries on an employee's behalf with an audit trail. Returned
  requests can be edited and resubmitted, existing bookings can be corrected
  through a request, and outside-frame bookings go to the manager and then HR.
  [Release notes](RELEASE_NOTES.md#openclockwork-v221)

### Break stamping and terminal-only booking in 2.3.0

- Employees on a work schedule with break stamping enabled can start and end
  breaks at a QR or PIN terminal. Schedules can define planned starts, break
  windows and tolerances. The original punches remain visible alongside the
  assessed times, and HR or the assigned manager can review flagged cases.
  [Discussion #40](https://github.com/patrickschiller/openclockwork/discussions/40)
- HR can disable direct browser and PWA clock-in, clock-out and daily-block
  booking per employee. Terminal-only employees use QR or PIN to clock in and
  out and can access the dashboard, history and requests. The default allows
  direct web booking. [Discussion #54](https://github.com/patrickschiller/openclockwork/discussions/54)

### PIN activities and scheduled workdays in 2.4.0

- HR can create a project activity catalogue and enable activity selection at a
  PIN terminal. Employees can choose an assigned project and activity when
  clocking in or switch during a shift. Customer reports and CSV exports show
  the resulting activity segments. [PR #60](https://github.com/patrickschiller/openclockwork/pull/60)
- Team schedules can opt into a fixed scheduled workday. The calculation
  preserves punches, starts credit at the later of clock-in and scheduled start,
  applies a daily automatic break deduction, and reports time after the
  scheduled end in the working-time table and CSV. [PR #68](https://github.com/patrickschiller/openclockwork/pull/68)
- The project activity discussion also covers quantity tracking.
  [Discussion #39](https://github.com/patrickschiller/openclockwork/discussions/39)

### Vacation cancellation and account security in 2.5.0

- Team employees and HR can cancel pending vacation requests and can also cancel
  approved vacations before they start. Cancellation restores the balance and
  retains request history. [PR #73](https://github.com/patrickschiller/openclockwork/pull/73)
- HR can record an optional birth date for a personal greeting at Team sign-in.
  [PR #76](https://github.com/patrickschiller/openclockwork/pull/76)
- Team authorization limits manager access to direct reports. Login sessions
  can be revoked, and realtime notifications signal clients to refresh their
  data with the usual access checks.
  [PR #70](https://github.com/patrickschiller/openclockwork/pull/70), [PR #71](https://github.com/patrickschiller/openclockwork/pull/71), [PR #72](https://github.com/patrickschiller/openclockwork/pull/72)

### Employee administration in 2.6.0

- HR can find employees by name, personnel number or email and filter by
  account status. Dedicated profiles bring together personal details, working
  time, contract history and account access.
- Employee administration is available on desktop and wide tablets. On a
  compact touch screen, a direct link offers to copy the address for use on
  a desktop. [Team mode guide](docs/TEAM_MODE.md#manage-an-employee-profile)

## 4. Optional RFID terminal extension

The optional RFID increment covers keyboard-wedge readers and badge management.
Future reader support will need testing with the devices and badges chosen by
the operator. [Issue #33](https://github.com/patrickschiller/openclockwork/issues/33)

- [ ] Keyboard-wedge reader support through an explicit scan dialog, with a
      configurable manual submit or reader-Enter submit mode per terminal.
- [ ] Card enrolment, replacement, revocation, and transfer with HR permissions,
      protected card identifiers, and authentication audit coverage.
- [ ] RFID identification using the same limited booking permission and separate
      explicit clock-in/out confirmation; a scan never clocks time automatically.
- [ ] Reader format/focus validation, real-device acceptance, operational guidance,
      and QR/PIN regression coverage.

RFID work can proceed independently of the billing roadmap.

## 5. Customer billing and invoice creation

Invoices should be available in both Solo and Team mode, using the same customer,
project, permission, and audit model.

- [ ] **Billing profiles:** issuer and customer details, addresses, tax identifiers,
      invoice language, ISO currency, payment terms, payment instructions, and
      jurisdiction-specific invoice/tax settings. Do not assume German addresses,
      EUR, a particular tax rate, or a single national invoice format.
- [ ] **Rates and charge rules:** customer/project/service-order rates, hourly and
      fixed-fee lines, discounts, expenses, rounding, and effective dates. Preserve
      rate/currency snapshots and use decimal arithmetic for money.
- [ ] **From work to invoice:** select reviewed billable entries by customer and
      period, preview descriptions/quantities/rates, add manual lines, and attach an
      activity report. Track uninvoiced, reserved-for-draft, and invoiced work so the
      same entry cannot be charged twice.
- [ ] **Invoice lifecycle:** draft, review, issue with a unique configured number,
      due dates, payment status including partial payments, and overdue overview.
      Issued invoices retain their original contents; corrections and credits link
      to the affected invoice and keep their own history.
- [ ] **Documents and exchange:** printable/downloadable PDF, CSV/accounting
      export, and documented APIs. Add jurisdiction-specific structured invoice
      formats through explicit adapters and validation. Sending invoices or payment
      reminders requires a deliberate action or configured automation.
- [ ] **Permissions and data:** authorised billing roles, customer separation,
      backups and retention for documents, and an auditable connection from every
      invoice line to its time entries or other evidence.
- [ ] **Acceptance coverage:** tracked work → draft → issued document → payment
      or correction; rate changes, decimal rounding, currencies, access boundaries,
      and duplicate-invoicing prevention.

**Done when:** a Solo owner or authorised team member can create a reproducible
customer invoice from tracked work and follow it through payment or correction.

## 6. CAUR coding-agent usage accounting

[CAUR — Coding Agent Usage Record](https://github.com/patrickschiller/caur)
defines a vendor-neutral usage record for a completed or interrupted coding-agent
run. A future OpenClockwork integration should import explicitly supported schema
versions and provide attribution, review, and billing around the records. Its
design should follow the [CAUR specification](https://github.com/patrickschiller/caur/blob/main/SPEC.md)
and [JSON Schema](https://github.com/patrickschiller/caur/blob/main/schema/caur-v0.1.schema.json).

- [ ] **Ingestion:** validated file import and authenticated API ingestion, explicit
      supported schema versions, import diagnostics, and deduplication by `record_id`.
      Preserve original immutable records; corrections use new records linked by
      `supersedes`, with review of their impact on previously billed work.
- [ ] **Attribution:** assign each run/session to a workspace, customer, project,
      service order, and responsible person. Retain producer/harness versions, run
      identity, parent-run relationships, outcomes, and optional external trace
      references without importing trace payloads.
- [ ] **Measured usage:** preserve per-request provider/model identity, requested
      aliases, input/output/cache/reasoning token quantities, tool aggregates, and
      measurement provenance. Keep estimates visibly marked and missing quantities
      unknown. Reconcile equivalent measurements using CAUR's source precedence
      rather than adding them together.
- [ ] **Time and nested agents:** distinguish wall time, active/model/tool time,
      approval waits, and queue time. Overlapping intervals are unions, not sums;
      never blindly add child durations to parent time or child usage to an existing
      roll-up. Reject or flag records that cannot support a reproducible aggregation.
- [ ] **Cost evidence:** preserve list, contract, and effective cost interpretations,
      decimal amount strings, ISO currencies, measurement sources, and price
      references/versions. A supplied cost is evidence, not automatically a verified
      payable amount. Keep currencies separate until an explicit, recorded conversion.
- [ ] **Privacy:** store no prompts, responses, source code, patches, tool arguments,
      tool output, environment variables, or credentials. Minimise identities and
      protect accounting records with appropriate access, export, and retention rules.
      Ignore unknown extensions in calculations and enforce the same privacy boundary
      for any stored extension data.
- [ ] **Acceptance coverage:** duplicate delivery, out-of-order replacements,
      parallel/nested agents, mixed measured/estimated data, unknown quantities,
      failed/cancelled/timed-out runs, currency separation, and privacy violations.

**Done when:** records from independent agent harnesses can be imported, attributed,
and reviewed with reproducible totals and no duplicated usage or sensitive payloads.

## 7. Agent billing and combined invoices

- [ ] **Commercial rules:** explicitly configure whether to pass through verified
      costs, apply a markup, bill usage units or agent time, or use an agreed fixed
      fee. Separate actual resource cost, the customer's price, and human tracked
      time. Define how failures, retries, waits, and estimates affect billability.
- [ ] **Review and budgets:** show agent usage and costs by customer/project/run,
      budget progress, unresolved attribution, missing pricing, and estimates before
      charges are approved for invoicing. Unknown cost must not silently become zero.
- [ ] **Invoice integration:** combine human services and separately identifiable
      agent charges on one customer invoice, with clear units, quantities, rates,
      currencies, and optional usage evidence. Preserve links to contributing CAUR
      record IDs and the exact pricing/billing rule version.
- [ ] **Corrections and reconciliation:** prevent repeated imports or replacement
      records from generating duplicate charges. Reconcile usage totals with cost
      evidence; post-issue changes create explicit adjustments or credits instead of
      rewriting issued invoices.
- [ ] **Acceptance coverage:** customer/project → human work + agent runs → reviewed
      charges → invoice → payment/correction, including a nested-agent example and a
      corrected CAUR record that arrives after invoicing.

**Done when:** human work and coding-agent usage can be billed together with a
clear, reproducible trail from invoice line to source record and agreed price.

## Contributing and priorities

Delivery should remain incremental: focused domain tests, API/client consistency,
forward-only migrations, and upgrade verification for existing installations.
Proposals and implementation feedback are welcome through
[GitHub issues](https://github.com/patrickschiller/openclockwork/issues).
Contributions follow [CONTRIBUTING.md](CONTRIBUTING.md), including DCO sign-off.
