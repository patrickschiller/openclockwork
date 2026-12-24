# Releasing OpenClockwork

Only publish a release from a green `main` commit. Version 2.0.0 is an explicitly
chosen product-generation milestone introducing distinct Solo and Team modes;
it does not imply that every 1.4 integration or installation is incompatible.
Subsequent releases follow semantic versioning according to their documented
public-contract impact. Use matching metadata in five places:

- `package.json`: `MAJOR.MINOR.PATCH`
- `apps/api/src/main.ts`, `apps/api/src/generate-openapi.ts`, and the health DTO
  example: `MAJOR.MINOR.PATCH`
- `RELEASE_NOTES.md`: `# OpenClockwork vMAJOR.MINOR.PATCH`
- `.env.prod.example`: `OPENCLOCKWORK_VERSION=MAJOR.MINOR.PATCH`
- Git tag: `vMAJOR.MINOR.PATCH`

## Prepare the release pull request

1. Choose the next semantic version according to the compatibility impact.
2. Update `package.json`, `RELEASE_NOTES.md`, `.env.prod.example`, and any
   additional version examples.
3. Curate highlights, upgrade notes, database migrations, breaking changes,
   Docker image names, and known issues.
4. Ensure every included pull request has a release-note entry or is explicitly
   marked `None`.
5. Run `RELEASE_TAG=vMAJOR.MINOR.PATCH pnpm release:verify-tag` and the full CI
   suite.

For 2.10.0, complete the [operator rehearsal](UPGRADING.md#required-for-2100)
using frozen 2.9.0 images as well as fresh Solo, Team/QR and PIN stacks.
For local candidates, use three **local** tags with no registry prefix in
`OCW_TEST_API_IMAGE`, `OCW_TEST_WEB_IMAGE` and `OCW_TEST_BACKUP_IMAGE`.
Build API and web with their respective Dockerfiles, and the [backup
helper](docs/SECURITY_OPERATIONS.md) against that exact API. Pre-pull the
explicit baseline and test-only database and proxy digests in the smoke
scripts on a dedicated local engine. The upgrade test needs amd64 support.
Use a guarded localhost PostgreSQL 16 test cluster with privileges to create
temporary databases, a 16.x client, restic 0.20.0, OpenSSL supporting both
X25519MLKEM768 and ML-DSA-65, and local Playwright Chromium, Firefox and
WebKit. Use only a dedicated test database, never a deployment. Follow the
existing API-E2E environment setup first. Build the production bundles.

```sh
pnpm nx run api-e2e:test-security-activation
pnpm nx run api-e2e:test-security-storage
pnpm nx run api-e2e:test-security-backup
OCW_TEST_PWA_UPGRADE=true pnpm nx run api-e2e:test-security-browser
pnpm nx run api-e2e:test-security-compose
pnpm nx run api-e2e:test-security-upgrade
pnpm nx run api-e2e:test-security-tls
OCW_TEST_ARCHIVE_PROVIDER=true pnpm nx run api-e2e:test-ops
```

The worker transition uses the pinned 2.9.0 web image already on the local
engine and fresh test accounts. It cannot replace a physical device test.
Set `OCW_OPENSSL` and `OCW_TEST_OPENSSL` to the required executable if needed.
Record the
source tree, local build fingerprints, actual tools, timing and refusal
cases. Check each locale, enrolled and unprepared accounts, distribution
and revocation, alternate domain, legacy documents, interrupted transitions,
two generations of encrypted backups, key loss and return to 2.9.0. Recheck
real devices (including installed iPad kiosk and sleep/wake), client versions
and actual proxy paths. A simulated authenticator, WebKit engine or successful
TLS connection alone is not device or deployment evidence. Retain the
existing CI, database upgrade and multi-process PIN checks.

For 2.9.0, test an isolated 2.8.0 upgrade, a new installation and a
production-shaped PIN stack with a non-owner runtime. Confirm account
revocation, week boundaries, invalid CSV atomicity, branding reset and
quantity privacy in the UI and export. Exercise German, English and
Swedish. Keep existing regression checks below.

For 2.8.0, upgrade a 2.7.2 test installation and verify existing requests
and booking history. Request a correction as a manager and edit the suggested
times as the employee. Check that the booking changes only after the required
approval(s), and that a stale booking cannot be overwritten. Switch to Swedish,
reload the PWA and check a Swedish HR working-time PDF.

Retain the 2.7.2 regression checks: verify both terminal-break configuration
states in the Team employee profile, including the default schedule when no
plan is assigned. Verify Node.js 24.24.0 and nginx 1.30.9 in the built images.
Retain the 2.7.0 regression checks: check a running project switch in Team mode, including on mobile.
Check that the Team Cockpit filters by employee, that an assigned HR admin can
make both approval decisions in separate steps, and that covered absence days
show the expected reduction in contractual target time.

## Publish

After the release pull request is merged and `main` is green, create an
annotated tag on the exact merge commit and push it:

```bash
git switch main
git pull --ff-only
git tag -a v2.10.0 -m "OpenClockwork v2.10.0"
git push origin v2.10.0
```

Protect stable tags, release approvals and package write access. Authorize
only one publisher. The release workflow checks tag and notes, Nx and API
tests, then builds API and web by digest for linux/amd64. Only the signing
job receives OIDC. It signs index and platform subjects and produces signed
provenance and component inventories. A separate job verifies both before
adding version tags and reads back both. The release job re-checks them
before creating a GitHub Release. Never promote an incomplete pair or rely
on a mutable latest tag; no transaction spans two registry packages. If a
step fails, stop clients and automated release consumers from promoting,
preserve the last approved digests, record partial writes and investigate.
Never move an existing stable tag. Have a separate decision for public
release, registry verification and any automatic downstream rollouts.
A local fixture cannot validate public issuer, transparency log, GHCR
referrers, permissions or tag immutability. Only the current section of `RELEASE_NOTES.md` is published; historical
release notes remain in the repository. GitHub appends a generated changelog
using the categories in `.github/release.yml`.

For the first publication of each GHCR package, verify its visibility is
**Public** in the GitHub package settings. Public container images can then be
pulled anonymously by self-hosted installations.

## Verify the published release

```bash
version=2.10.0
revision=$(git rev-parse "v$version^{commit}")
node ops/verify-release-images.mjs "$version" "$revision" > pair.json &&
  jq -r '.images[] | .image + "@" + .index' pair.json
```

[Independently verify and pull by digest](docs/VERIFY_IMAGES.md), including
the expected platform descriptor for **each** image (linux/amd64).
Record the complete pair, workflow run, SBOM, identities and approved revision.
Confirm that the GitHub Release is marked latest, contains the curated upgrade
notes, links to the tag, and lists both image tags. Then perform the documented
upgrade smoke test against a backed-up non-production installation.

Release tags and published images are immutable. Correct a faulty release with
a new patch version instead of moving or overwriting its tag.
