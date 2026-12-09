import {
  HttpException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  McpServer,
  ResourceTemplate,
  type CallToolResult,
} from "@modelcontextprotocol/server";
import {
  RESOURCE_MIME_TYPE,
  registerAppResource,
  registerAppTool,
} from "@modelcontextprotocol/ext-apps/server";
import { z } from "zod";
import {
  CreateAlertRuleSchema,
  CreateDeviceCommandSchema,
  MCP_UI_DEVICE_CARD_URI,
  MCP_UI_FLEET_STATUS_URI,
  McpCreateAlertRuleInputSchema,
  McpDeleteAlertRuleInputSchema,
  McpDeviceContextInputSchema,
  McpDeviceTelemetryInputSchema,
  McpListAlertRulesInputSchema,
  McpListCommandsInputSchema,
  McpListDevicesInputSchema,
  McpListIncidentsInputSchema,
  McpSendDeviceCommandInputSchema,
  McpToggleAlertRuleInputSchema,
  McpToggleSimulatorInputSchema,
  McpTransitionIncidentInputSchema,
  McpTriggerScenarioInputSchema,
  hasMinimumWorkspaceRole,
  type DeviceCardWidgetPayload,
  type DeviceDetail,
  type FleetStatusWidgetPayload,
  type McpCatalogResponse,
  type McpPromptDescriptor,
  type McpResourceDescriptor,
  type McpToolDescriptor,
  type TelemetryWindow,
  type WorkspaceRole,
} from "@pulsegrid/shared";
import { AlertsService } from "../alerts/alerts.service.js";
import { CommandsService } from "../commands/commands.service.js";
import type { McpPrincipal } from "../common/auth/principals.js";
import { DevicesService } from "../devices/devices.service.js";
import { SimulatorService } from "../simulator/simulator.service.js";
import { TelemetryQueryService } from "../telemetry/telemetry-query.service.js";
import { WorkspacesService } from "../workspaces/workspaces.service.js";
import { McpWidgetsService } from "./mcp-widgets.service.js";

const STRICT_WIDGET_CSP = {
  connectDomains: [] as string[],
  resourceDomains: [] as string[],
  frameDomains: [] as string[],
  baseUriDomains: [] as string[],
};

const TOOL_CATALOG: readonly McpToolDescriptor[] = [
  {
    name: "get_workspace_overview",
    title: "Workspace Fleet Overview",
    description:
      "Summarize fleet health, device statuses, active alert counts, and simulator state with an interactive Fleet Status Card.",
    requiredRole: "VIEWER",
    mutating: false,
    uiResourceUri: MCP_UI_FLEET_STATUS_URI,
  },
  {
    name: "list_devices",
    title: "List Fleet Devices",
    description:
      "List workspace devices (optionally filtered by status or location) with latest readings and an interactive Fleet Status Card.",
    requiredRole: "VIEWER",
    mutating: false,
    uiResourceUri: MCP_UI_FLEET_STATUS_URI,
  },
  {
    name: "get_device_telemetry",
    title: "Get Device Telemetry",
    description:
      "Inspect time-range telemetry series, alert thresholds, open incidents, and recent commands for a device with an interactive Device Card.",
    requiredRole: "VIEWER",
    mutating: false,
    uiResourceUri: MCP_UI_DEVICE_CARD_URI,
  },
  {
    name: "get_device_context",
    title: "Get Device Context",
    description:
      "Retrieve device metadata, latest readings, applicable alert rules, and recent incidents with an interactive Device Card.",
    requiredRole: "VIEWER",
    mutating: false,
    uiResourceUri: MCP_UI_DEVICE_CARD_URI,
  },
  {
    name: "list_alert_rules",
    title: "List Alert Rules",
    description: "List threshold alert rules configured in this workspace.",
    requiredRole: "VIEWER",
    mutating: false,
    uiResourceUri: null,
  },
  {
    name: "create_alert_rule",
    title: "Create Alert Rule",
    description:
      "Create a workspace-wide or device-scoped telemetry threshold alert rule (audited with channel=mcp).",
    requiredRole: "OPERATOR",
    mutating: true,
    uiResourceUri: null,
  },
  {
    name: "toggle_alert_rule",
    title: "Toggle Alert Rule",
    description:
      "Enable or disable an existing threshold alert rule in this workspace.",
    requiredRole: "OPERATOR",
    mutating: true,
    uiResourceUri: null,
  },
  {
    name: "delete_alert_rule",
    title: "Delete Alert Rule",
    description: "Delete a threshold alert rule from this workspace.",
    requiredRole: "OPERATOR",
    mutating: true,
    uiResourceUri: null,
  },
  {
    name: "list_incidents",
    title: "List Incidents",
    description:
      "List alert incidents filtered by status (OPEN, ACKNOWLEDGED, RESOLVED, ACTIVE), severity, or device.",
    requiredRole: "VIEWER",
    mutating: false,
    uiResourceUri: null,
  },
  {
    name: "acknowledge_incident",
    title: "Acknowledge Incident",
    description:
      "Transition an OPEN incident to ACKNOWLEDGED with an immutable audit entry (channel=mcp) and live SSE broadcast.",
    requiredRole: "OPERATOR",
    mutating: true,
    uiResourceUri: null,
  },
  {
    name: "resolve_incident",
    title: "Resolve Incident",
    description:
      "Transition an OPEN or ACKNOWLEDGED incident to RESOLVED, restoring device health if no active alerts remain.",
    requiredRole: "OPERATOR",
    mutating: true,
    uiResourceUri: null,
  },
  {
    name: "list_commands",
    title: "List Device Commands",
    description:
      "Inspect the remote command queue history filtered by device or command status.",
    requiredRole: "VIEWER",
    mutating: false,
    uiResourceUri: null,
  },
  {
    name: "send_device_command",
    title: "Send Device Command",
    description:
      "Queue a validated remote device command (REBOOT, SET_INTERVAL, PING, SET_LED, SYNC_CONFIG) with channel=mcp audit logging.",
    requiredRole: "OPERATOR",
    mutating: true,
    uiResourceUri: null,
  },
  {
    name: "get_simulator_status",
    title: "Get Simulator Status",
    description:
      "Check whether the workspace telemetry simulator is running and list active fault scenarios.",
    requiredRole: "VIEWER",
    mutating: false,
    uiResourceUri: null,
  },
  {
    name: "toggle_simulator",
    title: "Start or Stop Simulator",
    description:
      "Start or stop the server-side telemetry simulator so devices emit live readings over SSE.",
    requiredRole: "OPERATOR",
    mutating: true,
    uiResourceUri: null,
  },
  {
    name: "trigger_simulator_scenario",
    title: "Trigger Simulator Fault Scenario",
    description:
      "Inject a simulated fault or recovery scenario (thermal_spike, signal_drop, voltage_sag, latency_spike, recovery).",
    requiredRole: "OPERATOR",
    mutating: true,
    uiResourceUri: null,
  },
];

