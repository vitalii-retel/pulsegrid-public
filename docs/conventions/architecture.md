# Architecture & Boundaries

PulseGrid is a TypeScript monorepo using **npm workspaces** with strict directional dependencies.

## Dependency Graph

```text
packages/shared         (zero internal deps — Zod schemas, domain types, constants)
packages/design-system  (zero app deps — CSS tokens, theme manager, React primitives)
apps/api                → depends on: packages/shared
apps/web                → depends on: packages/shared, packages/design-system
apps/mcp-ui             → depends on: packages/shared, packages/design-system
```

**Forbidden imports:**
- `packages/*` must never import from `apps/*`.
- `apps/web` and `apps/mcp-ui` must never import from `apps/api` (including Prisma generated types); share contracts via `packages/shared`.

## NestJS Backend Layering (`apps/api`)

Organize by vertical domain module (`auth`, `workspaces`, `devices`, `telemetry`, `alerts`, `commands`, `simulator`, `stream`, `mcp`, `audit`, `prisma`):

1. **Transport Adapters** (REST Controllers, SSE Controller, MCP Tool/Resource Handlers, future MQTT Adapter)
   - Validate inputs with Zod schemas from `packages/shared`.
   - Extract authenticated principal (`UserPrincipal` or `DevicePrincipal`) and workspace scope.
   - Delegate all business logic to Domain Services.
   - **Never** inject `PrismaService` directly into controllers or MCP handlers.
2. **Domain Services**
   - Enforce business invariants, RBAC checks, state-machine transitions, and audit logging.
   - Emit internal domain events (e.g., `telemetry.ingested`, `incident.updated`, `command.updated`) that feed SSE subscribers and alert evaluation.
3. **Persistence (`PrismaService`)**
   - Single Prisma schema with explicit migrations, foreign keys, and time-range indexes for telemetry queries.

## Protocol-Agnostic Telemetry Ingestion

All telemetry sources — HTTPS REST (`POST /api/v1/ingest/telemetry`), the built-in simulator, and future MQTT adapters — must normalize into a single `TelemetryIngestionService.ingest(deviceId, readings)` entry point so storage, alert evaluation, and SSE broadcasting behave identically across transports.

## Simplicity & Avoiding Overengineering

PulseGrid intentionally enforces a small set of upfront boundaries (the monorepo dependency graph, single domain services, shared Zod contracts, and design-system tokens). Beyond those boundaries, keep implementations direct and lean:

- **No speculative layers:** Inject `PrismaService` directly into domain services rather than wrapping it in generic repository interfaces or redundant DTO mappers unless a second concrete persistence implementation exists.
- **No premature infrastructure:** Do not add extra services (e.g., Redis, message brokers, separate microservices, feature-flag frameworks) before a concrete requirement demands them.
- **Prefer explicit code over premature generalization:** Wait for a second real use case before extracting shared helpers, base classes, or pluggable strategies.
