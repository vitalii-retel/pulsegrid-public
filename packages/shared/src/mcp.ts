import { z } from "zod";
import {
  AlertSeveritySchema,
  CommandStatusSchema,
  DeviceStatusSchema,
  WorkspaceRoleSchema,
  type WorkspaceRole,
} from "./domain.js";
import {
  AlertOperatorSchema,
  DeviceDetailSchema,
  WORKSPACE_ROLE_RANK,
} from "./auth.js";
import {
  AlertRuleSummarySchema,
  IncidentSummarySchema,
  SimulatorScenarioSchema,
  TelemetryPointDtoSchema,
  TelemetrySeriesSchema,
  TelemetryWindowSchema,
} from "./telemetry.js";
import {
  DeviceCommandDetailSchema,
  DeviceCommandTypeSchema,
  IncidentFilterStatusSchema,
} from "./alerts-commands.js";

export const MCP_ACCESS_TOKEN_PREFIX = "pg_mcp_" as const;

export const MCP_UI_FLEET_STATUS_URI =
  "ui://pulsegrid/fleet-status.html" as const;
export const MCP_UI_DEVICE_CARD_URI =
  "ui://pulsegrid/device-card.html" as const;
export const MCP_APP_MIME_TYPE = "text/html;profile=mcp-app" as const;

export function minWorkspaceRole(
  a: WorkspaceRole,
  b: WorkspaceRole,
): WorkspaceRole {
  return WORKSPACE_ROLE_RANK[a] <= WORKSPACE_ROLE_RANK[b] ? a : b;
}

/* ---------- MCP Personal Access Tokens (PAT) ---------- */

export const CreateMcpAccessTokenSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Token name is required")
    .max(80, "Token name must be at most 80 characters"),
  roleScope: WorkspaceRoleSchema.optional().default("OPERATOR"),
  expiresInDays: z.number().int().min(1).max(365).optional().default(30),
});
export type CreateMcpAccessTokenInput = z.input<
  typeof CreateMcpAccessTokenSchema
>;
export type CreateMcpAccessTokenParsed = z.output<
  typeof CreateMcpAccessTokenSchema
>;

export const McpAccessTokenMetadataSchema = z.object({
  id: z.string().min(1),
  workspaceId: z.string().min(1),
  userId: z.string().min(1),
  userName: z.string().min(1).optional(),
  userEmail: z.string().email().optional(),
  name: z.string().min(1),
  tokenPrefix: z.string().startsWith(MCP_ACCESS_TOKEN_PREFIX),
  roleScope: WorkspaceRoleSchema,
  effectiveRole: WorkspaceRoleSchema.optional(),
  lastUsedAt: z.iso.datetime().nullable(),
  expiresAt: z.iso.datetime().nullable(),
  revokedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});
export type McpAccessTokenMetadata = z.infer<
  typeof McpAccessTokenMetadataSchema
>;

export const McpAccessTokenCreatedSchema = z.object({
  token: McpAccessTokenMetadataSchema,
  plaintextToken: z.string().startsWith(MCP_ACCESS_TOKEN_PREFIX),
});
export type McpAccessTokenCreated = z.infer<typeof McpAccessTokenCreatedSchema>;

/* ---------- MCP Tool Input Schemas (Shared Single Source of Truth) ---------- */

export const McpListDevicesInputSchema = z.object({
  status: DeviceStatusSchema.optional().describe(
    "Filter devices by operational status (ONLINE, DEGRADED, OFFLINE, MAINTENANCE).",
  ),
  location: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .optional()
    .describe("Filter devices by zone or physical location (case-insensitive)."),
});
export type McpListDevicesInput = z.infer<typeof McpListDevicesInputSchema>;

export const McpDeviceTelemetryInputSchema = z.object({
  deviceId: z
    .string()
    .trim()
    .min(1)
    .optional()
    .describe("Device ID to inspect (provide either deviceId or deviceSlug)."),
  deviceSlug: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .optional()
    .describe(
      "Device slug to inspect, e.g. 'esp32-lab-02' (provide either deviceId or deviceSlug).",
    ),
  metric: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .optional()
    .describe("Optional metric filter such as 'temperature_c' or 'rssi_dbm'."),
  window: TelemetryWindowSchema.optional()
    .default("6h")
    .describe("Lookback time window: 15m, 1h, 6h, 24h, or 7d."),
  limit: z
    .number()
    .int()
    .min(10)
    .max(500)
    .optional()
    .default(120)
    .describe("Maximum number of plotted telemetry points returned."),
});
export type McpDeviceTelemetryInput = z.infer<
  typeof McpDeviceTelemetryInputSchema
