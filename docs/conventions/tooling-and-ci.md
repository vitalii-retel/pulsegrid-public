# Tooling, Runtime & CI Conventions

## 1. Runtime, Package Manager & Dependency Versioning
- **Node.js:** Pin to current Active LTS (`Node 26`, verified locally as `v26.x`).
- **Workspaces:** Native `npm workspaces` (no extra global package manager installation required across local dev, CI, and Docker builds).
- **Latest Stable Dependencies (Default Rule):** Always install the latest compatible stable version of every npm package (`npm view <pkg> version` / `npm install <pkg>@latest`) rather than typing older semver ranges from memory.
  - Check `peerDependencies` when upgrading major toolchains. Only hold a package below latest when there is a concrete compatibility or peer-dependency constraint, and record the reason briefly below.
  - **Current pinned exceptions:**
    - `typescript` (`^6.0.3` instead of `7.x`): `typescript-eslint@8.x` currently declares peer dependency `typescript >=4.8.4 <6.1.0`. Upgrade to TypeScript 7 once `typescript-eslint` supports it.
    - `prisma` (`^7.10.1` instead of `8.0.0-rc.x`): npm `prisma@latest` currently resolves to pre-release `8.0.0-rc.40`, while stable `7.10.1` matches `@prisma/client@7.10.1` and `@prisma/adapter-pg@7.10.1`. Upgrade to Prisma 8 once stable `8.x` is released across all Prisma packages.
- **Database:** PostgreSQL 16+ managed via **Prisma 7** migrations (`prisma migrate deploy` in production/CI). In local development and unit/integration tests without a local PostgreSQL server, omitting `DATABASE_URL` automatically starts an in-process **PGlite** PostgreSQL instance applying the exact same SQL migrations; setting `DATABASE_URL` connects directly to PostgreSQL 16 (e.g., on Proxmox or CI).
- **Python (verification tooling):** Python 3.12+ with `pyyaml` and `jsonschema` for `scripts/check_requirements.py`.

## 2. CI Workflows (`.github/workflows/`)
- **Least privilege:** Always declare explicit minimal `permissions` (e.g., `contents: read` for verification workflows).
- **Verification workflow (`verify.yml`):** Runs `./scripts/verify.sh` on every pull request and push to `main`.
- **Deployment workflow (`deploy.yml`, Phase 6):**
  - Triggers on passing push to `main`.
  - Builds multi-stage Docker images (`api`, `web`) and pushes to **GHCR** (`ghcr.io/vitalii-retel/pulsegrid-*`).
  - Deploys to the local **Proxmox** VM via a self-hosted GitHub Actions runner (`docker compose pull && docker compose up -d` + `prisma migrate deploy`) — requiring zero inbound SSH exposure.
  - Public HTTPS ingress is provided by **Cloudflare Tunnel (`cloudflared`)** mapped to a subdomain of `vitalii-retel.com`.
