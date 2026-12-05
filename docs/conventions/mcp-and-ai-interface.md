# MCP & AI Interface Conventions

PulseGrid is **MCP-first**: any user should be able to monitor fleets, query telemetry, manage alert rules, triage incidents, and dispatch device commands entirely through a compatible AI chat agent — without opening the Web UI.

## 1. Remote Streamable HTTP Endpoint

- Exposed from `apps/api` at `/mcp` using the official TypeScript `@modelcontextprotocol/sdk` (Streamable HTTP transport).
- Authenticated with scoped user Personal Access Tokens (PATs) or OAuth bearer tokens mapped to the same Workspace + RBAC model as the Web UI.
- A read-only or sandboxed Demo MCP token is available for trying the live deployment safely.

## 2. Headless Parity Rule

Every core user capability exposed via REST must have a clean MCP counterpart:
- **Tools (actions & parameterized queries):** e.g., `list_devices`, `get_device_telemetry`, `list_incidents`, `acknowledge_incident`, `resolve_incident`, `create_alert_rule`, `toggle_alert_rule`, `send_device_command`, `toggle_simulator`.
- **Resources (read-only structured context):** e.g., `pulsegrid://workspace/overview`, `pulsegrid://devices/{id}/summary`, `pulsegrid://incidents/open`.
- **Prompts (reusable workflows):** e.g., `triage_active_alerts`, `diagnose_device`.

Tool input schemas are derived directly from `packages/shared` Zod schemas with crisp descriptions so LLMs call them accurately on the first try.

## 3. Interactive MCP App UI Widgets (`apps/mcp-ui`)

- Key read & triage tools attach interactive **MCP App UI resources** (`ui://pulsegrid/...`) so MCP-App-capable chat clients render rich, compact, interactive cards inline inside the conversation:
  - **Device Telemetry & Command Card:** live metric pills, threshold chart, and direct `Acknowledge Alert` / `Send Reboot Command` actions.
  - **Fleet Status Card:** online/warning/offline summary with click-to-inspect device details.
- Widgets must always degrade gracefully: the tool's text/structured JSON response must remain completely useful in text-only MCP clients that do not render MCP Apps.
- Mutating actions inside widgets go through the same NestJS domain services, write to `AuditLog`, and emit SSE events so any open Web UI updates immediately.
