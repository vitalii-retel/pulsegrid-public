# ADR-0001: TypeScript Monorepo with React, NestJS, Prisma, and PostgreSQL

- **Status:** Accepted
- **Date:** 2026-12-05

## Context

PulseGrid needs a full-stack architecture demonstrating clean separation of concerns, relational data modeling, authentication/security, real-time telemetry, a shared design system, and an MCP server with interactive MCP App UI widgets — deployable cleanly on a single Proxmox VM via Docker Compose.

## Decision

Use an **npm workspaces TypeScript monorepo** with:
- **Frontend (`apps/web`):** React + TypeScript + Vite
- **Backend (`apps/api`):** Node.js (Active LTS) + **NestJS** modular monolith
- **Database & ORM:** **PostgreSQL** + **Prisma** (declarative schema + migrations)
- **Shared Packages:** `packages/shared` (Zod validation + DTO types) and `packages/design-system` (CSS tokens + React primitives)
- **MCP Widgets (`apps/mcp-ui`):** React/HTML widgets compiled from the shared design system

## Consequences

- **Positive:** One language (TypeScript) across Web UI, REST API, MCP Server, and MCP App widgets; Zod schemas validate REST, MCP tools, and frontend forms from a single source of truth; zero extra global package manager required (`npm workspaces` ships with Node).
- **Positive:** NestJS modules enforce clean DI and separation between transport layers and domain services; Prisma provides strong typing and reproducible migrations.
- **Trade-off:** Strict boundary rules must be maintained so frontend workspaces never import backend/Prisma internals.
