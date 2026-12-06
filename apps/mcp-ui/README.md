# `@pulsegrid/mcp-ui`

Interactive **MCP App** UI widgets (SEP-1865 / `@modelcontextprotocol/ext-apps`) built with React, TypeScript, and `@pulsegrid/design-system`, bundled into self-contained single-file HTML documents via `vite-plugin-singlefile` for zero-network CSP execution inside AI chat hosts:

- `dist/fleet-status.html` (`ui://pulsegrid/fleet-status.html`) — Fleet Status Card with KPI summary, simulator toggle, and drill-down device inspection.
- `dist/device-card.html` (`ui://pulsegrid/device-card.html`) — Device Telemetry & Action Card with threshold spark chart, active incident Acknowledge/Resolve triggers, and remote command dispatch.

Build widgets:

```bash
npm run build --workspace=@pulsegrid/mcp-ui
```