const RESOURCE_CATALOG: readonly McpResourceDescriptor[] = [
  {
    uri: "pulsegrid://workspace/overview",
    name: "Workspace Overview",
    description: "Read-only JSON summary of workspace counts and simulator state.",
    mimeType: "application/json",
    requiredRole: "VIEWER",
  },
  {
    uri: "pulsegrid://incidents/open",
    name: "Active Incidents",
    description: "Read-only JSON list of all OPEN and ACKNOWLEDGED incidents.",
    mimeType: "application/json",
    requiredRole: "VIEWER",
  },
  {
    uri: "pulsegrid://devices/{deviceId}/summary",
    name: "Device Summary Template",
    description:
      "Read-only JSON context for a specific device (metadata, rules, incidents, latest metrics).",
    mimeType: "application/json",
    requiredRole: "VIEWER",
  },
  {
    uri: MCP_UI_FLEET_STATUS_URI,
    name: "Fleet Status MCP App Widget",
    description: "Self-contained HTML MCP App resource for fleet overview cards.",
    mimeType: RESOURCE_MIME_TYPE,
    requiredRole: "VIEWER",
  },
  {
    uri: MCP_UI_DEVICE_CARD_URI,
    name: "Device Telemetry & Action MCP App Widget",
    description:
      "Self-contained HTML MCP App resource for interactive device telemetry and remediation.",
    mimeType: RESOURCE_MIME_TYPE,
    requiredRole: "VIEWER",
  },
];

const PROMPT_CATALOG: readonly McpPromptDescriptor[] = [
  {
    name: "triage_active_alerts",
    title: "Triage Active Alerts",
    description:
      "Inspect active incidents, check correlated device telemetry, and recommend safe acknowledgements or commands.",
  },
  {
    name: "diagnose_device",
    title: "Diagnose Device Health",
    description:
      "Run a structured thermal, signal, voltage, and command-queue diagnostic for a specific device slug.",
  },
];

function toolError(message: string): CallToolResult {
  return {
    isError: true,
    content: [{ type: "text", text: message }],
  };
}

function formatErrorMessage(err: unknown): string {
  if (err instanceof HttpException) {
    const resp = err.getResponse();
    if (typeof resp === "string") return resp;
    if (
      resp &&
      typeof resp === "object" &&
      "message" in resp &&
      typeof (resp as { message: unknown }).message === "string"
    ) {
      return (resp as { message: string }).message;
    }
    return err.message;
  }
  if (err instanceof z.ZodError) {
    return err.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; ");
  }
  if (err instanceof Error) {
    return err.message;
  }
  return "Unexpected error while executing PulseGrid MCP tool";
}

@Injectable()
export class McpServerService {
  constructor(
    @Inject(WorkspacesService)
    private readonly workspacesService: WorkspacesService,
    @Inject(DevicesService) private readonly devicesService: DevicesService,
    @Inject(TelemetryQueryService)
    private readonly telemetryQueryService: TelemetryQueryService,
    @Inject(AlertsService) private readonly alertsService: AlertsService,
    @Inject(CommandsService) private readonly commandsService: CommandsService,
    @Inject(SimulatorService)
    private readonly simulatorService: SimulatorService,
    @Inject(McpWidgetsService)
    private readonly widgetsService: McpWidgetsService,
  ) {}

