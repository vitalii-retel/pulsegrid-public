# Tooling, Runtime & CI Conventions

## 1. Runtime & Package Manager
- **Node.js:** Pin to current Active LTS (`Node 26`, verified locally as `v26.x`).
- **Workspaces:** Native `npm workspaces` (no extra global package manager installation required across local dev, CI, and Docker builds).
- **Database:** PostgreSQL 16+ managed via **Prisma** migrations (`prisma migrate deploy` in production, `prisma migrate dev` locally).
- **Python (verification tooling):** Python 3.12+ with `pyyaml` and `jsonschema` for `scripts/check_requirements.py`.

## 2. CI Workflows (`.github/workflows/`)
- **Least privilege:** Always declare explicit minimal `permissions` (e.g., `contents: read` for verification workflows).
- **Verification workflow (`verify.yml`):** Runs `./scripts/verify.sh` on every pull request and push to `main`.
- **Deployment workflow (`deploy.yml`, Phase 6):**
  - Triggers on passing push to `main`.
  - Builds multi-stage Docker images (`api`, `web`) and pushes to **GHCR** (`ghcr.io/vitalii-retel/pulsegrid-*`).
  - Deploys to the local **Proxmox** VM via a self-hosted GitHub Actions runner (`docker compose pull && docker compose up -d` + `prisma migrate deploy`) — requiring zero inbound SSH exposure.
  - Public HTTPS ingress is provided by **Cloudflare Tunnel (`cloudflared`)** mapped to a subdomain of `vitalii-retel.com`.
