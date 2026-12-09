# PulseGrid — Agent Instructions

## Mission & Scope

PulseGrid is a full-stack IoT, Edge & Homelab Telemetry and Command Console built to demonstrate:
1. Production-grade full-stack architecture (**React + TypeScript**, **NestJS**, **Prisma**, **PostgreSQL**).
2. **Dual-interface design**: every core workflow works both via the Web UI (REST + SSE) and headlessly via a **Remote MCP Server + interactive MCP App UI widgets**.
3. A token-driven **Design System** (Light / Dark / System, extensible to additional themes) showcased on a dedicated public `/design-system` page and reused inside MCP chat widgets.
4. **AI-maintainable engineering**: clear area boundaries, technology-independent YAML requirements, Architecture Decision Records (ADRs), and automated verification.

---

## Coding Principles

- **Clarify first:** State assumptions before coding. Ask when product or architectural intent is ambiguous.
- **Read context by area, not the whole repo:** Start from `docs/areas.yaml` → read the relevant `docs/requirements/*.yaml`, `docs/conventions/`, and `docs/adr/` files for the area you are touching.
- **Keep it simple & avoid overengineering:** Implement the smallest clean vertical slice that satisfies the requirement, and avoid unrelated refactors. Do not introduce extra indirection or speculative abstractions (e.g., generic repository wrappers over Prisma, factories for a single implementation, premature caching/queues, or unrequested configurability) until a concrete requirement or second implementation justifies it. Only keep the upfront structure explicitly required by the guardrails below.
- **Always use latest stable dependencies:** Never guess package versions from memory. Query the registry (`npm view <pkg> version` or `npm install <pkg>@latest`) and use the latest compatible stable release for every dependency unless a documented peer-dependency or compatibility constraint requires holding a package back (see `docs/conventions/tooling-and-ci.md`).
- **Verify before finishing:** Always run `./scripts/verify.sh` (and browser/API checks for UI or runtime changes) before declaring work done.
- **Ship via Pull Request by default:** Whenever committing or shipping changes, follow the `pr-ship` skill (`.agents/skills/pr-ship/SKILL.md`): create a feature branch, commit, push, open a PR, wait for verification pipelines, watch the PR for review comments and approval (fixing any comments first), and merge with a merge commit (`--merge --delete-branch`) only after explicit user approval (unless the user explicitly asked to auto-merge), then switch back to `main` and pull latest. Never commit directly to `main` unless the user explicitly asks to.

---

## Architectural Guardrails (Non-Negotiable)

1. **Single Domain Layer:** REST controllers (`apps/api`) and MCP tool/resource handlers (`apps/api`) MUST call the same NestJS domain services. Never bypass domain services to query Prisma directly from controllers or MCP handlers.
2. **Auth & RBAC Parity:** Every MCP tool and resource must enforce the same authentication, workspace scoping, RBAC permissions, and audit logging as its REST counterpart.
3. **Single Source of Truth for Contracts:** Shared payload schemas (Zod) and DTO types live in `packages/shared` and are reused across `apps/api`, `apps/web`, and `apps/mcp-ui`.
4. **Single Source of Truth for UI Tokens:** UI colors, typography, spacing, and radii live in `packages/design-system` as 3-layer CSS custom properties (`primitive → semantic → component`). Never hardcode raw hex values in `apps/web` or `apps/mcp-ui` components.
5. **Protocol-Agnostic Ingestion:** Device ingestion adapters (HTTPS REST now, MQTT later, built-in simulator) must normalize payloads into the shared `TelemetryIngestionService`.
6. **Honest Documentation:** Never mark a requirement `approved` until all of its rules have concrete `TEST-*` entries mapped in a `verification.yaml` file and passing `./scripts/verify.sh`.

---

## Monorepo Layout

See `docs/areas.yaml` for the machine-checked map. High-level structure:
- `packages/design-system/` — 3-layer CSS tokens, theme manager (`light` / `dark` / `system`, extensible via `[data-theme]`), and accessible React UI primitives.
- `packages/shared/` — Shared Zod schemas, domain enums, and TypeScript contracts.
- `apps/api/` — NestJS modular monolith (Prisma + PostgreSQL, Auth/RBAC, Fleet, Telemetry, Alert Rules, Commands, SSE, Remote MCP Server).
- `apps/web/` — React + TypeScript + Vite SPA (Fleet Console + public `/design-system` showcase).
- `apps/mcp-ui/` — Bundled interactive MCP App widgets built on `packages/design-system`.
- `deploy/` — Docker Compose, reverse proxy, and Proxmox + Cloudflare Tunnel deployment configs.
- `docs/` — Area map (`areas.yaml`), conventions (`conventions/`), ADRs (`adr/`), portable requirements (`requirements/`), and `roadmap.md`.
- `scripts/` — Verification harness (`verify.sh`, `check_requirements.py`).

---

## Standard Feature Workflow

When adding or changing a feature:
1. Check `docs/areas.yaml` and read the affected `docs/requirements/*.yaml` and `docs/adr/*.md`.
2. Update or add the behavioral rules in `docs/requirements/*.yaml` first (keep them technology-independent).
3. If introducing a cross-cutting technical decision, record a short ADR under `docs/adr/`.
4. Implement cleanly across the affected vertical slice (`packages/shared` → `apps/api` → `apps/web` / `apps/mcp-ui`).
5. Add automated tests and map every `TEST-*` ID in the area's `verification.yaml` before flipping a requirement to `approved`.
6. Run `./scripts/verify.sh` and confirm zero errors.
7. When committing/shipping, follow `.agents/skills/pr-ship/SKILL.md` (branch → commit → push → PR → wait for CI → watch for review comments & approval → merge commit + delete branch → sync `main`).
