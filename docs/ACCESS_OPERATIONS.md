# Account access, key changes and admission (2.10.0)

This is an operator procedure. [Upgrade first](../UPGRADING.md#required-for-2100).
For a new HTTPS installation follow the [empty-installation instructions](INSTALLATION.md#production-installation-step-by-step).
Use the same Compose project, environment file and ordered overlays for every
`oc` command below. Do not mix application versions or let old processes
write while preparing a change. Work on an isolated copy with synthetic
users first. Record the responsible person, scope, tested restore, cutover
and stop conditions. Never log passwords, codes, cookies, QR payloads,
pairing tokens, assertions, secret files, full Compose config or database URLs.

## Admission

With a 2.9.0 environment the default is compatibility. The fresh template is
different: it requests hardened keys, password rules, a separate database
role and one browser origin. Both require explicit operator decisions for
administrator MFA, file encryption, archive signing and TLS policy. The API
will not approve a new profile on startup. A missing setting after approval
is not an opt-out. Rehearse one control at a time; except for documented
transitions the switches are one-way.

1. Inventory clients, accounts, authorized recovery operators and key custody.
   Notify users. Close public access, stop web, API, replicas, writers,
   cron and queued jobs. Freeze an encrypted **matched** recovery set;
   restore it in isolation. Keep the database running. Finish migrations
   and grants as owner. Never pass the owner URL to application containers.
2. Stage the intended settings and secret mounts, including on every replica.
   Read the output of the one-shot security service. Its operator connection
   is distinct from the role being checked. `baseUpgrade` describes source
   health, `activation` the proposed change; check individual warnings,
   file counts, volume identities, roles, keys, pending migrations and
   external evidence. Missing or blocked prerequisites mean **stop**.
   `--restore-tested` records a decision in the output, not proof.
3. For an existing installation, execute separately and review each result:

```sh
oc run --rm --no-deps security preflight --restore-tested --require-activation
oc run --rm --no-deps security activate --writers-stopped --restore-tested
oc up -d --wait
oc ps
```

4. Record the approved revision. Check every instance's health, browser
   profile and signed-in security overview behind closed ingress. Confirm
   only the runtime database identity is present in the API, the planned
   sign-in and a protected sample operation succeed, and old processes no
   longer serve. Reopen ingress and jobs once. Capture a new recovery set.
   Stop on revision mismatch, an unexpected browser downgrade or unknown
   keys. Before approval revert the proposed config; after approval restore
   the complete set or repair forward. Never drop policy or history rows.
   See [reconciliation](../UPGRADING.md#failed-migration-new-hashes-or-files).

### Database identities

For Solo and Team/QR add `-f docker-compose.runtime-role.yml` to the base
file. For PIN use `-f docker-compose.terminal-pin.yml` instead. Set the
separate `MIGRATION_DATABASE_URL`, dedicated `TERMINAL_RUNTIME_DB_ROLE`,
`TERMINAL_RUNTIME_DB_PASSWORD` and matching restricted `DATABASE_URL`;
never repurpose an existing privileged or shared account. Use a fresh,
independent password. Set `OCW_RESTRICTED_RUNTIME=true` when activating
separation. Run `oc run --rm --no-deps migrate` before admission. Reapply
the grant step after every migration. The existing PIN overlay already
checks database privileges; retain existing credentials on a routine upgrade.

The migration login owns the application tables, enum types, migration
history and attachment transition journal. Check [ownership before deployment](MIGRATION_OWNERSHIP.md)
after changing roles or restoring a database. The API
must not own the database, schema, functions or tables, inherit other roles,
create schema objects, edit the security policy or update/delete/truncate
audit events. Review PUBLIC and default grants, schema search paths, role
membership and direct privileges. A preflight with `--runtime` requires
`checks.protectedRole: ready`. Test with the specific runtime identity, not
just the owner's view. Do not temporarily run the API as owner to resolve a
failure. Limit administration, archive and backup identities independently.

## Passwords, browser sessions and kiosks

- New and replaced passwords always use Argon2id (19 MiB, two passes, one
  lane, fresh 16-byte salt). Size for concurrent requests, not only idle
  memory; benchmark the identical container on the target. Four KDF workers
  and a bounded queue apply per process. Passwords and terminal PINs have
  separate lifecycles. No-login employees still have no web password.
- `OCW_STRONG_PASSWORDS=true` applies **15–128 Unicode code points** to
  new assignments, not a bulk reset. Compatibility: personal changes 12–72,
  HR 8–120. A fully authenticated, unambiguous bcrypt login upgrades the
  hash conditionally, not the credential version. At or over **72 UTF-8 bytes**
  or if input is ambiguous the old verifier remains. Do not truncate or
  silently rehash a supplied suffix. Follow the notice: sign in with a
  confirmed factor before replacing it or use authorized HR/Solo recovery.
  2.9 cannot authenticate Argon2id passwords. Restoring only the binaries
  may lock out HR or the owner.
- Choose one stable HTTPS origin for `API_CORS_ORIGINS` and
  `OCW_BROWSER_ORIGIN`, including a non-default port, no slash, wildcard,
  comma or path. Route API, app and Socket.IO together, preserving Host.
  Accept traffic only from the trusted proxy, strip untrusted forwarding
  headers, never cache API responses or log authentication material. Require
  modern secure-context browsers with cookies, site storage and Web Locks.
  Let the bundled web server serve `/runtime-config.js` and the live,
  non-cached `/runtime-security.json`. The latter proxies only the public
  API profile without credentials. A missing, stale or incompatible profile
  blocks startup; it does not switch the browser to legacy login. An unbundled
  client reads the same public profile at `/api/auth/browser/profile`.
  Test expired sessions, blocked storage, multiple tabs, queued downloads,
  the service worker and back/forward restoration. Close all old tabs,
  update the installed app and reopen online; don't erase kiosk storage.
  A stale 2.9 worker can still return the old page after maintenance. The
  non-cached startup script then hides the old shell, removes only the three
  legacy employee entries and asks for an update. This one-time local
  sign-in can be necessary even in compatibility mode; it is not revocation
  of other devices. Keep `/runtime-config.js`, `/shell-update.json` and
  `/sw.js` current on the same origin. A previously open or offline old
  client cannot be updated remotely: close it, reconnect and reload before
  use. Do not copy a 2.9 runtime script over the current build.
- Changing browser origin (including initial enablement), enabling enforced
  MFA or an incident invalidates **all** existing sign-in sessions. Notify
  users and bearer integrations. The new web client discards old employee
  tokens and requires re-login. Access tokens stay in memory (15 minutes);
  refresh is a rotating host-only Secure, HttpOnly, SameSite=Strict cookie
  (seven days). Same-origin checks and action-specific proofs cover cookie
  writes. On offline sign-out the local session is blocked, but server
  revocation remains pending: reconnect and check completion. Do not hand over
  a shared device until sign-out is confirmed.
- The legacy bearer login/refresh/logout remains separate, **not** a bypass
  for enrolled or mandatory MFA users. It cannot consume a browser family.
  Only live session-bound access tokens are eligible. WebSocket connections
  revalidate sessions. Replace clients relying on older sessionless claims.
- For an active kiosk reopen **the installed kiosk itself**, not an unrelated
  Safari context. The app stages a separate device cookie, proves receipt
  and confirms the swap. A lost response can be retried. Until confirmed
  preserve the original token and repeat in the same context. An expired,
  lost or revoked credential needs controlled HR re-pairing. Check device
  identity, one QR/PIN transaction and exactly one receipt. If the origin
  changes, previous host cookies and storage do not move: prepare a new
  pairing and revoke the old one. [iPad checklist](IPAD_TERMINAL_SETUP.de.md).

## Passkeys and replacement access

1. Enable the protected browser first. Exclude all shared accounts. On
   shared demos force `OCW_SHARED_DEMO=true` on the API **and** use the
   demo web configuration. Do not rely on a user-supplied header.
2. Sign in afresh. From account security register a user-verified WebAuthn
   passkey within five minutes. Challenges expire after two minutes. Cancelling
   does not authorize anything. Registration makes the factor mandatory for
   this account **immediately**; it is password plus passkey, not passwordless.
   Save the one-time display of new recovery codes privately, away from the
   device. Further enrollment replaces the code set and closes earlier
   sessions. Never send or store them in tickets or shared screenshots.
3. Sign in again with password and passkey. Use the recovery check to
   consume one code and record readiness. Retain at least one unused code.
   Try a separate authenticator and a replacement in an isolated rehearsal.
   Check the methods, events and readiness in account security. Verify every
   active HR user or the Solo owner before `OCW_ADMIN_MFA=true`. No
   administrator should be locked out by enabling the policy. Prepare a
   regular user before promotion; an unprepared role/mode change is refused.
4. Lost authenticator: choose the replacement-code route at sign-in. A valid
   password and unused code revoke sessions and authorize **only** registration
   of a replacement. Finish registration, secure the fresh codes, authenticate
   normally, then repeat the recovery check. If interrupted use a remaining
   code. An HR password reset alone never removes an enrolled factor.
5. For a hostname/origin change, prepare and verify an independent replacement
   route for **every** enrolled account first. Stop on any unprepared account.
   Test the destination's TLS, public hostname and re-pairing plan. Use
   `--domain-recovery-tested` in addition on the activation command. Credentials
   scoped to the old RP ID do not authenticate the new domain. Re-enroll via
   the replacement route on the new host, test the new factor and revoke old
   devices. Keep the original encrypted set until acceptance.

Only for a verified **Solo owner or the last active Team HR** without usable
codes, use a supervised local recovery with the owner database identity in a
restricted maintenance shell. Stop writers, independently verify the person's
identity and authorization, require dual control and record the reason.
Provide a new absolute file on a private encrypted mount, not the attachments
volume. Protect the terminal and command history; treat identifiers as private.

```sh
node --import tsx ops/recover-factor.ts "$EMPLOYEE_ID" "$ACCOUNT_EMAIL" "$PRIVATE_OUTPUT" --confirm-factor-loss
```

This invalidates previous codes and sessions. Securely hand the one-use,
ten-minute code to that person, remove the protected copy per policy and
audit the event. It does not disclose or reset the password, enable normal
access or turn off MFA. Check the new sign-in, replacement and security
events. Never reset a second person's credentials or edit factor tables.

## Keys and planned rotation

Use independent, generated values, never defaults, shared strings, sample
data or one key encoded in two ways. Keep a recoverable, access-controlled
copy of each generation separate from the host. Inventory versions by purpose:

| Purpose | Variable | Acceptance after change |
| --- | --- | --- |
| Access and refresh | `JWT_SECRET` | Previous until UTC deadline, at most seven days; sessions without a usable verifier must sign in again |
| Pairing and QR | `TERMINAL_QR_SECRET` | Existing short validity and key deadline both apply; active device hash is separate |
| ERP exports | `ERP_API_KEY` | `X-Api-Key`, bounded overlap |
| Scheduler | `CRON_API_KEY` | `X-Cron-Key`, independent bounded overlap |
| PIN | `TERMINAL_PIN_PEPPER` | Keep required versions until HR reissues outstanding PINs; no offline conversion |
| Audit | `TERMINAL_AUDIT_KEY` | Preserve all historical verifiers and independent anchors off the API |
| File wrapping | `ATTACHMENT_KEK` | Keep required KEKs for all current and historical generations |

Generate at least 32 random bytes for every new application purpose (for
example 64 hex digits), **exactly** 32 bytes as unpadded base64url for a
file KEK. Never pass secrets as command arguments. Old literal strings are
not automatically hex-decoded. Preserve original bytes; remove unintended
newlines **when creating** a raw file. For a variable `NAME` pick one:

- `NAME` or `NAME_FILE` for one literal; existing PIN and audit versions use
  their matching `_VERSION`. Keep the old `TERMINAL_PIN_PREVIOUS_PEPPERS`
  map only in the single-value mode.
- `NAME_RING` or `NAME_RING_FILE` for a JSON array, not alongside the raw
  source/version/map. Use `OCW_HARDEN_KEYS=true` and explicitly activate.
  For files add `-f docker-compose.security-files.yml`, point
  `OCW_API_KEYS_DIR` at a dedicated, protected directory and set the variables
  to absolute paths under `/run/ocw-keys`. Use regular single-link files
  readable by the image user, mode 0400/0600, no symlinks, no group or
  world access. Do not mount an escrow directory. Test actual container
  ownership. Values load once; update mounts and recreate processes.

The following is a **shape**, not valid material. Replace placeholders in
the secret manager, not in this guide:

```json
[
  {"id":"1","state":"previous","value":"<old>","until":"<UTC date-time ending in Z>"},
  {"id":"2","state":"active","value":"<new>"},
  {"id":"3","state":"next","value":"<distributed, not issued>"}
]
```

Exactly one issuer per purpose. IDs are non-secret, unique and stable;
never assign different bytes to an ID, reactivate a retired ID or extend
an existing deadline. Initial legacy ID is `1` (including no-kid JWTs)
unless the old PIN/audit configuration already specifies another. Use
`until` only for previous JWT, QR, ERP and cron entries. At the exact
deadline the old value is **already refused**. Synchronize clocks. Retain
older PIN, KEK and audit materials according to their live and archived
dependencies, not a calendar deadline. Supply `OCW_ARCHIVED_AUDIT_IDS`
as comma-separated historical IDs only after actually verifying their
off-host copies with [the independent anchor](TERMINAL_AUTH_OPERATIONS.de.md).
A declaration does not prove custody.

### Coordinated rehearsal

- Establish the hardened initial policy with the actual old bytes. Resolve
  warnings before approval. If an old key cannot qualify, arrange an explicit
  outage, unknown-key rejection, re-login or integration cutover; do not
  pretend the old bytes are new. Do not remove required historical keys.
- Stage the new ID as `next` on **all** replicas, keeping the previous issuer
  active. Assign a unique `OCW_REPLICA_ID` and the same comma-separated
  `OCW_REPLICA_IDS` (for example `a,b,c`) everywhere. Run preflight per
  instance, collect only each `.report` in a JSON array on a protected
  read-only mount, set `OCW_REPLICA_REPORTS` to its absolute path for the
  operator and rerun. Reports must be from this same installation, application
  version and current policy revision, less than 15 minutes old; keep clocks
  synchronized. Renew after each activation. Missing, stale or inconsistent
  reports block approval. Store the installation identifier internally only.
  Validate identical secret distribution and custody independently: reports
  intentionally contain no raw values or verifiers. Do not accept reports
  from an untrusted source. Activate once, start and check each instance.
- In a second window promote the distributed ID to `active`, demote the
  issuer to `previous` with the applicable deadline, rebuild reports and
  activate again. Probe each instance using old and new clients. Test new
  issuance, old JWT refresh and logout, socket cutoff, outstanding QR and
  pairing codes, existing device, old PIN, HR reissue, new HMAC events,
  historical anchor and restored document bytes. Remove a previous entry
  only after all references, overlap and recovery obligations are resolved.
  [Rewrap vs. re-encrypt](SECURITY_OPERATIONS.md#attachments-new-writes-old-files-and-key-replacement).
- Scheduler example: distribute cron ID 2, approve ID 2 with a short overlap
  for ID 1. Switch the scheduler's private header source (not its URL or log)
  to ID 2. Run one authorized `POST /api/cron/expire-carryovers` on a test
  copy. Confirm the result and rejection of ID 1 at expiry. Keep ERP unchanged;
  then rotate ERP separately, comparing identical exports with `X-Api-Key`.
  Never send a cron credential to ERP.

### Incident

Isolate affected components and stop every writer. Record evidence without
secrets, preserve trusted history separately and control the compromised
copies. Supply fresh unrelated active material and tombstone compromised
IDs as `{"id":"1","state":"revoked"}` (no value). Add `--incident` to
**both** preflight and activation. This is not a routine shortcut: it
invalidates all session families including refreshed descendants, factor
transactions, pending pairing/QR/booking grants and pending device transfers.
For affected PIN versions it revokes outstanding credentials; HR must
reissue them. Revoke a compromised bound device explicitly. Inspect all
replicas, existing sockets, backups, logs, remote clients and independent
checkpoints before restoring access. Replace exposed data keys by controlled
re-encryption, not just wrapping them again. Do not throw away the only key
for still-encrypted data. Previous releases cannot undo key exposure.