  async getCatalog(
    workspaceId: string,
    userRole: WorkspaceRole,
  ): Promise<McpCatalogResponse> {
    const overview = await this.workspacesService.getOverview(
      workspaceId,
      userRole,
    );
    return {
      endpointPath: "/mcp",
      protocol: "MCP Streamable HTTP (JSON-RPC 2.0 + MCP Apps SEP-1865)",
      authScheme: "Bearer pg_mcp_<token>",
      workspaceId: overview.workspace.id,
      workspaceName: overview.workspace.name,
      workspaceSlug: overview.workspace.slug,
      userRole,
      tools: [...TOOL_CATALOG],
      resources: [...RESOURCE_CATALOG],
      prompts: [...PROMPT_CATALOG],
      widgets: this.widgetsService.listWidgets(),
    };
  }

  private assertRole(
    principal: McpPrincipal,
    requiredRole: WorkspaceRole,
  ): CallToolResult | null {
    if (!hasMinimumWorkspaceRole(principal.role, requiredRole)) {
      return toolError(
        `Authorization denied: requires at least ${requiredRole} role in workspace '${principal.workspaceSlug}' (current effective role: ${principal.role}).`,
      );
    }
    return null;
  }

  private async resolveDevice(
    workspaceId: string,
    ref: { deviceId?: string; deviceSlug?: string },
    fallbackToFirst = false,
  ): Promise<DeviceDetail> {
    if (ref.deviceId) {
      return this.devicesService.get(workspaceId, ref.deviceId);
    }
    const devices = await this.devicesService.list(workspaceId);
    if (ref.deviceSlug) {
      const normalized = ref.deviceSlug.trim().toLowerCase();
      const found = devices.find((d) => d.slug.toLowerCase() === normalized);
      if (!found) {
        throw new NotFoundException(
          `Device with slug '${ref.deviceSlug}' not found in this workspace`,
        );
      }
      return found;
    }
    if (fallbackToFirst && devices.length > 0) {
      return (
        devices.find((d) => d.status === "DEGRADED") ??
        devices[0]!
      );
    }
    throw new NotFoundException(
      "Provide either deviceId or deviceSlug to target a device",
    );
  }

  private async buildFleetPayload(
    principal: McpPrincipal,
    filter: { status?: string; location?: string } = {},
  ): Promise<FleetStatusWidgetPayload> {
    const [overview, allDevices, activeIncidents] = await Promise.all([
      this.workspacesService.getOverview(principal.workspaceId, principal.role),
      this.devicesService.list(principal.workspaceId),
      this.alertsService.listIncidents(principal.workspaceId, {
        status: "ACTIVE",
        limit: 200,
      }),
    ]);

    const simulator = this.simulatorService.getStatus(principal.workspaceId);

    const openCountByDevice = new Map<string, number>();
    for (const inc of activeIncidents) {
      openCountByDevice.set(
        inc.deviceId,
        (openCountByDevice.get(inc.deviceId) ?? 0) + 1,
      );
    }

    const filteredDevices = allDevices.filter((dev) => {
      if (filter.status && dev.status !== filter.status) return false;
      if (
        filter.location &&
        (dev.location ?? "").toLowerCase() !== filter.location.toLowerCase()
      ) {
        return false;
      }
      return true;
    });

    const contexts = await Promise.all(
      filteredDevices.map((dev) =>
        this.telemetryQueryService.getDeviceContext(
          principal.workspaceId,
          dev.id,
        ),
      ),
    );

    const counts = {
      total: allDevices.length,
      online: allDevices.filter((d) => d.status === "ONLINE").length,
      degraded: allDevices.filter((d) => d.status === "DEGRADED").length,
      offline: allDevices.filter((d) => d.status === "OFFLINE").length,
      maintenance: allDevices.filter((d) => d.status === "MAINTENANCE").length,
      openIncidents: overview.counts.openIncidents,
      alertRules: overview.counts.alertRules,
    };

    return {
      kind: "fleet-status",
      workspace: {
        id: overview.workspace.id,
        name: overview.workspace.name,
        slug: overview.workspace.slug,
        role: principal.role,
      },
      counts,
      simulator: {
        running: simulator.running,
        intervalMs: simulator.intervalMs,
        tickCount: simulator.tickCount,
      },
      devices: contexts.map((ctx) => ({
        id: ctx.device.id,
        slug: ctx.device.slug,
        name: ctx.device.name,
        kind: ctx.device.kind,
        location: ctx.device.location,
        status: ctx.device.status,
        lastSeenAt: ctx.device.lastSeenAt,
        openIncidentsCount: openCountByDevice.get(ctx.device.id) ?? 0,
        latestMetrics: ctx.latestMetrics.map((m) => ({
          metric: m.metric,
          value: m.value,
          unit: m.unit,
        })),
      })),
      updatedAt: new Date().toISOString(),
    };
  }

  private async buildDeviceCardPayload(
    principal: McpPrincipal,
    device: DeviceDetail,
    options: { metric?: string; window?: TelemetryWindow; limit?: number } = {},
  ): Promise<DeviceCardWidgetPayload> {
    const window: TelemetryWindow = options.window ?? "6h";
    const [context, telemetry, recentCommands] = await Promise.all([
      this.telemetryQueryService.getDeviceContext(
        principal.workspaceId,
        device.id,
      ),
      this.telemetryQueryService.query(principal.workspaceId, {
        deviceId: device.id,
        metric: options.metric,
        window,
        limit: options.limit ?? 120,
      }),
      this.commandsService.listWorkspaceCommands(principal.workspaceId, {
        deviceId: device.id,
        limit: 10,
      }),
    ]);

    const activeIncidents = context.incidents.filter(
      (inc) => inc.status === "OPEN" || inc.status === "ACKNOWLEDGED",
    );

    return {
      kind: "device-card",
      workspace: {
        id: principal.workspaceId,
        name: principal.workspaceName,
        role: principal.role,
      },
      device: context.device,
      window,
      latestMetrics: context.latestMetrics,
      series: telemetry.series,
      alertRules: context.alertRules,
      activeIncidents,
      recentCommands,
      updatedAt: new Date().toISOString(),
    };
  }

