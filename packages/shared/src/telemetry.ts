import { z } from "zod";
import {
  AlertSeveritySchema,
  CommandStatusSchema,
  DeviceStatusSchema,
  IncidentStatusSchema,
  TelemetryBatchSchema,
  TelemetryReadingSchema,
  type TelemetryReading,
} from "./domain.js";
import {
  AlertOperatorSchema,
  AuditChannelSchema,
  DeviceDetailSchema,
} from "./auth.js";

export const TelemetryWindowSchema = z.enum(["15m", "1h", "6h", "24h", "7d"]);
export type TelemetryWindow = z.infer<typeof TelemetryWindowSchema>;

export const TELEMETRY_WINDOW_MS: Record<TelemetryWindow, number> = {
  "15m": 15 * 60 * 1000,
  "1h": 60 * 60 * 1000,
  "6h": 6 * 60 * 60 * 1000,
  "24h": 24 * 60 * 60 * 1000,
  "7d": 7 * 24 * 60 * 60 * 1000,
};

export const TelemetrySourceSchema = z.enum(["device", "simulator", "mqtt"]);
export type TelemetrySource = z.infer<typeof TelemetrySourceSchema>;

export const TelemetryMetricsMapSchema = z.object({
  metrics: z
    .record(z.string().min(1).max(64), z.number().finite())
    .refine((map) => Object.keys(map).length > 0, {
      message: "At least one metric reading is required",
    })
    .refine((map) => Object.keys(map).length <= 200, {
      message: "At most 200 metrics per payload",
    }),
  units: z.record(z.string().min(1).max(64), z.string().max(16)).optional(),
  recordedAt: z.iso.datetime().optional(),
});
export type TelemetryMetricsMap = z.infer<typeof TelemetryMetricsMapSchema>;

export const TelemetryIngestPayloadSchema = z.union([
  TelemetryBatchSchema,
  TelemetryMetricsMapSchema,
]);
export type TelemetryIngestPayload = z.infer<
  typeof TelemetryIngestPayloadSchema
>;

export function normalizeTelemetryIngestPayload(
  payload: TelemetryIngestPayload,
): TelemetryReading[] {
  if ("readings" in payload) {
    return payload.readings;
  }
  return Object.entries(payload.metrics).map(([metric, value]) => ({
    metric,
    value,
    unit: payload.units?.[metric],
    recordedAt: payload.recordedAt,
  }));
}

export const PendingDeviceCommandSchema = z.object({
  id: z.string().min(1),
  type: z.string().min(1),
  payload: z.record(z.string(), z.unknown()).nullable(),
  status: CommandStatusSchema,
  createdAt: z.iso.datetime(),
  deviceSlug: z.string().min(1).optional(),
  deviceName: z.string().min(1).optional(),
  channel: AuditChannelSchema.optional(),
  ackedAt: z.iso.datetime().nullable().optional(),
  completedAt: z.iso.datetime().nullable().optional(),
  result: z.record(z.string(), z.unknown()).nullable().optional(),
  errorMessage: z.string().nullable().optional(),
  updatedAt: z.iso.datetime().optional(),
});
export type PendingDeviceCommand = z.infer<typeof PendingDeviceCommandSchema>;

export const IncidentSummarySchema = z.object({
  id: z.string().min(1),
  workspaceId: z.string().min(1),
  deviceId: z.string().min(1),
  deviceSlug: z.string().min(1).optional(),
  deviceName: z.string().min(1).optional(),
  alertRuleId: z.string().nullable(),
  status: IncidentStatusSchema,
  severity: AlertSeveritySchema,
  title: z.string().min(1),
  observedValue: z.number(),
  openedAt: z.iso.datetime(),
  acknowledgedAt: z.iso.datetime().nullable(),
  resolvedAt: z.iso.datetime().nullable(),
});
export type IncidentSummary = z.infer<typeof IncidentSummarySchema>;