>;

export const McpDeviceContextInputSchema = z.object({
  deviceId: z
    .string()
    .trim()
    .min(1)
    .optional()
    .describe("Device ID (provide either deviceId or deviceSlug)."),
  deviceSlug: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .optional()
    .describe("Device slug such as 'esp32-lab-02'."),
});
export type McpDeviceContextInput = z.infer<typeof McpDeviceContextInputSchema>;

export const McpListAlertRulesInputSchema = z.object({
  deviceId: z
    .string()
    .trim()
    .min(1)
    .optional()
    .describe("Optional device ID filter."),
  enabled: z
    .boolean()
    .optional()
    .describe("Filter by whether the rule is enabled."),
});
export type McpListAlertRulesInput = z.infer<
  typeof McpListAlertRulesInputSchema
>;

export const McpCreateAlertRuleInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .describe("Human-readable alert rule name."),
  deviceId: z
    .string()
    .trim()
    .min(1)
    .nullable()
    .optional()
    .describe("Optional target device ID; omit for a workspace-wide rule."),
  deviceSlug: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .optional()
    .describe("Optional target device slug if deviceId is not known."),
  metric: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .describe("Metric name to monitor, e.g. 'temperature_c'."),
  operator: AlertOperatorSchema.describe("Comparison operator: GT, GTE, LT, LTE."),
  threshold: z.number().finite().describe("Numeric threshold value."),
  severity: AlertSeveritySchema.optional()
    .default("WARNING")
    .describe("Alert severity: INFO, WARNING, or CRITICAL."),
  enabled: z
    .boolean()
    .optional()
    .default(true)
    .describe("Whether the alert rule starts enabled."),
});
export type McpCreateAlertRuleInput = z.infer<
  typeof McpCreateAlertRuleInputSchema
>;

export const McpToggleAlertRuleInputSchema = z.object({
  ruleId: z.string().trim().min(1).describe("ID of the alert rule to toggle."),
  enabled: z.boolean().describe("Set true to enable or false to disable."),
});
export type McpToggleAlertRuleInput = z.infer<
  typeof McpToggleAlertRuleInputSchema
>;

export const McpDeleteAlertRuleInputSchema = z.object({
  ruleId: z.string().trim().min(1).describe("ID of the alert rule to delete."),
});
export type McpDeleteAlertRuleInput = z.infer<
  typeof McpDeleteAlertRuleInputSchema
>;

export const McpListIncidentsInputSchema = z.object({
  status: IncidentFilterStatusSchema.optional().describe(
    "Filter by status: OPEN, ACKNOWLEDGED, RESOLVED, or ACTIVE (OPEN + ACKNOWLEDGED).",
  ),
  severity: AlertSeveritySchema.optional().describe(
    "Filter by severity: INFO, WARNING, or CRITICAL.",
  ),
  deviceId: z
    .string()
    .trim()
    .min(1)
    .optional()
    .describe("Filter by device ID."),
  deviceSlug: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .optional()
    .describe("Filter by device slug."),
  limit: z
    .number()
    .int()
    .min(1)
    .max(100)
    .optional()
    .default(25)
    .describe("Maximum number of incidents to return."),
});
export type McpListIncidentsInput = z.infer<typeof McpListIncidentsInputSchema>;

export const McpTransitionIncidentInputSchema = z.object({
  incidentId: z.string().trim().min(1).describe("Incident ID to transition."),
  note: z
    .string()
    .trim()
    .max(300)
    .optional()
    .describe("Optional operator note recorded in the immutable audit trail."),
});
export type McpTransitionIncidentInput = z.infer<
  typeof McpTransitionIncidentInputSchema
>;