  async executeToolForPrincipal(
    principal: McpPrincipal,
    toolName: string,
    rawArgs: Record<string, unknown> = {},
  ): Promise<CallToolResult> {
    try {
      switch (toolName) {
        case "get_workspace_overview": {
          const denied = this.assertRole(principal, "VIEWER");
          if (denied) return denied;
          const payload = await this.buildFleetPayload(principal);
          const textLines = [
            `Workspace: ${payload.workspace.name} (${payload.workspace.slug}) [role=${payload.workspace.role}]`,
            `Fleet: ${payload.counts.online} online, ${payload.counts.degraded} degraded, ${payload.counts.offline} offline (${payload.counts.total} total)`,
            `Active incidents: ${payload.counts.openIncidents} · Alert rules: ${payload.counts.alertRules}`,
            `Simulator: ${payload.simulator.running ? `RUNNING (${payload.simulator.intervalMs}ms)` : "STOPPED"}`,
          ];
          return {
            content: [{ type: "text", text: textLines.join("\n") }],
            structuredContent: payload as unknown as Record<string, unknown>,
          };
        }

        case "list_devices": {
          const denied = this.assertRole(principal, "VIEWER");
          if (denied) return denied;
          const input = McpListDevicesInputSchema.parse(rawArgs);
          const payload = await this.buildFleetPayload(principal, input);
          const lines =
            payload.devices.length === 0
              ? [`No devices matched in workspace '${payload.workspace.slug}'.`]
              : payload.devices.map((d) => {
                  const metrics = d.latestMetrics
                    .map((m) => `${m.metric}=${m.value}${m.unit ?? ""}`)
                    .join(", ");
                  return `- ${d.slug} (${d.status}, ${d.kind}${d.location ? `, ${d.location}` : ""}) [id=${d.id}]${metrics ? ` — ${metrics}` : ""}${d.openIncidentsCount > 0 ? ` [${d.openIncidentsCount} active alert(s)]` : ""}`;
                });
          return {
            content: [{ type: "text", text: lines.join("\n") }],
            structuredContent: payload as unknown as Record<string, unknown>,
          };
        }

        case "get_device_telemetry": {
          const denied = this.assertRole(principal, "VIEWER");
          if (denied) return denied;
          const input = McpDeviceTelemetryInputSchema.parse(rawArgs);
          const device = await this.resolveDevice(
            principal.workspaceId,
            input,
            true,
          );
          const payload = await this.buildDeviceCardPayload(principal, device, {
            metric: input.metric,
            window: input.window,
            limit: input.limit,
          });
          const summaryLines = [
            `Device: ${payload.device.name} (${payload.device.slug}) — ${payload.device.status} [window=${payload.window}]`,
            ...payload.series.map(
              (s) =>
                `- ${s.metric}: latest=${s.stats.latest}${s.unit ?? ""} (min=${s.stats.min}, avg=${s.stats.avg}, max=${s.stats.max}, n=${s.stats.count})`,
            ),
            payload.activeIncidents.length > 0
              ? `Active incidents (${payload.activeIncidents.length}): ${payload.activeIncidents.map((i) => `[${i.severity}/${i.status}] ${i.title} (id=${i.id})`).join("; ")}`
              : "Active incidents: none",
          ];
          return {
            content: [{ type: "text", text: summaryLines.join("\n") }],
            structuredContent: payload as unknown as Record<string, unknown>,
          };
        }

        case "get_device_context": {
          const denied = this.assertRole(principal, "VIEWER");
          if (denied) return denied;
          const input = McpDeviceContextInputSchema.parse(rawArgs);
          const device = await this.resolveDevice(
            principal.workspaceId,
            input,
            true,
          );
          const payload = await this.buildDeviceCardPayload(principal, device);
          return {
            content: [
              {
                type: "text",
                text: JSON.stringify(
                  {
                    device: payload.device,
                    latestMetrics: payload.latestMetrics,
                    alertRules: payload.alertRules,
                    activeIncidents: payload.activeIncidents,
                    recentCommands: payload.recentCommands,
                  },
                  null,
                  2,
                ),
              },
            ],
            structuredContent: payload as unknown as Record<string, unknown>,
          };
        }

        case "list_alert_rules": {
          const denied = this.assertRole(principal, "VIEWER");
          if (denied) return denied;
          const input = McpListAlertRulesInputSchema.parse(rawArgs);
          const rules = await this.alertsService.listRules(
            principal.workspaceId,
            input,
          );
          return {
            content: [{ type: "text", text: JSON.stringify(rules, null, 2) }],
            structuredContent: { rules },
          };
        }

        case "create_alert_rule": {
          const denied = this.assertRole(principal, "OPERATOR");
          if (denied) return denied;
          const input = McpCreateAlertRuleInputSchema.parse(rawArgs);
          let resolvedDeviceId = input.deviceId ?? null;
          if (!resolvedDeviceId && input.deviceSlug) {
            const dev = await this.resolveDevice(principal.workspaceId, {
              deviceSlug: input.deviceSlug,
            });
            resolvedDeviceId = dev.id;
          }
          const validated = CreateAlertRuleSchema.parse({
            name: input.name,
            deviceId: resolvedDeviceId,
            metric: input.metric,
            operator: input.operator,
            threshold: input.threshold,
            severity: input.severity,
            enabled: input.enabled,
          });
          const rule = await this.alertsService.createRule(
            principal.workspaceId,
            principal.userId,
            validated,
            "mcp",
          );
          return {
            content: [
              {
                type: "text",
                text: `Created alert rule '${rule.name}' (${rule.metric} ${rule.operator} ${rule.threshold}, ${rule.severity}, id=${rule.id}).`,
              },
            ],
            structuredContent: { rule },
          };
        }

        case "toggle_alert_rule": {
          const denied = this.assertRole(principal, "OPERATOR");
          if (denied) return denied;
          const input = McpToggleAlertRuleInputSchema.parse(rawArgs);
          const rule = await this.alertsService.updateRule(
            principal.workspaceId,
            input.ruleId,
            principal.userId,
            { enabled: input.enabled },
            "mcp",
          );
          return {
            content: [
              {
                type: "text",
                text: `Alert rule '${rule.name}' (${rule.id}) is now ${rule.enabled ? "enabled" : "disabled"}.`,
              },
            ],
            structuredContent: { rule },
          };
        }

        case "delete_alert_rule": {
          const denied = this.assertRole(principal, "OPERATOR");
          if (denied) return denied;
          const input = McpDeleteAlertRuleInputSchema.parse(rawArgs);
          await this.alertsService.deleteRule(
            principal.workspaceId,
            input.ruleId,
            principal.userId,
            "mcp",
          );
          return {
            content: [
              {
                type: "text",
                text: `Deleted alert rule '${input.ruleId}'.`,
              },
            ],
            structuredContent: { deleted: true, ruleId: input.ruleId },
          };
        }

        case "list_incidents": {
          const denied = this.assertRole(principal, "VIEWER");
          if (denied) return denied;
          const input = McpListIncidentsInputSchema.parse(rawArgs);
          let deviceId = input.deviceId;
          if (!deviceId && input.deviceSlug) {
            const dev = await this.resolveDevice(principal.workspaceId, {
              deviceSlug: input.deviceSlug,
            });
            deviceId = dev.id;
          }
          const incidents = await this.alertsService.listIncidents(
            principal.workspaceId,
            {
              status: input.status,
              severity: input.severity,
              deviceId,
              limit: input.limit,
            },
          );
          return {
            content: [
              { type: "text", text: JSON.stringify(incidents, null, 2) },
            ],
            structuredContent: { incidents },
          };
        }

        case "acknowledge_incident": {
          const denied = this.assertRole(principal, "OPERATOR");
          if (denied) return denied;
          const input = McpTransitionIncidentInputSchema.parse(rawArgs);
          const incident = await this.alertsService.acknowledgeIncident(
            principal.workspaceId,
            input.incidentId,
            principal.userId,
            { note: input.note },
            "mcp",
          );
          return {
            content: [
              {
                type: "text",
                text: `Acknowledged incident '${incident.title}' (${incident.id}). Status is now ${incident.status}.`,
              },
            ],
            structuredContent: { incident },
          };
        }

        case "resolve_incident": {
          const denied = this.assertRole(principal, "OPERATOR");
          if (denied) return denied;
          const input = McpTransitionIncidentInputSchema.parse(rawArgs);
          const incident = await this.alertsService.resolveIncident(
            principal.workspaceId,
            input.incidentId,
            principal.userId,
            { note: input.note },
            "mcp",
          );
          return {
            content: [
              {
                type: "text",
                text: `Resolved incident '${incident.title}' (${incident.id}). Status is now ${incident.status}.`,
              },
            ],
            structuredContent: { incident },
          };
        }

        case "list_commands": {
          const denied = this.assertRole(principal, "VIEWER");
          if (denied) return denied;
          const input = McpListCommandsInputSchema.parse(rawArgs);
          let deviceId = input.deviceId;
          if (!deviceId && input.deviceSlug) {
            const dev = await this.resolveDevice(principal.workspaceId, {
              deviceSlug: input.deviceSlug,
            });
            deviceId = dev.id;
          }
          const commands = await this.commandsService.listWorkspaceCommands(
            principal.workspaceId,
            { deviceId, status: input.status, limit: input.limit },
          );
          return {
            content: [{ type: "text", text: JSON.stringify(commands, null, 2) }],
            structuredContent: { commands },
          };
        }

        case "send_device_command": {
          const denied = this.assertRole(principal, "OPERATOR");
          if (denied) return denied;
          const input = McpSendDeviceCommandInputSchema.parse(rawArgs);
          const device = await this.resolveDevice(principal.workspaceId, input);
          const validatedCommand = CreateDeviceCommandSchema.parse({
            type: input.type,
            payload: input.payload,
          });
          const command = await this.commandsService.enqueueCommand(
            principal.workspaceId,
            device.id,
            principal.userId,
            validatedCommand,
            "mcp",
          );
          return {
            content: [
              {
                type: "text",
                text: `Queued ${command.type} command (${command.id}) for ${device.slug} with status ${command.status} (channel=mcp).`,
              },
            ],
            structuredContent: { command },
          };
        }

        case "get_simulator_status": {
          const denied = this.assertRole(principal, "VIEWER");
          if (denied) return denied;
          const status = this.simulatorService.getStatus(principal.workspaceId);
          return {
            content: [{ type: "text", text: JSON.stringify(status, null, 2) }],
            structuredContent: { simulator: status },
          };
        }

        case "toggle_simulator": {
          const denied = this.assertRole(principal, "OPERATOR");
          if (denied) return denied;
          const input = McpToggleSimulatorInputSchema.parse(rawArgs);
          const status =
            input.action === "start"
              ? await this.simulatorService.start(
                  principal.workspaceId,
                  principal.userId,
                  { intervalMs: input.intervalMs },
                  "mcp",
                )
              : await this.simulatorService.stop(
                  principal.workspaceId,
                  principal.userId,
                  "mcp",
                );
          const autoStopNote =
            status.running && status.autoStopAt
              ? `, auto-stops at ${status.autoStopAt}`
              : "";
          return {
            content: [
              {
                type: "text",
                text: `Telemetry simulator is now ${status.running ? "RUNNING" : "STOPPED"} (ticks=${status.tickCount}${autoStopNote}).`,
              },
            ],
            structuredContent: { simulator: status },
          };
        }

        case "trigger_simulator_scenario": {
          const denied = this.assertRole(principal, "OPERATOR");
          if (denied) return denied;
          const input = McpTriggerScenarioInputSchema.parse(rawArgs);
          const result = await this.simulatorService.triggerScenario(
            principal.workspaceId,
            principal.userId,
            input,
            "mcp",
          );
          return {
            content: [
              {
                type: "text",
                text: `Triggered simulator scenario '${input.scenario}' across ${result.ingestResults.length} device(s).`,
              },
            ],
            structuredContent: result as unknown as Record<string, unknown>,
          };
        }

        default:
          return toolError(`Unknown PulseGrid MCP tool: ${toolName}`);
      }
    } catch (err) {
      return toolError(formatErrorMessage(err));
    }
  }

