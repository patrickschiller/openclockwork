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
git tag -a v2.9.0 -m "OpenClockwork v2.9.0"
git push origin v2.9.0
```

The release workflow verifies the tag and notes, runs Nx and API end-to-end
tests, publishes the API and web images to GHCR, and finally creates a GitHub
Release. Only the current section of `RELEASE_NOTES.md` is published; historical
release notes remain in the repository. GitHub appends a generated changelog
using the categories in `.github/release.yml`.

For the first publication of each GHCR package, verify its visibility is
**Public** in the GitHub package settings. Public container images can then be
pulled anonymously by self-hosted installations.

## Verify the published release

```bash
docker pull ghcr.io/patrickschiller/openclockwork-api:2.9.0
docker pull ghcr.io/patrickschiller/openclockwork-web:2.9.0
```

Confirm that the GitHub Release is marked latest, contains the curated upgrade
notes, links to the tag, and lists both image tags. Then perform the documented
upgrade smoke test against a backed-up non-production installation.

Release tags and published images are immutable. Correct a faulty release with
a new patch version instead of moving or overwriting its tag.
