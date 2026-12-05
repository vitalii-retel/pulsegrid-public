# Repository Conventions

Shared engineering, architecture, design system, MCP, AI-workflow, and CI rules across PulseGrid. See [areas.yaml](../areas.yaml) for the machine-checked area map.

## Index

- [AI-Maintainable Workflow](ai-workflow.md) — how this repository stays easy for humans and AI agents to evolve safely.
- [Architecture & Boundaries](architecture.md) — monorepo layers, NestJS modules, Prisma data access, and dual-interface rules.
- [Design System & Theming](design-system.md) — 3-layer CSS token architecture, extensible themes, and `/design-system` showcase rules.
- [MCP & AI Interface](mcp-and-ai-interface.md) — headless MCP parity, interactive MCP App UI widgets, and security boundaries.
- [Requirements & Verification](requirements-and-verification.md) — portable YAML contracts, verification mappings, and `./scripts/verify.sh`.
- [Telemetry & Charting](telemetry-and-charts.md) — multi-series downsampling, SSE merge invariants, responsive SVG sizing, and tooltip rules.
- [Testing](testing.md) — "test as a user" UI testing, real-DB integration tests, realistic density/boundary fixtures, and live browser checks.
- [Tooling & CI](tooling-and-ci.md) — Node Active LTS policy, npm workspaces, Docker, and GitHub Actions deployment conventions.