export const McpListCommandsInputSchema = z.object({
  deviceId: z
    .string()
    .trim()
    .min(1)
    .optional()
    .describe("Optional device ID filter."),
  deviceSlug: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .optional()
    .describe("Optional device slug filter."),
  status: CommandStatusSchema.optional().describe(
    "Filter by command status: QUEUED, ACKED, EXECUTED, or FAILED.",
  ),
  limit: z
    .number()
    .int()
    .min(1)
    .max(100)
    .optional()
    .default(25)
    .describe("Maximum number of commands to return."),
});
export type McpListCommandsInput = z.infer<typeof McpListCommandsInputSchema>;

export const McpSendDeviceCommandInputSchema = z.object({
  deviceId: z
    .string()
    .trim()
    .min(1)
    .optional()
    .describe("Target device ID (provide deviceId or deviceSlug)."),
  deviceSlug: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .optional()
    .describe("Target device slug such as 'esp32-lab-02'."),
  type: DeviceCommandTypeSchema.describe(
    "Command type: REBOOT, SET_INTERVAL, PING, SET_LED, or SYNC_CONFIG.",
  ),
  payload: z
    .record(z.string(), z.unknown())
    .optional()
    .describe(
      "Optional command payload (e.g. { intervalSeconds: 10 } for SET_INTERVAL, { state: 'BLINK' } for SET_LED).",
    ),
});
export type McpSendDeviceCommandInput = z.infer<
  typeof McpSendDeviceCommandInputSchema
>;

export const McpToggleSimulatorInputSchema = z.object({
  action: z
    .enum(["start", "stop"])
    .describe("Start or stop the workspace telemetry simulator."),
  intervalMs: z
    .number()
    .int()
    .min(500)
    .max(60_000)
    .optional()
    .describe("Tick interval in milliseconds when starting (500–60000)."),
});
export type McpToggleSimulatorInput = z.infer<
  typeof McpToggleSimulatorInputSchema
>;

export const McpTriggerScenarioInputSchema = z.object({
  scenario: SimulatorScenarioSchema.describe(
    "Fault or recovery scenario: thermal_spike, signal_drop, voltage_sag, latency_spike, or recovery.",
  ),
  deviceId: z.string().trim().min(1).optional(),
  deviceSlug: z.string().trim().min(1).max(64).optional(),
  durationTicks: z.number().int().min(1).max(30).optional(),
});
export type McpTriggerScenarioInput = z.infer<
  typeof McpTriggerScenarioInputSchema
>;

/* ---------- MCP App Widget Structured Payloads ---------- */

export const FleetDeviceWidgetItemSchema = z.object({
  id: z.string().min(1),
  slug: z.string().min(1),
  name: z.string().min(1),
  kind: z.string().min(1),
  location: z.string().nullable(),
  status: DeviceStatusSchema,
  lastSeenAt: z.iso.datetime().nullable(),
  openIncidentsCount: z.number().int().nonnegative(),
  latestMetrics: z.array(
    z.object({
      metric: z.string().min(1),
      value: z.number(),
      unit: z.string().nullable(),
    }),
  ),
});
export type FleetDeviceWidgetItem = z.infer<typeof FleetDeviceWidgetItemSchema>;

export const FleetStatusWidgetPayloadSchema = z.object({
  kind: z.literal("fleet-status"),
  workspace: z.object({
    id: z.string().min(1),
    name: z.string().min(1),
    slug: z.string().min(1),
    role: WorkspaceRoleSchema,
  }),
  counts: z.object({
    total: z.number().int().nonnegative(),
    online: z.number().int().nonnegative(),
    degraded: z.number().int().nonnegative(),
    offline: z.number().int().nonnegative(),
    maintenance: z.number().int().nonnegative(),
    openIncidents: z.number().int().nonnegative(),
    alertRules: z.number().int().nonnegative(),
  }),
  simulator: z.object({
    running: z.boolean(),
    intervalMs: z.number().int().positive(),
    tickCount: z.number().int().nonnegative(),
  }),
  devices: z.array(FleetDeviceWidgetItemSchema),
  updatedAt: z.iso.datetime(),
});
export type FleetStatusWidgetPayload = z.infer<
  typeof FleetStatusWidgetPayloadSchema
>;

