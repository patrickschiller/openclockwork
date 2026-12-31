# [OpenClockwork](https://openclockwork.com/)

[Website and demo guide](https://openclockwork.com/#demo) · [Install](docs/INSTALLATION.md) · [Upgrade](UPGRADING.md#upgrading-to-2111) · [Releases](https://github.com/patrickschiller/openclockwork/releases)

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="apps/web/public/icon.svg">
    <img src="assets/brand/openclockwork-mark.svg" alt="OpenClockwork clock with a W-shaped hand" width="112">
  </picture>
</p>

OpenClockwork is a self-hosted time tracker for individuals and teams.
This repository contains the application, deployment tools and tests.
See the [website](https://openclockwork.com/) for the product tour,
[FEATURES.md](FEATURES.md) for the feature inventory and
[ROADMAP.md](ROADMAP.md) for planned work.

## Upgrading to 2.11.1

The [Team start date](docs/TEAM_MODE.md#team-settings) now also applies to
overtime accounts. Follow the [upgrade steps](UPGRADING.md#upgrading-to-2111);
there is no new database migration from 2.11.0. For **new** Standalone stacks, see the
[database-only first deploy](docs/CONTAINER_DEPLOYMENT.md#portainer-fresh-install).

### If upgrading from before 2.10.2

Check [database ownership](docs/MIGRATION_OWNERSHIP.md) before deployment.
Update both images and the matching Compose files together. See the
[2.10.2 upgrade steps](UPGRADING.md#upgrading-to-2102) for cached web apps.

### If upgrading from before 2.10.1

Team HR can [void an incorrect approval](docs/TEAM_MODE.md#void-an-approved-booking).
Review retroactive account changes and reconcile previous exports. Approvals
over 24 hours need an individual check at each stage. Follow the
[2.10.1 upgrade steps](UPGRADING.md#upgrading-to-2101).

### If upgrading from before 2.10.0

**Before starting the new containers**, verify the [API and web image pair](docs/VERIFY_IMAGES.md),
rehearse a complete encrypted restore and run the [read-only preflight](UPGRADING.md#required-for-2100).
A successful sign-in can change a password hash. Reverting only the images
is not a rollback. Do not clear the storage of a paired kiosk.

[Release notes](RELEASE_NOTES.md#openclockwork-v2102) · [Security controls and recovery](docs/ACCESS_OPERATIONS.md) · [Encrypted files and backups](docs/SECURITY_OPERATIONS.md)

## Production installation (step by step)

For a **new** installation, use the [Docker Compose guide](docs/INSTALLATION.md).
It covers verified images, separate database roles, HTTPS and the first
Solo owner or Team administrator. Keep the two modes in separate deployments
if both are needed. See [container operations](docs/CONTAINER_DEPLOYMENT.md)
and [switching modes](docs/OPERATING_MODES.md).

### Variant B: test the current local source tree

[Build the matching API and web images locally](docs/INSTALLATION.md#variant-b-test-the-current-local-source-tree)
or [run the development stack](docs/DEVELOPMENT.md#getting-started).
Use a separate test database and synthetic data.

## Security engineering

The optional TLS 1.3 profile combines X25519 and ML-KEM-768. A separate
offline tool signs terminal audit snapshots with ML-DSA-65. Neither is
enabled just by upgrading. They protect different things.

- **[Post-quantum cryptography: a reference for open-source projects](docs/POST_QUANTUM_CRYPTOGRAPHY.md)** · [Deutsch](docs/POST_QUANTUM_CRYPTOGRAPHY.de.md)
- [Verify a hybrid TLS connection](docs/HYBRID_TLS.md) · [Terminal and audit operations (DE)](docs/TERMINAL_AUTH_OPERATIONS.de.md)
- [iPad kiosk setup and troubleshooting (DE)](docs/IPAD_TERMINAL_SETUP.de.md) · [Report a security issue privately](SECURITY.md)

## Development

[Local setup and repository layout](docs/DEVELOPMENT.md) · [API contract](apps/api/openapi.json) · [Release process](RELEASING.md)

## Commercial providers

If you resell OpenClockwork or offer paid hosting for customers, we'd like to hear
from you when your offer goes live.
Email [hello@openclockwork.com](mailto:hello@openclockwork.com?subject=%5BOpenClockwork%20Providers%5D)
with your company name and a link to your public offer. Let us know if you'd
like your company name and offer link published in the list below. We keep your
email address private.

Reporting and listing are free and optional. You can use OpenClockwork in your
own organisation without contacting us.

### Provider list

The list is currently empty. Listed providers operate independently of the
OpenClockwork project.

## Contributing

Contributions are welcome. Every commit from an external contributor must carry
a valid DCO `Signed-off-by:` line; the DCO GitHub Action enforces this policy.
Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request and use the
private process in [SECURITY.md](SECURITY.md) for vulnerabilities.

## License

OpenClockwork is licensed under the [Apache License 2.0](LICENSE). See
[NOTICE](NOTICE) for attribution notices and Section 6 of the license for the
scope of trademark permissions.

OpenClockwork is created and maintained by
[Patrick Schiller](https://github.com/patrickschiller) and the open-source
contributors listed in the repository history.
