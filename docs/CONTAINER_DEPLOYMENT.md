# Container deployment and operations

OpenClockwork runs on a single host with Docker Engine, the Docker Compose
plugin and persistent storage. A server, VM or local machine can run the same
stack. Start with the [production installation steps](INSTALLATION.md#production-installation-step-by-step)
to configure secrets and create the first account.

**Before any start** read [upgrade and stop conditions](../UPGRADING.md#required-for-2100)
or, for empty volumes, use the [two-profile bootstrap](INSTALLATION.md#production-installation-step-by-step).
Use [activation and rotation](ACCESS_OPERATIONS.md), [files and recovery](SECURITY_OPERATIONS.md)
and [transport checks](HYBRID_TLS.md) for separate changes. Do not use
`up` as a read-only test or print the resolved environment.

## Services and persistent data

| Service | Internal endpoint | Role |
| --- | --- | --- |
| `web` | `web:8080` | Serves the PWA and proxies `/api/` and `/socket.io/` to the API on the same origin |
| `api` | `api:3000` | Runs OpenClockwork and stores attachment files in a mounted volume |
| `db` | `db:5432` | Runs PostgreSQL 16 and stores its data in a mounted volume |
| `security` | maintenance only | Target image for read-only inspection or explicitly confirmed activation |
| `migrate` | one-off | Checks ownership. With either role overlay it also deploys migrations and refreshes grants. |

The base file publishes only `web`. On legacy startup the API waits for PostgreSQL and applies
pending Prisma migrations. The web container waits for the matching API version.
With the new-installation runtime-role overlay or the PIN overlay, a separate `migrate` job applies migrations and
sets permissions before the API starts with its restricted database role.
For a new Portainer stack, follow [the staged procedure](#portainer-fresh-install)
**before deploying**. For updates keep the same project, volumes and ordered Compose files.
The owner URL alone does not enable an overlay. Match the files to the image
release. See [migration ownership and recovery](MIGRATION_OWNERSHIP.md)
before upgrading, especially after a role change or restore.

| Volume name setting | Default name | Mount |
| --- | --- | --- |
| `OPENCLOCKWORK_DB_VOLUME` | `openclockwork-db-data-prod` | `db:/var/lib/postgresql/data` |
| `OPENCLOCKWORK_ATTACHMENTS_VOLUME` | `openclockwork-attachments-prod` | `api:/app/data/attachments` |

Use stable volume names for upgrades. When running multiple installations on
one host, give each a distinct Compose project name (`-p`), host port, database
and attachment volume name, and its own `.env.prod` with distinct secrets.
Compose uses the explicit volume names even when the project name changes.
If you supply your own attachment mount, make it writable by the API image's
`app` user and keep `ATTACHMENTS_DIR` on that mount.

## Shared demos

Keep demo mode off on production installations. A demonstration with shared
administrator credentials must use synthetic data and separate storage.
With `DEMO_MODE=true`, the web container shows the demo login and limits
installation branding to a browser preview. Its reverse proxy replaces the
`X-OpenClockwork-Demo` header; the API refuses branding writes in this mode.
Publish only the web service. If running a separate proxy for a shared demo,
also set `DEMO_MODE=true` on the API container to enforce this independently.
Always set `OCW_SHARED_DEMO=true` for the API and maintenance services to
deny passkey enrollment, enforced MFA and local factor recovery.
Other demo changes may be visible to everyone until the next reset.

## Images and registries

From 2.10.0, [verify both signed images](VERIFY_IMAGES.md) and configure the
two approved index digests **before** starting any migration. A source build
or merely matching version labels are not a signed release.

The default Compose file pulls matching versioned API and web images. Set
`OPENCLOCKWORK_VERSION` to a published release. To use a mirror or private
registry, set `OPENCLOCKWORK_API_IMAGE` and `OPENCLOCKWORK_WEB_IMAGE` to the
complete image references, with tags or digests for the same release. Sign in
to a private registry with `docker login <registry>` before pulling. The PIN
migration job uses the same API image setting.

If release images are unavailable for the host architecture, or if you need to
deploy a specific source revision, use the [source-build override](INSTALLATION.md#variant-b-test-the-current-local-source-tree).
The Dockerfiles build the images with the repository's pinned pnpm version.
For a source build with PIN enabled, set `OPENCLOCKWORK_API_IMAGE=openclockwork-api:local`
in that installation's environment file so the migration job uses the built
image. Include the production file, the source-build override, and the PIN
overlay in that order. Build `api` and `web` before starting the stack.

```bash
oc() {
  docker compose --env-file .env.prod \
    -f docker-compose.prod.yml \
    -f docker-compose.prod.build.yml \
    -f docker-compose.terminal-pin.yml "$@"
}

oc build api web
oc config --images
# Continue with the empty-installation procedure, not an unconditional up.
```

See the [PIN and audit operations guide (German)](TERMINAL_AUTH_OPERATIONS.de.md)
for the separate migration credentials, API role, secrets and archive requirements.

## HTTPS and network access

See [hybrid TLS and per-hop acceptance](HYBRID_TLS.md) for a pinned, optional
edge, strict admission, rollback and verified upstream certificates. An
unchanged host remains **unverified** for hybrid key exchange until measured.
The TLS certificate is not the selected key agreement group or the record
cipher. The internal single-host HTTP segment is not end-to-end encryption.

For production, use a reverse proxy that serves HTTPS with a certificate
trusted by client devices and redirects HTTP to HTTPS. Caddy is a practical
choice for a new single-host installation. If you already run a reverse proxy,
use it with the settings below.

For a reverse proxy running on the host, use `WEB_BIND_ADDRESS=127.0.0.1` and
an available `WEB_PORT` (default `8080`). Point the proxy at
`http://127.0.0.1:8080` or the selected port. A containerised reverse proxy on
the same Docker network can forward to `http://web:8080`. Bind any published
web port to loopback so users connect through the HTTPS proxy.

The example environment file selects loopback. An existing deployment with
`WEB_BIND_ADDRESS` unset continues to publish the web port on all host interfaces.

- Use a dedicated hostname and forward all paths, including `/api/`, `/kiosk`
  and `/socket.io/`, to `web`. Forward WebSocket upgrades for `/socket.io/`.
- Set `API_CORS_ORIGINS` to the exact browser origin, for example
  `https://time.example.com`. Include non-default ports and omit URL paths.
- Keep PostgreSQL and the API on the private container network. Route users to
  the HTTPS proxy. Camera access, geolocation and the installed PWA require a
  trusted secure origin on client devices.
- Verify that the public URL loads, `GET /api/health` reports the expected
  version, and an authenticated browser can open a WebSocket connection.

### Caddy example

For a public installation, point your hostname's DNS records at the host and
make TCP ports `80` and `443` reachable on Caddy. Caddy obtains and renews the
TLS certificate and redirects HTTP to HTTPS. [Automatic HTTPS](https://caddyserver.com/docs/automatic-https)

Add the Caddy container to the same Docker network as `web`, for example by
adding it as a service in your Compose project. Use this `Caddyfile` with your
hostname. `reverse_proxy` handles WebSocket upgrades.
[Caddy reverse proxy](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy#streaming)

```caddyfile
time.example.com {
	reverse_proxy web:8080
}
```

With the official Caddy image, mount the directory containing the `Caddyfile`
at `/etc/caddy` and give `/data` a persistent volume for certificates and keys.
If Caddy runs directly on the host, use `reverse_proxy 127.0.0.1:8080` with the
loopback binding and port described above. [Caddy container setup](https://hub.docker.com/_/caddy)

Set `API_CORS_ORIGINS` to the HTTPS origin for your hostname. After starting
the proxy, verify the health endpoint using that same origin.

```bash
curl --fail https://time.example.com/api/health
```

## Daily operations

Run the following commands with the same Compose project, environment file and
ordered file list used for the installation. The function shown here targets
the base release stack. Include any overrides you use, including the PIN
overlay, in each command.

```bash
oc() {
  docker compose --env-file .env.prod -f docker-compose.prod.yml "$@"
}

oc ps
oc logs --tail 100 api web db
curl --fail http://127.0.0.1:8080/api/health
```

Adjust the health URL for your bind address and port. Use `oc stop web api`
to pause application traffic for maintenance and `oc up -d` to resume. Keep
the named volumes when removing or replacing containers. If startup fails,
check `db` and `api` logs for invalid credentials or migration errors, and
check `web` logs for mismatched image versions or a port conflict on the host.

If you use Team leave carry-over expiry, set up a daily job in your host's
scheduler or a scheduler container. Send `POST /api/cron/expire-carryovers`
with `X-Cron-Key` set to the installation's `CRON_API_KEY`. Use the local web
endpoint or a private container network, keep the key in the scheduler's secret
configuration, and monitor failed requests. HR can also trigger expiry from
the application. [API contract](../apps/api/openapi.json)

## Backups, upgrades and moving hosts

Stop all writers. Follow [encrypted generations and isolated recovery](SECURITY_OPERATIONS.md#encrypted-generations-and-isolated-recovery).
Keep PostgreSQL, roles, attachments, configuration escrow references, exact
image digests, archive anchors and all active/historical keys recoverable
together. Keep the repository password independent. Do not produce plaintext
dump or tar files. Protect disks including WAL, volumes, swap, temporary
spaces, export destinations and off-host copies. Inventory, encrypt or
expire existing plaintext backups separately. A lost key can make entire
generations unreadable. Rehearse with the original versions on isolated
storage first; reconcile later changes, revocations and retention decisions
before returning a recovered system to service.

For an upgrade, keep the existing Compose project and volume names, deploy
matching API and web versions, and let the documented migration step complete
before serving traffic. For a host move, restore both the database and the
attachment files, preserve the working timezone and secrets, and verify login,
bookings and representative attachment downloads before switching traffic.
See [UPGRADING.md](../UPGRADING.md) for backup, restore and rollback steps.

## Portainer fresh install

For a **new Docker Standalone installation only**. This stages ordinary
Compose services, not an automatic activator. Portainer versions and
endpoints differ: the native UI, Swarm and Synology have not been qualified.
Use this path only if you can supply ordered files, honour profiles and run
explicit one-off jobs with the stack's exact environment, network and
mounts. Otherwise use a trusted operator with Compose access to that same
engine for those steps (including the same project name with `-p`), or
follow [the CLI installation](INSTALLATION.md) throughout. A console inside
the database is **not** a substitute. There is no UI-only support claim.

### 1. Stage and inspect

1. Follow [installation](INSTALLATION.md) through image verification and
   secret setup. Use a single release tag, dedicated project, distinct new
   DB and attachments volumes and a private environment. Disable automatic
   updates. For a Git stack set the Compose path to `docker-compose.prod.yml`,
   add **one** role file (`docker-compose.terminal-pin.yml` for Team with
   [PIN prerequisites](TERMINAL_AUTH_OPERATIONS.de.md), or
   `docker-compose.runtime-role.yml` for Solo/Team QR), then add
   `docker-compose.fresh-install.yml` **last**. Leave all profiles off,
   including COMPOSE_PROFILES and wildcards. Do not mix owner and runtime
   logins. Do not commit any environment file.
2. Check the effective service list **before** the first deploy: exactly
   `db`. Deploy, wait for a healthy database and confirm no other services
   started. Check that neither volume nor database is shared, no external
   client is writing and no old application can restart. A profile hides a
   service from default startup; it does not stop existing containers.
3. Run the jobs below individually, no dependencies, no restart. Keep the
   image entrypoints; the security arguments follow its existing entrypoint,
   migrate uses its overlay command unchanged. Read each exit code and
   report before continuing. These are the exact Compose equivalents for
   Team/PIN (replace the second file for QR/Solo and the project name with
   your stack name; use the protected environment from step 1).

```bash
stack() {
  docker compose -p my-new-stack --env-file .env.prod \
    -f docker-compose.prod.yml -f docker-compose.terminal-pin.yml "$@"
}
stage() { stack -f docker-compose.fresh-install.yml "$@"; }
stage config --services                  # before deploy: db only
# After deploying the staged stack:
stage run --rm --no-deps security preflight
# Require source: empty, correct volumes and target. Activation blocked.
stage run --rm --no-deps migrate         # owner, grants, no seed
stage run --rm --no-deps security preflight
# Require pending: [], currentRevision: 0 and checks.protectedRole: ready.
```

A fresh migrated schema is no longer blank. Check keys, PIN and the
declared image pair; the read-only report alone is not writer or restore
confirmation. Stop for unexpected tables, data, files or an active policy.

### 2. Explicitly activate, then serve

Recheck all writers are stopped, including other stacks, jobs and replicas.
Only then run the following one-off job. The flag is your attestation,
not a shutdown mechanism.

```bash
stage run --rm --no-deps security activate --empty-installation --writers-stopped
```

Require exit 0 and revision 1. Only then **remove just the fresh-install
file** from the stack definition and redeploy in place. Keep the same two
other files, project, secrets, volumes and verified image pair. Wait for
migration success, healthy API and healthy web, verify `/api/health` through
web and resume [installation step 4](INSTALLATION.md). Normal restarts and
redeploys use these two files and **never** repeat fresh activation.

**Failure or interruption:** leave the staged definition in place. On restart
check isolation and preflight again. If migration already succeeded on this
verified unused installation, resume at the second preflight. If activation
may have succeeded, check the revision and profile before doing anything
else. For an unhealthy API, stop all writers first; never assume a failed
deployment was empty. Existing data, changed keys, a nonzero revision,
unclear ownership or mismatched profiles require [security operations](SECURITY_OPERATIONS.md)
or [migration recovery](MIGRATION_OWNERSHIP.md), not a fresh activation.
Do not reset volumes, bypass guards, seed, or weaken security settings.
