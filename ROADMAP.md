# OpenClockwork Roadmap

OpenClockwork is a public, Apache-2.0 self-hosted application for personal work
and Team time and attendance. Version **2.9.0** adds weekly shift plans,
optional employee logins, installation branding and optional activity
quantities. [Release notes](RELEASE_NOTES.md#openclockwork-v290)

The roadmap describes planned scope and dependencies. See
[FEATURES.md](FEATURES.md) for available capabilities, the
[mode comparison](docs/OPERATING_MODES.md) for Solo and Team boundaries, and
[README.md](README.md) for installation.

## Delivery order

| Stage | Scope                                              | Status / dependency                |
| ----- | -------------------------------------------------- | ---------------------------------- |
| 1     | Country-neutral configuration and defaults         | Released in 1.4.0                  |
| 2     | Personal Solo workflow alongside Team              | Released in 2.0.0                  |
| 3     | Team terminals, shifts, approvals and reports      | Released across 2.1.0–2.9.0        |
| 4     | Optional Team MCP server                           | Planned for 3.0.0                  |
| 5     | Legal safeguards for operating OpenClockwork       | Planned for 3.1.0                  |
| 6     | Single sign-on (SSO)                               | Planned for 3.2.0                  |
| 7     | Customer billing and invoice creation              | Follows SSO (stage 6)              |
| 8     | Agent billing and combined customer invoices       | Follows customer billing (stage 7) |

The two billing stages have no target versions yet. The
[unscheduled ideas](#unscheduled-ideas) are outside this sequence.

## 1. International foundation and remaining work

Implemented foundations include:

- [x] German, English, and Swedish UI, browser-language detection, English fallback, and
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

### Team bookings and corrections in 2.7.0 and 2.8.0

- Employees with direct web booking permission can switch between assigned
  projects during a running booking. The Team cockpit brings together an
  employee's bookings, requests and balances.
  [Release 2.7.0](RELEASE_NOTES.md#openclockwork-v270)
- Managers and HR can ask employees to review a booking. Only an approved
  correction changes the recorded time.
  [Release 2.8.0](RELEASE_NOTES.md#openclockwork-v280)

### Weekly shifts, terminal access, quantities and branding in 2.9.0

- HR can activate week-specific assignments without replacing the employee's
  regular schedule and create employees who clock in by PIN without a login.
- Teams can opt in to recording output per activity. The time booking
  finishes before the optional quantity prompt appears.
- Solo owners and Team HR administrators can customise the installation's
  identity without a separate build.
  [Release 2.9.0](RELEASE_NOTES.md#openclockwork-v290) · [Guide](docs/TEAM_290.md)

## 4. Optional Team MCP server in 3.0.0

- [ ] Offer an optional Model Context Protocol (MCP) server for Team mode.
      For example, a connected client could query bookings or request a
      correction using the person's existing permissions.
- [ ] Show a preview of each proposed change and require the signed-in person
      to confirm it in OpenClockwork.

## 5. Legal safeguards in 3.1.0

These safeguards support operators but do not guarantee legal compliance.

- [ ] Review the legal requirements relevant to operating OpenClockwork in Solo
      and Team mode, including working-time records and data protection.
- [ ] Document operator responsibilities and implement safeguards identified by
      the review, covering areas such as traceable corrections, data access,
      retention, and deletion.

## 6. Single sign-on (SSO) in 3.2.0

- [ ] Let team members sign in with their existing work account instead of
      managing a separate OpenClockwork password.
      [Issue #58](https://github.com/patrickschiller/openclockwork/issues/58)

## 7. Customer billing and invoice creation

This stage follows single sign-on (stage 6). Invoices should be available in
both Solo and Team mode, using the same customer, project, permission, and
audit model.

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

## 8. Agent billing and combined customer invoices

This stage follows customer billing and invoice creation (stage 7).

- [ ] **Commercial rules:** explicitly configure whether to pass through verified
      costs, apply a markup, bill usage units or agent time, or use an agreed fixed
      fee. Separate actual resource cost, the customer's price, and human tracked
      time. Define how failures, retries, waits, and estimates affect billability.
- [ ] **Review and budgets:** show agent usage and costs by customer and project,
      along with budget progress, unresolved attribution, missing pricing, and
      estimates before approval. Keep unknown costs visible during review.
- [ ] **Invoice integration:** combine human services and separately identifiable
      agent charges on one customer invoice, with clear units, quantities, rates,
      currencies, and optional usage evidence. Link each charge to its billing
      evidence and the version of the pricing rules used.
- [ ] **Corrections and reconciliation:** prevent duplicate charges and reconcile
      billed usage with cost evidence. Post-issue changes create adjustments or credits.
- [ ] **Acceptance coverage:** review and invoice human work and agent charges for
      the same customer, then record payment or correct an issued invoice.

**Done when:** human work and coding-agent usage can be billed together with a
clear, reproducible trail from invoice line to source record and agreed price.

## Unscheduled ideas

These are community suggestions. There is no commitment to implement either
one, and neither has a target version or release date.

- **Mobile offline time tracking and sync:** store bookings locally while
  offline and synchronise them when the connection returns.
  [Issue #55](https://github.com/patrickschiller/openclockwork/issues/55)
- **RFID time clock for Team terminals:** explore optional keyboard-wedge
  readers and HR-managed badges. A scan would identify the employee without
  automatically clocking them in or out; booking would still require explicit
  confirmation. Reader and badge support would need validation on real devices.
  [Issue #85](https://github.com/patrickschiller/openclockwork/issues/85)

## Contributing and priorities

Delivery should remain incremental: focused domain tests, API/client consistency,
forward-only migrations, and upgrade verification for existing installations.
Proposals and implementation feedback are welcome through
[GitHub issues](https://github.com/patrickschiller/openclockwork/issues).
Contributions follow [CONTRIBUTING.md](CONTRIBUTING.md), including DCO sign-off.
