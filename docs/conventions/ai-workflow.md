# AI-Maintainable Engineering Workflow

PulseGrid is intentionally structured so that both senior engineers and AI coding agents can add features, refactor internals, or fix bugs without architectural drift or silent regressions.

## Core Principles

1. **Context by Area, Never by Brute Force**
   - Every major subsystem is indexed in [docs/areas.yaml](../areas.yaml) with its path, status, and requirement file.
   - Before editing code, an agent reads: `AGENTS.md` → `docs/areas.yaml` → the relevant `docs/requirements/*.yaml` → relevant `docs/adr/*.md`. This keeps context small, precise, and deterministic.

2. **Requirements Separate *What* from *How***
   - `docs/requirements/*.yaml` documents **technology-independent behavior** (domain invariants, state machines, auth guarantees, UX contracts) using `Given / When / Then` examples.
   - Implementation-specific bindings live separately in `*.verification.yaml`. Even if a library or framework changes, the behavioral contract stays valid.

3. **Architecture Decision Records (`docs/adr/`) Prevent Accidental Undo**
   - AI agents often "helpfully" reverse deliberate design choices when they don't know the rationale (e.g., bypassing domain services, replacing CSS tokens with hardcoded colors, switching protocols).
   - Short, immutable ADRs explain *why* each constraint exists.

4. **Single Sources of Truth Eliminate Drift**
   - **Data model:** `apps/api/prisma/schema.prisma`
   - **Runtime payload validation & DTOs:** `packages/shared` (Zod schemas)
   - **Visual tokens & themes:** `packages/design-system` (CSS custom properties)
   - **Domain logic:** NestJS domain services in `apps/api` (shared by REST, SSE, Simulator, and MCP)

5. **Machine-Enforced Guardrails**
   - `./scripts/verify.sh` checks area paths, requirement schemas, rule-to-test coverage, verification links, typechecks, linting, and tests in one command.
   - If a rule is marked `approved`, missing tests or broken references fail CI immediately.

## Checklist: Adding or Changing a Feature

1. **Locate the area** in `docs/areas.yaml` and read its existing requirements and ADRs.
2. **Update the contract first:** Add or amend rules in `docs/requirements/<area>.yaml` (`status: draft` until tests exist).
3. **Record an ADR** in `docs/adr/` if introducing a new dependency, protocol, or cross-cutting pattern.
4. **Implement a clean vertical slice:**
   - Update shared Zod schemas in `packages/shared`.
   - Update Prisma schema + migration and NestJS domain service in `apps/api`.
   - Expose through both REST controller and MCP tool/resource (if user-facing capability).
   - Update React UI (`apps/web`) and/or MCP widget (`apps/mcp-ui`) using only `packages/design-system` tokens/primitives.
5. **Verify & approve:** Add automated tests, bind every `TEST-*` ID in `*.verification.yaml`, flip requirement status to `approved`, and run `./scripts/verify.sh`.
