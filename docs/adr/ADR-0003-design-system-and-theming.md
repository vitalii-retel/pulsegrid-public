# ADR-0003: 3-Layer CSS Token Design System, Extensible Themes & Public Showcase

- **Status:** Accepted
- **Date:** 2026-12-05

## Context

PulseGrid requires Light, Dark, and System theme support initially, easy extensibility for future themes, visual consistency between the Web Console and embedded MCP App chat widgets, and a dedicated public `/design-system` page demonstrating design-system engineering.

## Decision

Build `packages/design-system` around a **3-layer CSS custom property architecture** (`primitive → semantic → component`):
- Theme selection switches `document.documentElement.dataset.theme` (`light`, `dark`, or OS-resolved `system`) backed by an extensible theme registry.
- Adding future themes (e.g., `cyber`, `high-contrast`) requires only a new `[data-theme="<id>"]` semantic token block and registry entry — zero component refactors.
- Expose a public, unauthenticated `/design-system` route in `apps/web` showcasing tokens, live theme switching, and interactive component states.
- Reuse the exact same CSS tokens and lightweight primitives inside `apps/mcp-ui`, adapting automatically to the host AI chat client's light/dark theme.

## Consequences

- **Positive:** Zero runtime CSS-in-JS overhead, clean visual parity across Web UI and MCP chat widgets, and immediate theme extensibility.
- **Trade-off:** Components must strictly consume semantic/component CSS variables rather than raw color values.