export const AlertRuleSummarySchema = z.object({
  id: z.string().min(1),
  workspaceId: z.string().min(1),
  deviceId: z.string().nullable(),
  deviceSlug: z.string().min(1).nullable().optional(),
  deviceName: z.string().min(1).nullable().optional(),
  name: z.string().min(1),
  metric: z.string().min(1),
  operator: AlertOperatorSchema,
  threshold: z.number(),
  severity: AlertSeveritySchema,
  enabled: z.boolean(),
  createdAt: z.iso.datetime().optional(),
  updatedAt: z.iso.datetime().optional(),
});
export type AlertRuleSummary = z.infer<typeof AlertRuleSummarySchema>;

export const TelemetryIngestResponseSchema = z.object({
  deviceId: z.string().min(1),
  workspaceId: z.string().min(1),
  accepted: z.number().int().nonnegative(),
  deviceStatus: DeviceStatusSchema,
  lastSeenAt: z.iso.datetime(),
  triggeredIncidents: z.array(IncidentSummarySchema),
  pendingCommands: z.array(PendingDeviceCommandSchema),
});
export type TelemetryIngestResponse = z.infer<
  typeof TelemetryIngestResponseSchema
>;

export const TelemetryQuerySchema = z.object({
  window: TelemetryWindowSchema.optional(),
  from: z.iso.datetime().optional(),
  to: z.iso.datetime().optional(),
  deviceId: z.string().trim().min(1).optional(),
  location: z.string().trim().min(1).max(80).optional(),
  metric: z.string().trim().min(1).max(64).optional(),
  limit: z.coerce.number().int().min(1).max(2000).optional(),
});
export type TelemetryQueryInput = z.infer<typeof TelemetryQuerySchema>;

export const TelemetryPointDtoSchema = z.object({
  id: z.string().min(1),
  workspaceId: z.string().min(1),
  deviceId: z.string().min(1),
  deviceSlug: z.string().min(1),
  deviceName: z.string().min(1),
  location: z.string().nullable(),
  metric: z.string().min(1),
  value: z.number(),
  unit: z.string().nullable(),
  recordedAt: z.iso.datetime(),
});
export type TelemetryPointDto = z.infer<typeof TelemetryPointDtoSchema>;

export const TelemetryMetricSummarySchema = z.object({
  metric: z.string().min(1),
  unit: z.string().nullable(),
  count: z.number().int().nonnegative(),
  min: z.number(),
  max: z.number(),
  avg: z.number(),
  latest: z.number(),
  latestAt: z.iso.datetime(),
});
export type TelemetryMetricSummary = z.infer<
  typeof TelemetryMetricSummarySchema
>;

export const TelemetrySeriesSchema = z.object({
  deviceId: z.string().min(1),
  deviceSlug: z.string().min(1),
  deviceName: z.string().min(1),
  location: z.string().nullable(),
  metric: z.string().min(1),
  unit: z.string().nullable(),
  stats: TelemetryMetricSummarySchema,
  points: z.array(TelemetryPointDtoSchema),
});
export type TelemetrySeries = z.infer<typeof TelemetrySeriesSchema>;

export const TelemetryQueryResponseSchema = z.object({
  workspaceId: z.string().min(1),
  window: TelemetryWindowSchema.nullable(),
  from: z.iso.datetime(),
  to: z.iso.datetime(),
  points: z.array(TelemetryPointDtoSchema),
  series: z.array(TelemetrySeriesSchema),
  summary: z.array(TelemetryMetricSummarySchema),
});
export type TelemetryQueryResponse = z.infer<
  typeof TelemetryQueryResponseSchema
>;

export const DeviceContextResponseSchema = z.object({
  device: DeviceDetailSchema,
  alertRules: z.array(AlertRuleSummarySchema),
  incidents: z.array(IncidentSummarySchema),
  latestMetrics: z.array(TelemetryPointDtoSchema),
});
export type DeviceContextResponse = z.infer<typeof DeviceContextResponseSchema>;

