# Install OpenClockwork 2.10.2 on a new host

**Empty volumes only.** If the installation already has data, use the
[upgrade and recovery procedure](../UPGRADING.md#required-for-2100) instead.
For a local development instance use [Development](DEVELOPMENT.md).

Before exposing the service, prepare the [HTTPS endpoint](CONTAINER_DEPLOYMENT.md#https-and-network-access),
choose a stable public origin, and keep ingress closed during setup. Read
[how to verify the two images](VERIFY_IMAGES.md) on a trusted machine.
Run all shell examples from the root of the versioned checkout.

## Production installation (step by step)

Run the production stack on any host that supports Docker Engine and the
Docker Compose plugin. Compose runs PostgreSQL, the API and the web app on a
private network. The web container serves the PWA and proxies the API and
WebSockets from one origin. PostgreSQL data and request attachments persist in
separate named volumes.

Use matching release images from the default registry or your own mirror, or
build both images from source. For network setup, volumes, monitoring and
regular maintenance, see the [container operations guide](CONTAINER_DEPLOYMENT.md).
For an existing database, keep the existing volumes and follow [UPGRADING.md](../UPGRADING.md).

### 1. Prepare the host and configuration

Install Docker Engine with the Docker Compose plugin, then obtain this
repository and enter its directory. Run this setup for a fresh installation:

```bash
git clone --branch v2.10.2 https://github.com/patrickschiller/openclockwork.git
cd openclockwork
umask 077
cp .env.prod.example .env.prod
```

Keep `.env.prod` private. It contains production credentials and is ignored by
Git. Do not commit it or copy it into an issue, log, or support request.

### 2. Generate independent secrets

Generate every secret separately. Run each of the following commands exactly
once and copy its output only to the variable named in the comment:

```bash
# POSTGRES_PASSWORD (repeat in MIGRATION_DATABASE_URL)
openssl rand -hex 24

# TERMINAL_RUNTIME_DB_PASSWORD (repeat in DATABASE_URL)
openssl rand -hex 24

# JWT_SECRET
openssl rand -hex 32

# TERMINAL_QR_SECRET (must be independent from JWT_SECRET)
openssl rand -hex 32

# ERP_API_KEY
openssl rand -hex 32

# CRON_API_KEY
openssl rand -hex 32
```

Open `.env.prod` in an editor and replace every `change-me` value:

- Set `OPENCLOCKWORK_VERSION=2.10.2` for this release. Use the same explicit
  version for the API and web images; never deploy `latest`.
- Use the first password for the database owner in `POSTGRES_PASSWORD` and
  `MIGRATION_DATABASE_URL`. Use the second, different password for
  `TERMINAL_RUNTIME_DB_PASSWORD` and the restricted user in `DATABASE_URL`.
  Never put the owner password in the API URL.
- Put the output of each subsequent command into its matching variable:
  `JWT_SECRET`, `TERMINAL_QR_SECRET`, `ERP_API_KEY`, or `CRON_API_KEY`. These
  four values must all be different from each other and from the database
  password. `TERMINAL_QR_SECRET` derives the rotating QR signatures and must
  never silently reuse the interactive session secret.
- Set both `API_CORS_ORIGINS` and `OCW_BROWSER_ORIGIN` to **one** identical
  HTTPS origin, for example `https://time.example.com` (include a non-default
  port, no path or trailing slash). Configure TLS before inviting users;
  preserve the external Host including port at the trusted proxy. Use
  [development setup](DEVELOPMENT.md#getting-started) for local HTTP instead.
- Keep the volume names stable across future upgrades. Set `TZ` to the working
  timezone and `WEB_PORT` to an available host port. For a host-based HTTPS
  reverse proxy, set `WEB_BIND_ADDRESS=127.0.0.1` in the current Compose setup.

If a PostgreSQL password contains URL-special characters, percent-encode it in
`DATABASE_URL`. The hexadecimal command above avoids that ambiguity.

### 3. Pull and start the services

Use the **same function** throughout this procedure, including step 5. This
example is for new Solo or Team/QR installations. For PIN, use
`docker-compose.terminal-pin.yml` **instead of** the runtime-role file, and
complete the [PIN prerequisites](TERMINAL_AUTH_OPERATIONS.de.md).

#### Variant A: install a published release

Use only a published pair. [Verify its signatures, identity, provenance
and SBOM](VERIFY_IMAGES.md) and set both digest-pinned image overrides
in the protected environment file first.

```bash
oc() {
  docker compose --env-file .env.prod -f docker-compose.prod.yml \
    -f docker-compose.runtime-role.yml "$@"
}
oc config --quiet
oc config --images
oc pull
```

#### Variant B: test the current local source tree

For unpublished local changes, set
`OPENCLOCKWORK_API_IMAGE=openclockwork-api:local` and
`OPENCLOCKWORK_WEB_IMAGE=openclockwork-web:local` in a **test** environment.
Do not pull the application images or present this as a verified release.

```bash
oc() {
  docker compose --env-file .env.prod -f docker-compose.prod.yml \
    -f docker-compose.prod.build.yml -f docker-compose.runtime-role.yml "$@"
}
oc config --quiet
oc build api web
```

#### Both variants: initialise the empty database

**Portainer / declarative Compose:** do **not** deploy the whole production
stack first. Use the [two-phase Standalone procedure](CONTAINER_DEPLOYMENT.md#portainer-fresh-install)
with the additional fresh-install file. It keeps the application stopped
while you check the new volumes, migrate and explicitly activate security.

First confirm both named volumes belong to this **new** installation.
Run one command at a time; stop on any error or unexpected state. The first
report must show `source: empty`, the intended volume names and the correct
target; activation is blocked before migration. The second must show no
pending migrations and `checks.protectedRole: ready`. No seed is run.

```bash
oc up -d --wait db
oc run --rm --no-deps security preflight
oc run --rm --no-deps migrate
oc run --rm --no-deps security preflight
oc run --rm --no-deps security activate --empty-installation --writers-stopped
oc up -d --wait
```

This explicitly activates the fresh template's cookie sessions, stronger
password policy, key checks and restricted role. Passkey enforcement and
file encryption still require separate preparation. The owner runs the
one-off migration, not the application. Do not start a second installation
with these volume names.

### 4. Verify the empty installation

Keep the same `oc` function and inspect the migration ledger as owner:

```bash
oc ps
oc run --rm --no-deps migrate ./node_modules/.bin/prisma migrate status
curl --fail http://127.0.0.1:8080/api/health
```

All services should be healthy, the migrations should be current, and the
health endpoint should return HTTP 200. Replace `8080` if `WEB_PORT` has been
changed. The login form is intentionally empty in production at this point.

### 5. Choose Solo or Team and create the first account

Run the interactive bootstrap command from the production host. Do not add
`-T`: the command requires a terminal for its prompts.

```bash
oc exec api node --import tsx prisma/create-admin.ts
```

The first prompt asks for `Solo` or `Team` (interactive default: `Solo`).

- **Solo:** enter your first name, last name, and email. The command creates the
  single owner; no personnel number, contract hours, leave entitlement, manager,
  or work schedule is required. Personal targets, leave, hints, daily blocks,
  GPS, and automatic break deductions start disabled.
- **Team:** enter the first administrator's personnel number, name, email, time
  model, weekly hours, leave allowance, start date, and optional holiday preset.
  Enter the organisation's actual values; the displayed defaults are not legal
  or contractual recommendations.

Both choices create exactly one active `HRAdmin` identity internally and print a
strong random initial password once. In Solo, the application presents that
identity as the **owner**, not as a separate HR department. Store the password
privately. Bootstrap refuses to run if any employee already exists and never
imports the demo seed.

Unattended setup accepts explicit non-secret fields; use `--help` for the
options. For compatibility, an invocation with options but without `--mode`
defaults to **Team**. Merely appending `--mode Solo` or `--mode Team` does not
start interactive prompts: supply the required identity fields as well.

### 6. Sign in and replace the initial password

1. Open the configured public HTTPS URL (not the loopback health endpoint).
2. Sign in with the email address and generated initial password from step 5.
3. In **Settings → Password**, enter the current password and a new unique
   password of 15 to 128 characters with the new profile. The signed-in owner/administrator can
   also review their name and email in Settings.
4. Password changes invalidate existing access and refresh sessions. Sign in
   again with the new password before discarding the initial password.

### 7. Finish setup for your mode

- **Solo:** the first login opens personal setup. Confirm the displayed working
  timezone and either leave the optional policies off or configure the ones you
  need. Complete setup, then create a customer/project or start tracking internal
  work. Follow [the Solo walkthrough](SOLO_MODE.md).
- **Team:** review the administrator's employee data, then create schedules,
  employees, reporting relationships, projects, and assignments. Configure
  terminal kiosks only if wanted. PIN requires the additional secrets and
  database-role setup in [PIN operations](TERMINAL_AUTH_OPERATIONS.de.md);
  QR remains available without enabling PIN. Follow [the Team walkthrough](TEAM_MODE.md).

Nothing from `prisma/seed.ts` belongs in a production database. Switching mode
later is explicit and guarded; it is not a substitute for completing setup.

### 8. Protect the installation

Before recording real data, configure HTTPS with your existing reverse proxy
or follow the [Caddy example](CONTAINER_DEPLOYMENT.md#caddy-example).
Schedule backups of the database, attachment volume and deployment
configuration. Test a restore on a separate stack. Use `docker compose stop`
for maintenance and preserve both named volumes when replacing containers.
`docker compose down -v` deletes the Compose-managed volumes. See the
[container operations guide](CONTAINER_DEPLOYMENT.md) and [UPGRADING.md](../UPGRADING.md).

If the bootstrap command reports that an employee already exists, do not reset
or seed the database to work around it. Preserve a backup and investigate the
existing data; the bootstrap command is intentionally not an administrator
recovery or privilege-escalation tool.