  createServerForPrincipal(principal: McpPrincipal): McpServer {
    const server = new McpServer(
      {
        name: "pulsegrid-mcp",
        version: "0.1.0",
      },
      {
        capabilities: {
          tools: {},
          resources: {},
          prompts: {},
        },
      },
    );

    /* ---------- MCP App UI Resources (SEP-1865) ---------- */

    registerAppResource(
      server,
      "PulseGrid Fleet Status Card",
      MCP_UI_FLEET_STATUS_URI,
      {
        description:
          "Interactive fleet summary and simulator control widget styled with PulseGrid design tokens.",
        _meta: {
          ui: {
            prefersBorder: true,
            csp: STRICT_WIDGET_CSP,
          },
        },
      },
      async () => ({
        contents: [
          {
            uri: MCP_UI_FLEET_STATUS_URI,
            mimeType: RESOURCE_MIME_TYPE,
            text: this.widgetsService.getWidgetHtml("fleet-status"),
            _meta: {
              ui: {
                prefersBorder: true,
                csp: STRICT_WIDGET_CSP,
              },
            },
          },
        ],
      }),
    );

    registerAppResource(
      server,
      "PulseGrid Device Telemetry & Action Card",
      MCP_UI_DEVICE_CARD_URI,
      {
        description:
          "Interactive device telemetry trend chart, alert acknowledgement, and remote command dispatch widget.",
        _meta: {
          ui: {
            prefersBorder: true,
            csp: STRICT_WIDGET_CSP,
          },
        },
      },
      async () => ({
        contents: [
          {
            uri: MCP_UI_DEVICE_CARD_URI,
            mimeType: RESOURCE_MIME_TYPE,
            text: this.widgetsService.getWidgetHtml("device-card"),
            _meta: {
              ui: {
                prefersBorder: true,
                csp: STRICT_WIDGET_CSP,
              },
            },
          },
        ],
      }),
    );

    /* ---------- Interactive App-Enabled Tools ---------- */

    registerAppTool(
      server,
      "get_workspace_overview",
      {
        title: "Workspace Fleet Overview",
        description:
          "Summarize fleet health, device statuses, active alert counts, and simulator state with an interactive Fleet Status Card.",
        inputSchema: z.object({}),
        annotations: { readOnlyHint: true },
        _meta: {
          ui: { resourceUri: MCP_UI_FLEET_STATUS_URI },
          "com.google.antigravity/ui": {
            entrypoints: [
              { type: "aux_pane", title: "PulseGrid Fleet" },
            ],
          },
        },
      },
      async () =>
        this.executeToolForPrincipal(principal, "get_workspace_overview", {}),
    );

    registerAppTool(
      server,
      "list_devices",
      {
        title: "List Fleet Devices",
        description:
          "List workspace devices (optionally filtered by status or location) with latest readings and an interactive Fleet Status Card.",
        inputSchema: McpListDevicesInputSchema,
        annotations: { readOnlyHint: true },
        _meta: {
          ui: { resourceUri: MCP_UI_FLEET_STATUS_URI },
        },
      },
      async (args) =>
        this.executeToolForPrincipal(
          principal,
          "list_devices",
          args as Record<string, unknown>,
        ),
    );

    registerAppTool(
      server,
      "get_device_telemetry",
      {
        title: "Get Device Telemetry",
        description:
          "Inspect time-range telemetry series, alert thresholds, open incidents, and recent commands for a device with an interactive Device Card.",
        inputSchema: McpDeviceTelemetryInputSchema,
        annotations: { readOnlyHint: true },
        _meta: {
          ui: { resourceUri: MCP_UI_DEVICE_CARD_URI },
        },
      },
      async (args) =>
        this.executeToolForPrincipal(
          principal,
          "get_device_telemetry",
          args as Record<string, unknown>,
        ),
    );

    registerAppTool(
      server,
      "get_device_context",
      {
        title: "Get Device Context",
        description:
          "Retrieve device metadata, latest readings, applicable alert rules, and recent incidents with an interactive Device Card.",
        inputSchema: McpDeviceContextInputSchema,
        annotations: { readOnlyHint: true },
        _meta: {
          ui: { resourceUri: MCP_UI_DEVICE_CARD_URI },
        },
      },
      async (args) =>
        this.executeToolForPrincipal(
          principal,
          "get_device_context",
          args as Record<string, unknown>,
        ),
    );

    /* ---------- Headless Domain Tools (RBAC + Audit + SSE Parity) ---------- */

    server.registerTool(
      "list_alert_rules",
      {
        title: "List Alert Rules",
        description: "List threshold alert rules configured in this workspace.",
        inputSchema: McpListAlertRulesInputSchema,
        annotations: { readOnlyHint: true },
      },
      async (args) =>
        this.executeToolForPrincipal(
          principal,
          "list_alert_rules",
          args as Record<string, unknown>,
        ),
    );

    server.registerTool(
      "create_alert_rule",
      {
        title: "Create Alert Rule",
        description:
          "Create a workspace-wide or device-scoped threshold alert rule (requires OPERATOR role).",
        inputSchema: McpCreateAlertRuleInputSchema,
      },
      async (args) =>
        this.executeToolForPrincipal(
          principal,
          "create_alert_rule",
          args as Record<string, unknown>,
        ),
    );

    server.registerTool(
      "toggle_alert_rule",
      {
        title: "Toggle Alert Rule",
        description:
          "Enable or disable an existing threshold alert rule (requires OPERATOR role).",
        inputSchema: McpToggleAlertRuleInputSchema,
      },
      async (args) =>
        this.executeToolForPrincipal(
          principal,
          "toggle_alert_rule",
          args as Record<string, unknown>,
        ),
    );

    server.registerTool(
      "delete_alert_rule",
      {
        title: "Delete Alert Rule",
        description:
          "Delete a threshold alert rule from this workspace (requires OPERATOR role).",
        inputSchema: McpDeleteAlertRuleInputSchema,
        annotations: { destructiveHint: true },
      },
      async (args) =>
        this.executeToolForPrincipal(
          principal,
          "delete_alert_rule",
          args as Record<string, unknown>,
        ),
    );

    server.registerTool(
      "list_incidents",
      {
        title: "List Incidents",
        description:
          "List incidents filtered by status (OPEN, ACKNOWLEDGED, RESOLVED, ACTIVE), severity, or device.",
        inputSchema: McpListIncidentsInputSchema,
        annotations: { readOnlyHint: true },
      },
      async (args) =>
        this.executeToolForPrincipal(
          principal,
          "list_incidents",
          args as Record<string, unknown>,
        ),
    );

    server.registerTool(
      "acknowledge_incident",
      {
        title: "Acknowledge Incident",
        description:
          "Transition an OPEN incident to ACKNOWLEDGED with audit logging (requires OPERATOR role).",
        inputSchema: McpTransitionIncidentInputSchema,
      },
      async (args) =>
        this.executeToolForPrincipal(
          principal,
          "acknowledge_incident",
          args as Record<string, unknown>,
        ),
    );

    server.registerTool(
      "resolve_incident",
      {
        title: "Resolve Incident",
        description:
          "Transition an OPEN or ACKNOWLEDGED incident to RESOLVED (requires OPERATOR role).",
        inputSchema: McpTransitionIncidentInputSchema,
      },
      async (args) =>
        this.executeToolForPrincipal(
          principal,
          "resolve_incident",
          args as Record<string, unknown>,
        ),
    );

    server.registerTool(
      "list_commands",
      {
        title: "List Device Commands",
        description: "Inspect remote device command history and queue statuses.",
        inputSchema: McpListCommandsInputSchema,
        annotations: { readOnlyHint: true },
      },
      async (args) =>
        this.executeToolForPrincipal(
          principal,
          "list_commands",
          args as Record<string, unknown>,
        ),
    );

    server.registerTool(
      "send_device_command",
      {
        title: "Send Device Command",
        description:
          "Queue a remote device command (REBOOT, SET_INTERVAL, PING, SET_LED, SYNC_CONFIG; requires OPERATOR role).",
        inputSchema: McpSendDeviceCommandInputSchema,
      },
      async (args) =>
        this.executeToolForPrincipal(
          principal,
          "send_device_command",
          args as Record<string, unknown>,
        ),
    );

    server.registerTool(
      "get_simulator_status",
      {
        title: "Get Simulator Status",
        description:
          "Check workspace telemetry simulator status and active fault scenarios.",
        inputSchema: z.object({}),
        annotations: { readOnlyHint: true },
      },
      async () =>
        this.executeToolForPrincipal(principal, "get_simulator_status", {}),
    );

    server.registerTool(
      "toggle_simulator",
      {
        title: "Start or Stop Simulator",
        description:
          "Start or stop the server-side telemetry simulator (requires OPERATOR role).",
        inputSchema: McpToggleSimulatorInputSchema,
      },
      async (args) =>
        this.executeToolForPrincipal(
          principal,
          "toggle_simulator",
          args as Record<string, unknown>,
        ),
    );

    server.registerTool(
      "trigger_simulator_scenario",
      {
        title: "Trigger Simulator Scenario",
        description:
          "Trigger a simulated fault or recovery scenario (requires OPERATOR role).",
        inputSchema: McpTriggerScenarioInputSchema,
      },
      async (args) =>
        this.executeToolForPrincipal(
          principal,
          "trigger_simulator_scenario",
          args as Record<string, unknown>,
        ),
    );

    /* ---------- Read-Only Context Resources ---------- */

    server.registerResource(
      "workspace-overview",
      "pulsegrid://workspace/overview",
      {
        title: "Workspace Overview",
        description:
          "Read-only JSON overview of workspace device counts, active incidents, and simulator status.",
        mimeType: "application/json",
      },
      async (uri) => {
        const overview = await this.workspacesService.getOverview(
          principal.workspaceId,
          principal.role,
        );
        const simulator = this.simulatorService.getStatus(principal.workspaceId);
        return {
          contents: [
            {
              uri: uri.href,
              mimeType: "application/json",
              text: JSON.stringify({ overview, simulator }, null, 2),
            },
          ],
        };
      },
    );

    server.registerResource(
      "open-incidents",
      "pulsegrid://incidents/open",
      {
        title: "Open Incidents",
        description:
          "Read-only JSON list of all OPEN and ACKNOWLEDGED incidents in this workspace.",
        mimeType: "application/json",
      },
      async (uri) => {
        const incidents = await this.alertsService.listIncidents(
          principal.workspaceId,
          { status: "ACTIVE", limit: 100 },
        );
        return {
          contents: [
            {
              uri: uri.href,
              mimeType: "application/json",
              text: JSON.stringify({ incidents }, null, 2),
            },
          ],
        };
      },
    );

    server.registerResource(
      "device-summary",
      new ResourceTemplate("pulsegrid://devices/{deviceId}/summary", {
        list: async () => {
          const devices = await this.devicesService.list(principal.workspaceId);
          return {
            resources: devices.map((d) => ({
              uri: `pulsegrid://devices/${d.id}/summary`,
              name: `${d.slug} summary`,
              description: `${d.name} (${d.kind}, ${d.status})`,
              mimeType: "application/json",
            })),
          };
        },
      }),
      {
        title: "Device Summary",
        description:
          "Read-only JSON context for a device including latest metrics, alert rules, and recent incidents.",
        mimeType: "application/json",
      },
      async (uri, variables) => {
        const rawId = variables.deviceId;
        const deviceId = Array.isArray(rawId) ? rawId[0] : rawId;
        if (!deviceId) {
          throw new NotFoundException("Missing deviceId URI variable");
        }
        const context = await this.telemetryQueryService.getDeviceContext(
          principal.workspaceId,
          deviceId,
        );
        return {
          contents: [
            {
              uri: uri.href,
              mimeType: "application/json",
              text: JSON.stringify(context, null, 2),
            },
          ],
        };
      },
    );

    /* ---------- Reusable Prompts ---------- */

    server.registerPrompt(
      "triage_active_alerts",
      {
        title: "Triage Active Alerts",
        description:
          "Inspect active incidents, correlate with device telemetry, and propose remediation actions.",
      },
      () => ({
        messages: [
          {
            role: "user" as const,
            content: {
              type: "text" as const,
              text: `Triage all active alerts in PulseGrid workspace '${principal.workspaceName}' (${principal.workspaceSlug}):\n1. Call list_incidents with status='ACTIVE'.\n2. For each affected device, call get_device_telemetry to verify whether the breach is ongoing.\n3. Summarize root cause and ask before acknowledging incidents or dispatching commands like REBOOT.`,
            },
          },
        ],
      }),
    );

    server.registerPrompt(
      "diagnose_device",
      {
        title: "Diagnose Device Health",
        description:
          "Run a focused diagnostic check on a single PulseGrid device.",
        argsSchema: z.object({
          deviceSlug: z
            .string()
            .trim()
            .min(1)
            .describe("Device slug to diagnose, e.g. 'esp32-lab-02'."),
        }),
      },
      ({ deviceSlug }) => ({
        messages: [
          {
            role: "user" as const,
            content: {
              type: "text" as const,
              text: `Diagnose PulseGrid device '${deviceSlug}' in workspace '${principal.workspaceName}':\n1. Call get_device_telemetry with deviceSlug='${deviceSlug}' and window='6h'.\n2. Call list_commands with deviceSlug='${deviceSlug}'.\n3. Highlight any metric approaching or breaching alert rule thresholds and recommend next steps.`,
            },
          },
        ],
      }),
    );

    return server;
  }
}
