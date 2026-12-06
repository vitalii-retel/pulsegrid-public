# Architecture Decision Records (ADRs)

Short, immutable records explaining *why* key architectural decisions in PulseGrid were made. Read relevant ADRs before altering architecture or introducing new dependencies.

## Index

| ID | Title | Status |
|---|---|---|
| [ADR-0001](ADR-0001-monorepo-and-stack.md) | TypeScript Monorepo with React, NestJS, Prisma, and PostgreSQL | Accepted |
| [ADR-0002](ADR-0002-dual-interface-rest-and-mcp.md) | Dual-Interface Architecture: REST/SSE Web Console + Remote MCP & MCP Apps | Accepted |
| [ADR-0003](ADR-0003-design-system-and-theming.md) | 3-Layer CSS Token Design System, Extensible Themes & Public Showcase | Accepted |
| [ADR-0004](ADR-0004-device-ingestion-protocol.md) | Start with HTTPS JSON Device Ingestion, Protocol-Agnostic for Future MQTT | Accepted |
| [ADR-0005](ADR-0005-production-deployment-and-secrets.md) | Self-Hosted Proxmox Docker Deployment, External LAN PostgreSQL & File-Based Secrets | Accepted |

## Creating a New ADR

1. Copy the next sequential number (`ADR-0005-short-slug.md`).
2. Keep it to ~25–45 lines: **Context**, **Decision**, **Consequences**.
3. Update the index table above.
