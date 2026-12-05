# Testing Conventions

Practical testing standards for PulseGrid across `packages/shared`, `packages/design-system`, `apps/api`, `apps/web`, and `apps/mcp-ui`.

## 1. UI & Component Tests: "Test as a User"

- **Query by accessible semantics first:** Prefer `getByRole`, `getByLabelText`, `getByText`, and `findBy*` over `querySelector`, CSS class names, or `data-testid` (use `data-testid` only when an element has no meaningful accessible role/name, such as a chart container).
- **Simulate real user interactions:** Use `@testing-library/user-event` (`user.click`, `user.type`, `user.selectOptions`) and real pointer events (`fireEvent.pointerMove` / `pointerDown` / `pointerUp`) rather than calling component props or internal handlers directly.
- **Assert observable outcomes, not implementation details:** Verify what the user actually sees or experiences — rendered headings, status badges, tooltip readouts, clipboard side effects, disabled states, and HTTP/SSE requests — instead of React state hooks or private helper calls.
- **Await async effects explicitly:** Wrap assertions that depend on effects or async fetches in `findBy*` or `waitFor(...)` so tests are deterministic in both local runs and slower CI runners.
- **Test negative & empty states:** Cover invalid credentials, unauthorized/read-only RBAC views, empty ranges, and hovering over empty chart gaps — not just happy paths.

## 2. Backend & Integration Tests (`apps/api`)

- **Test through real HTTP + domain layers:** Exercise NestJS controllers, validation pipes, auth/RBAC guards, domain services, and Prisma queries against real embedded PostgreSQL (`PGlite` in `apps/api/src/test/test-db.ts`) — never mock Prisma to hide query bugs.
- **Enforce multi-tenant & RBAC boundaries in every feature test:** Every new endpoint or MCP tool must include tests proving `VIEWER`/`OPERATOR`/`OWNER` permission rules and cross-workspace (`403`/`404`) isolation.
- **Clean up background resources:** Reset database state and tear down timers/simulators/streams between tests so no handles leak across specs.

## 3. Realistic Data & Boundary Conditions

- **Do not test only tiny uniform fixtures:** For time-series, pagination, streaming, and aggregation code, always include at least one test with **high-density / uneven-density data** that crosses query limits or retention caps (e.g., sparse history hours ago + dense recent burst across multiple devices and zones).
- **Verify cross-layer contracts:** Keep shared Zod schemas tested in `packages/shared/src/domain.test.ts` and validate that live SSE updates produce the same ordering and invariants as initial REST queries.

## 4. Live Browser & Accessibility Verification

- For UI or interactive chart changes, verify the running app in a real browser across both Light and Dark themes:
  - Check real layout geometry (no horizontal overflow, no SVG letterboxing, `0px` layout shift on hover).
  - Confirm zero browser console errors and zero unexpected `4xx`/`5xx` network responses.
  - Test interactive flows end-to-end (e.g., simulator start/stop, fault trigger, zone/window switching, zoom in/reset, clipboard copy).

## 5. Verification Harness

- Every `approved` requirement in `docs/requirements/*.yaml` must map each `TEST-*` ID in its corresponding `*.verification.yaml` file.
- Always run `./scripts/verify.sh` (requirements check + typecheck + `eslint .` + `vitest run`) before committing or opening a PR.
