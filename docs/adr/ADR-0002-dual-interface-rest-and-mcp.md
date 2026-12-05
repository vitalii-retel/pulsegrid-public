# ADR-0002: Dual-Interface Architecture — REST/SSE + Remote MCP & MCP Apps

- **Status:** Accepted
- **Date:** 2026-12-05

## Context

PulseGrid must be usable both through a full-featured Web Console and **headlessly through popular AI chat agents** via MCP — including rich interactive UI widgets rendered inline inside chat conversations (MCP Apps).

## Decision

Expose all core domain capabilities through **two peer transport interfaces** hosted in `apps/api`, both delegating to the exact same NestJS domain services:
1. **REST API + Server-Sent Events (`/api/v1/*`, `/api/v1/stream`)** for `apps/web`.
2. **Remote Streamable HTTP MCP Server (`/mcp`)** exposing typed Tools, Resources, Prompts, and interactive MCP App UI resources (`ui://pulsegrid/*` built from `apps/mcp-ui`).

All mutations from either interface enforce identical workspace RBAC checks, write to the shared `AuditLog`, and emit domain events that broadcast live updates over SSE.

## Consequences

- **Positive:** Users can operate PulseGrid entirely from an AI chat agent; actions taken in chat appear live in the Web UI with zero duplicated business logic.
- **Positive:** Text-only MCP clients still receive complete structured tool outputs even without MCP App rendering support.
- **Trade-off:** Every new user-facing feature must consider both REST and MCP exposure during design.
