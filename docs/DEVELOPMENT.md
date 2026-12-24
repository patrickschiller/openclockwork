# Local development

These instructions are for an isolated development system with synthetic
data. For a production deployment use [the installation guide](INSTALLATION.md)
or, if the system is already running, [the upgrade guide](../UPGRADING.md).
Run commands from the repository root.

## Tech stack

| Layer      | Technology                                                          |
| ---------- | ------------------------------------------------------------------- |
| Workspace  | Nx monorepo with pnpm                                               |
| Frontend   | React 19, Vite, Tailwind CSS, shadcn/ui, installable PWA            |
| Backend    | NestJS, Node.js 24 LTS in release containers, strict TypeScript     |
| Database   | PostgreSQL with Prisma schema and forward-only migrations           |
| Realtime   | Authenticated Socket.IO gateway                                     |
| API        | REST with committed OpenAPI specification and generated web client  |
| Tests      | Vitest, Jest, API E2E, and Playwright browser tests                 |
| Deployment | Docker Compose, versioned container images, and local source builds |

## Repository layout

```text
apps/
  api/            NestJS REST/WebSocket service
  api-e2e/        API and domain integration tests
  web/            React/Vite/Tailwind PWA and kiosk UI
  web-e2e/        Browser smoke tests
libs/
  shared/         Shared types and pure working-time domain functions
prisma/           Schema, migrations, seed, and admin bootstrap
docs/             Operator and device setup guides
ops/              Runtime validation, TLS, Nginx, and operations scripts
assets/           Brand sources and documentation screenshots
```

## Getting started

For production, use the [versioned Docker installation](INSTALLATION.md); Node.js and pnpm are not required on that host. Source development needs
**Node.js 20+**, **pnpm 9+**, and **Docker**. Use **Node.js 24 LTS** and the
pnpm version pinned in `package.json` to match CI and release builds.

### Development with Node.js and Docker

```bash
git clone https://github.com/patrickschiller/openclockwork.git
cd openclockwork

pnpm install --frozen-lockfile
cp .env.example .env
docker compose up -d db
pnpm prisma generate
pnpm prisma migrate deploy
pnpm db:create-admin
pnpm nx run-many -t serve -p api,web
```

Open `http://localhost:4200`. Vite proxies API calls to
`http://localhost:3000`. The interface uses a supported browser language, falling
back to English. Use the language menu on the login screen or in the application
header to choose English, German, or Swedish; your choice is saved.

The bootstrap command is for an empty employee table and asks you to choose
Solo or Team. Keep an existing `.env` and its database identity when returning
to an existing checkout; do not rerun initial setup or copy over its secrets.

### Full local Docker stack

To try Solo and Team side by side with isolated local databases, follow the
[local Docker test guide (German)](LOCAL_DOCKER_TEST.de.md).
The separate [QR/PIN terminal test stack](LOCAL_PIN_DOCKER_TEST.de.md)
uses port 18082. Read the [PIN and audit operations guide](TERMINAL_AUTH_OPERATIONS.de.md)
before enabling PIN in production.

```bash
cp .env.dev.example .env.dev

docker compose \
  -f docker-compose.dev.yml \
  --env-file .env.dev \
  up -d --build
```

| Service    | URL                     | Host mapping                |
| ---------- | ----------------------- | --------------------------- |
| Web/PWA    | `http://localhost:8080` | `8080:8080`                 |
| API        | `http://localhost:3001` | `3001:3001`                 |
| PostgreSQL | `localhost:5432`        | configurable with `DB_PORT` |

The API applies pending migrations before starting. It does **not** automatically
load synthetic data: ordinary development startup must not overwrite a database
or silently create demo users. For a new empty database, use the same interactive
bootstrap entry point, targeting the development stack:

```bash
docker compose -f docker-compose.dev.yml --env-file .env.dev \
  exec api node --import tsx prisma/create-admin.ts
```

Keep demos in a deliberately separate development/demo database and follow the
seed command's explicit safety requirements. Never seed a production database
or use seeding to repair an existing installation. Stop the stack with:

```bash
docker compose -f docker-compose.dev.yml --env-file .env.dev down
```

Do not add `-v` unless you explicitly intend to delete the local database.

### Local HTTPS iPad terminal pilot

Camera and geolocation APIs require a trusted secure origin on mobile devices.
The iPad overlay adds a local TLS gateway, binds raw database/API/HTTP ports to
loopback, and exposes only the configured HTTPS port to the test LAN.

```bash
cp .env.ipad.example .env.ipad

docker compose \
  -f docker-compose.dev.yml \
  -f docker-compose.ipad.yml \
  --env-file .env.ipad \
  up -d --build
```

Replace all example addresses before starting. Local certificates, private
keys, and `.env.ipad` are ignored by Git and must never be committed. Follow
[the complete iPad guide](IPAD_TERMINAL_SETUP.de.md) instead of exposing
the regular HTTP port to a tablet.
