# `apps/api` (`@pulsegrid/api`)

NestJS 12 modular backend with Prisma 7 + PostgreSQL (`@prisma/adapter-pg`), HttpOnly cookie authentication with refresh token rotation, workspace RBAC (`OWNER`, `OPERATOR`, `VIEWER`), idempotent seeded Demo Workspace, and SHA-256-hashed `pg_dev_*` device API keys.

## Running Locally

```bash
# Zero-setup local development (uses embedded PGlite under .pglite/dev-db when DATABASE_URL is unset)
npm run dev:api

# Or connect directly to a remote PostgreSQL 16 server (e.g., Proxmox VM)
DATABASE_URL="postgresql://user:pass@proxmox-host:5432/pulsegrid?schema=public" npm run db:migrate:deploy
DATABASE_URL="postgresql://user:pass@proxmox-host:5432/pulsegrid?schema=public" npm run dev:api
```

## Key Phase 2 Endpoints (`/api/v1`)

- `GET /api/v1/health` — API health check
- `POST /api/v1/auth/register`, `POST /api/v1/auth/login`, `POST /api/v1/auth/refresh`, `POST /api/v1/auth/logout`, `GET /api/v1/auth/me`
- `POST /api/v1/auth/demo` — idempotent one-click seeded Demo Workspace login
- `GET/POST /api/v1/workspaces`, `GET/PATCH /api/v1/workspaces/:workspaceId`
- `GET/POST/PATCH/DELETE /api/v1/workspaces/:workspaceId/members`
- `GET/POST/PATCH/DELETE /api/v1/workspaces/:workspaceId/devices`
- `GET/POST/DELETE /api/v1/workspaces/:workspaceId/devices/:deviceId/keys` (`OWNER` only)
- `GET /api/v1/device/me` — authenticated via `Authorization: Bearer pg_dev_*`