export const DeviceCardWidgetPayloadSchema = z.object({
  kind: z.literal("device-card"),
  workspace: z.object({
    id: z.string().min(1),
    name: z.string().min(1),
    role: WorkspaceRoleSchema,
  }),
  device: DeviceDetailSchema,
  window: TelemetryWindowSchema,
  latestMetrics: z.array(TelemetryPointDtoSchema),
  series: z.array(TelemetrySeriesSchema),
  alertRules: z.array(AlertRuleSummarySchema),
  activeIncidents: z.array(IncidentSummarySchema),
  recentCommands: z.array(DeviceCommandDetailSchema),
  updatedAt: z.iso.datetime(),
});
export type DeviceCardWidgetPayload = z.infer<
  typeof DeviceCardWidgetPayloadSchema
>;

/* ---------- MCP Setup / Catalog API DTOs ---------- */

export const McpToolDescriptorSchema = z.object({
  name: z.string().min(1),
  title: z.string().min(1),
  description: z.string().min(1),
  requiredRole: WorkspaceRoleSchema,
  mutating: z.boolean(),
  uiResourceUri: z.string().nullable(),
});
export type McpToolDescriptor = z.infer<typeof McpToolDescriptorSchema>;

export const McpResourceDescriptorSchema = z.object({
  uri: z.string().min(1),
  name: z.string().min(1),
  description: z.string().min(1),
  mimeType: z.string().min(1),
  requiredRole: WorkspaceRoleSchema,
});
export type McpResourceDescriptor = z.infer<typeof McpResourceDescriptorSchema>;

export const McpPromptDescriptorSchema = z.object({
  name: z.string().min(1),
  title: z.string().min(1),
  description: z.string().min(1),
});
export type McpPromptDescriptor = z.infer<typeof McpPromptDescriptorSchema>;

export const McpWidgetDescriptorSchema = z.object({
  id: z.enum(["fleet-status", "device-card"]),
  uri: z.string().min(1),
  name: z.string().min(1),
  description: z.string().min(1),
  defaultTool: z.string().min(1),
  mimeType: z.string().min(1),
});
export type McpWidgetDescriptor = z.infer<typeof McpWidgetDescriptorSchema>;

export const McpCatalogResponseSchema = z.object({
  endpointPath: z.string().min(1),
  protocol: z.string().min(1),
  authScheme: z.string().min(1),
  workspaceId: z.string().min(1),
  workspaceName: z.string().min(1),
  workspaceSlug: z.string().min(1),
  userRole: WorkspaceRoleSchema,
  tools: z.array(McpToolDescriptorSchema),
  resources: z.array(McpResourceDescriptorSchema),
  prompts: z.array(McpPromptDescriptorSchema),
  widgets: z.array(McpWidgetDescriptorSchema),
});
export type McpCatalogResponse = z.infer<typeof McpCatalogResponseSchema>;

/* ---------- MCP OAuth 2.1 Contracts ---------- */

export const MCP_OAUTH_SCOPES = [
  "mcp:viewer",
  "mcp:operator",
  "mcp:owner",
] as const;
export type McpOAuthScope = (typeof MCP_OAUTH_SCOPES)[number];

export const McpOAuthAuthorizeContextResponseSchema = z.object({
  clientId: z.string().min(1),
  clientName: z.string().min(1),
  redirectUri: z.string().url(),
  redirectHost: z.string().min(1),
  scope: z.string().min(1),
  requestedRoleScope: WorkspaceRoleSchema,
  state: z.string().nullable(),
  resource: z.string().nullable(),
  issuer: z.string().url(),
});
export type McpOAuthAuthorizeContextResponse = z.infer<
  typeof McpOAuthAuthorizeContextResponseSchema
>;

export const McpOAuthApproveInputSchema = z.object({
  clientId: z.string().trim().min(1),
  redirectUri: z.string().trim().url(),
  codeChallenge: z.string().trim().min(43).max(128),
  codeChallengeMethod: z.literal("S256"),
  workspaceId: z.string().trim().min(1),
  roleScope: WorkspaceRoleSchema,
  state: z.string().max(512).optional(),
  scope: z.string().max(256).optional(),
  resource: z.string().max(512).optional(),
});
export type McpOAuthApproveInput = z.infer<typeof McpOAuthApproveInputSchema>;

export const McpOAuthApproveResponseSchema = z.object({
  redirectUrl: z.string().url(),
});
export type McpOAuthApproveResponse = z.infer<
  typeof McpOAuthApproveResponseSchema
>;
