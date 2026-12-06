# PulseGrid — Implementation Roadmap

Incremental vertical slices designed so every phase ends in a runnable, verified, deployable state.

## Phase 0 — Foundation & AI-Ready Repository *(Completed)*
- Repository layout, `AGENTS.md`, `README.md`, `docs/areas.yaml`.
- Modular conventions (`docs/conventions/`), foundational ADRs (`docs/adr/`), JSON schemas, and initial draft YAML requirements (`docs/requirements/`).
- Automated verification script (`scripts/verify.sh`, `scripts/check_requirements.py`) and GitHub Actions CI (`verify.yml`).

## Phase 1 — Monorepo Bootstrap, Design System & `/design-system` Showcase *(Completed)*
- Initialize npm workspaces (`packages/design-system`, `packages/shared`, `apps/web`, `apps/api`).
- Build 3-layer CSS token architecture (`primitive → semantic → component`) with `light`, `dark`, and `system` theme support and `[data-theme]` extensibility.
- Implement core accessible React UI primitives (Button, Badge, Card, Input, Select, StatusDot, Sparkline, Tabs, ThemeSwitch, Toast).
- Ship the public `/design-system` showcase route in `apps/web` with live theme switcher, token swatches, and interactive component gallery.

## Phase 2 — NestJS + Prisma Core, Auth & Seeded Demo Mode *(Completed)*
- Define initial Prisma schema (`Workspace`, `User`, `Membership`, `Session`, `Device`, `DeviceApiKey`, `TelemetryPoint`, `AlertRule`, `Incident`, `DeviceCommand`, `AuditLog`) with PostgreSQL migrations.
- Implement HttpOnly cookie authentication (access/refresh rotation), workspace RBAC (`OWNER`, `OPERATOR`, `VIEWER`), and one-click seeded Demo Workspace login.
- Add scoped, hashed device API key creation & revocation (`pg_dev_*`).
- Unit + integration tests mapped to `auth-and-workspaces.verification.yaml`.

## Phase 3 — Fleet, HTTPS Telemetry Ingestion, Simulator & Live Dashboard *(Completed)*
- Implement protocol-agnostic `TelemetryIngestionService` + `POST /api/v1/ingest/telemetry` authenticated by device API keys.
- Build server-side **Telemetry Simulator** (start/stop, scenario triggers like thermal spike or signal drop) so visitors immediately experience live data.
- Implement SSE live stream (`/api/v1/stream`) and React Fleet Overview + Device Detail pages with zoomable time-range charts.

## Phase 4 — Alert Rules, Incidents & Remote Command Queue *(Completed)*
- Threshold alert rule CRUD & automatic evaluation on incoming telemetry.
- Incident lifecycle (`OPEN → ACKNOWLEDGED → RESOLVED`) with immutable audit trail.
- Remote Command Queue state machine (`QUEUED → ACKED → EXECUTED / FAILED`) with piggybacked delivery on telemetry POST responses and dedicated poll/ack endpoints.

## Phase 5 — Remote MCP Server & Interactive MCP App Widgets *(Completed)*
- Expose a remote Streamable HTTP MCP endpoint (`/mcp`) in NestJS backed by the exact same domain services, RBAC, and audit logs.
- Full headless MCP tool & resource parity (fleet summary, telemetry query, alert rule management, incident ack/resolve, command dispatch).
- Build `apps/mcp-ui` interactive MCP App widgets (Device Telemetry & Action Card, Fleet Status Card) using `packages/design-system`, automatically inheriting light/dark host themes.
- Add an in-app **MCP / API** setup page showing connection config and live tool list.

## Phase 6 — Self-Hosted Production Deployment (Proxmox + Cloudflare + GitHub) *(Completed)*
- Multi-stage Dockerfiles (`deploy/Dockerfile.api`, `deploy/Dockerfile.web`), hardened unprivileged Nginx reverse proxy, and `deploy/docker-compose.yml` using file-based Docker Compose secrets (`*_FILE`) for an external LAN PostgreSQL server.
- GitHub Actions workflow (`.github/workflows/deploy.yml`) verifying, building, pushing immutable SHA-tagged images to GHCR, and auto-deploying to the Proxmox Docker VM behind existing Cloudflare Tunnel (`pulsegrid.vitalii-retel.com`).

## Phase 7 — Real Hardware Extension (Optional / Post-MVP)
- Add optional Eclipse Mosquitto container + NestJS MQTT adapter module feeding the same `TelemetryIngestionService`.
- Add `firmware/esp32-example/` (PlatformIO C++ & ESPHome reference configs) plus a lightweight Proxmox host metrics reporter script.
