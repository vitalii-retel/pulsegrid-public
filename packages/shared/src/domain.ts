import { z } from "zod";

export const WorkspaceRoleSchema = z.enum(["OWNER", "OPERATOR", "VIEWER"]);
export type WorkspaceRole = z.infer<typeof WorkspaceRoleSchema>;

export const DeviceStatusSchema = z.enum([
  "ONLINE",
  "DEGRADED",
  "OFFLINE",
  "MAINTENANCE",
]);
export type DeviceStatus = z.infer<typeof DeviceStatusSchema>;

export const AlertSeveritySchema = z.enum(["INFO", "WARNING", "CRITICAL"]);
export type AlertSeverity = z.infer<typeof AlertSeveritySchema>;

export const IncidentStatusSchema = z.enum([
  "OPEN",
  "ACKNOWLEDGED",
  "RESOLVED",
]);
export type IncidentStatus = z.infer<typeof IncidentStatusSchema>;

export const CommandStatusSchema = z.enum([
  "QUEUED",
  "ACKED",
  "EXECUTED",
  "FAILED",
]);
export type CommandStatus = z.infer<typeof CommandStatusSchema>;

export const TelemetryReadingSchema = z.object({
  metric: z.string().min(1).max(64),
  value: z.number().finite(),
  unit: z.string().max(16).optional(),
  recordedAt: z.iso.datetime().optional(),
});
export type TelemetryReading = z.infer<typeof TelemetryReadingSchema>;

export const TelemetryBatchSchema = z.object({
  readings: z.array(TelemetryReadingSchema).min(1).max(200),
});
export type TelemetryBatch = z.infer<typeof TelemetryBatchSchema>;

export const DeviceSummarySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(80),
  kind: z.string().min(1).max(40),
  location: z.string().max(80).optional(),
  status: DeviceStatusSchema,
  lastSeenAt: z.iso.datetime().nullable(),
});
export type DeviceSummary = z.infer<typeof DeviceSummarySchema>;
