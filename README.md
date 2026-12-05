# PulseGrid

**IoT, Edge & Homelab Telemetry and Command Console** — a full-stack engineering showcase built with **React**, **TypeScript**, **NestJS**, **Prisma**, **PostgreSQL**, a custom **Design System**, and a **Remote MCP Server with interactive MCP App widgets**.

---

## What PulseGrid Demonstrates

1. **Full-Stack Architecture:** Modular NestJS backend + Prisma/PostgreSQL relational modeling, HttpOnly cookie auth + RBAC, scoped hashed device API keys, SSE real-time streaming, alert rule engine, and an auditable remote command state machine (`QUEUED → ACKED → EXECUTED / FAILED`).
2. **AI-Native Dual Interface (Web UI + MCP Apps):** Every capability in the Web Console is also exposed through a remote Streamable HTTP **Model Context Protocol (MCP)** server with interactive embedded UI widgets — allowing users to operate PulseGrid entirely from an AI chat agent while changes sync live to the Web UI.
3. **Token-Driven Design System:** 3-layer CSS custom property tokens (`primitive → semantic → component`) supporting `light`, `dark`, and `system` themes (architected for effortless theme additions) and showcased on a dedicated public `/design-system` page. The exact same tokens and primitives power the embedded MCP chat widgets.
4. **Hardware-Ready, Demo-Ready:** Ships with a built-in telemetry simulator and one-click seeded demo workspace so anyone can explore immediately, while using standard HTTPS JSON ingestion (and optional MQTT later) so real ESP32/STM32 devices or a Proxmox host can report live telemetry.
5. **Engineered for AI-Assisted Maintainability:** Structured so human engineers and AI coding agents can reliably add or modify features without architectural drift (see [AI-Maintainable Engineering](docs/conventions/ai-workflow.md)).

---

## Repository Structure

| Path | Role |
|---|---|
| [`docs/areas.yaml`](docs/areas.yaml) | Machine-checked map of repository areas, status, and requirement links |
| [`docs/conventions/`](docs/conventions/README.md) | Modular engineering, design system, MCP, CI, and AI-workflow rules |
| [`docs/adr/`](docs/adr/README.md) | Architecture Decision Records capturing *why* key technical choices were made |
| [`docs/requirements/`](docs/requirements/) | Technology-independent YAML behavioral contracts + JSON schemas + verification maps |
| [`docs/roadmap.md`](docs/roadmap.md) | Incremental vertical-slice implementation plan |
| `packages/design-system/` | Shared 3-layer design tokens, theme engine, and accessible React UI primitives |
| `packages/shared/` | Shared Zod schemas and TypeScript contracts across API, Web, and MCP |
| `apps/api/` | NestJS modular backend (Prisma, Auth/RBAC, Telemetry, Alerts, Commands, SSE, MCP) |
| `apps/web/` | React + TypeScript + Vite console and public `/design-system` showcase |
| `apps/mcp-ui/` | Interactive MCP App widgets rendered inside AI chat clients |
| `deploy/` | Docker Compose + Proxmox / Cloudflare Tunnel deployment configuration |
| `scripts/` | Automated requirement, schema, and workspace verification (`./scripts/verify.sh`) |

---

## Verification

Run the repository verification gate locally:

```bash
./scripts/verify.sh
```

This validates `docs/areas.yaml`, all requirement and verification YAML files against their JSON schemas, cross-references, and (as packages are added) workspace typechecks, linters, and test suites.