export const SimulatorScenarioSchema = z.enum([
  "thermal_spike",
  "signal_drop",
  "voltage_sag",
  "latency_spike",
  "recovery",
]);
export type SimulatorScenario = z.infer<typeof SimulatorScenarioSchema>;

export const SimulatorStartSchema = z.object({
  intervalMs: z.number().int().min(500).max(60_000).optional(),
});
export type SimulatorStartInput = z.infer<typeof SimulatorStartSchema>;

export const SimulatorScenarioTriggerSchema = z.object({
  scenario: SimulatorScenarioSchema,
  deviceId: z.string().trim().min(1).optional(),
  deviceSlug: z.string().trim().min(1).optional(),
  durationTicks: z.number().int().min(1).max(30).optional(),
});
export type SimulatorScenarioTriggerInput = z.infer<
  typeof SimulatorScenarioTriggerSchema
>;

export const SimulatorActiveScenarioSchema = z.object({
  scenario: SimulatorScenarioSchema,
  deviceId: z.string().min(1),
  deviceSlug: z.string().min(1),
  remainingTicks: z.number().int().nonnegative(),
  startedAt: z.iso.datetime(),
});
export type SimulatorActiveScenario = z.infer<
  typeof SimulatorActiveScenarioSchema
>;

export const SimulatorStatusSchema = z.object({
  workspaceId: z.string().min(1),
  running: z.boolean(),
  intervalMs: z.number().int().positive(),
  tickCount: z.number().int().nonnegative(),
  lastTickAt: z.iso.datetime().nullable(),
  autoStopAt: z.iso.datetime().nullable().optional(),
  activeScenarios: z.array(SimulatorActiveScenarioSchema),
});
export type SimulatorStatus = z.infer<typeof SimulatorStatusSchema>;

export const SimulatorScenarioResultSchema = z.object({
  status: SimulatorStatusSchema,
  ingestResults: z.array(TelemetryIngestResponseSchema),
});
export type SimulatorScenarioResult = z.infer<
  typeof SimulatorScenarioResultSchema
>;

export const StreamQuerySchema = z.object({
  workspaceId: z.string().trim().min(1, "workspaceId query parameter is required"),
});
export type StreamQueryInput = z.infer<typeof StreamQuerySchema>;

export const WorkspaceStreamEventSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("connected"),
    workspaceId: z.string().min(1),
    timestamp: z.iso.datetime(),
  }),
  z.object({
    type: z.literal("heartbeat"),
    workspaceId: z.string().min(1),
    timestamp: z.iso.datetime(),
  }),
  z.object({
    type: z.literal("telemetry.ingested"),
    workspaceId: z.string().min(1),
    deviceId: z.string().min(1),
    deviceSlug: z.string().min(1),
    deviceName: z.string().min(1),
    deviceStatus: DeviceStatusSchema,
    lastSeenAt: z.iso.datetime(),
    source: TelemetrySourceSchema,
    points: z.array(TelemetryPointDtoSchema),
  }),
  z.object({
    type: z.literal("incident.updated"),
    workspaceId: z.string().min(1),
    action: z.enum(["opened", "updated", "acknowledged", "resolved"]),
    incident: IncidentSummarySchema,
  }),
  z.object({
    type: z.literal("command.updated"),
    workspaceId: z.string().min(1),
    deviceId: z.string().min(1),
    command: PendingDeviceCommandSchema,
  }),
  z.object({
    type: z.literal("alert_rule.updated"),
    workspaceId: z.string().min(1),
    action: z.enum(["created", "updated", "deleted"]),
    ruleId: z.string().min(1),
    rule: AlertRuleSummarySchema.nullable(),
  }),
  z.object({
    type: z.literal("simulator.updated"),
    workspaceId: z.string().min(1),
    simulator: SimulatorStatusSchema,
  }),
  z.object({
    type: z.literal("device.updated"),
    workspaceId: z.string().min(1),
    device: DeviceDetailSchema,
  }),
]);
export type WorkspaceStreamEvent = z.infer<typeof WorkspaceStreamEventSchema>;

export { TelemetryReadingSchema };
