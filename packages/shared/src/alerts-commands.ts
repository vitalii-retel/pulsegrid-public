import { z } from "zod";
import {
  AlertSeveritySchema,
  CommandStatusSchema,
  IncidentStatusSchema,
  type CommandStatus,
  type IncidentStatus,
} from "./domain.js";
import { AlertOperatorSchema, AuditChannelSchema } from "./auth.js";

export const ALLOWED_INCIDENT_TRANSITIONS: Record<
  IncidentStatus,
  readonly IncidentStatus[]
> = {
  OPEN: ["ACKNOWLEDGED", "RESOLVED"],
  ACKNOWLEDGED: ["RESOLVED"],
  RESOLVED: [],
};

export const ALLOWED_COMMAND_TRANSITIONS: Record<
  CommandStatus,
  readonly CommandStatus[]
> = {
  QUEUED: ["ACKED"],
  ACKED: ["EXECUTED", "FAILED"],
  EXECUTED: [],
  FAILED: [],
};

export function canTransitionIncidentStatus(
  from: IncidentStatus,
  to: IncidentStatus,
): boolean {
  return ALLOWED_INCIDENT_TRANSITIONS[from].includes(to);
}

export function canTransitionCommandStatus(
  from: CommandStatus,
  to: CommandStatus,
): boolean {
  return ALLOWED_COMMAND_TRANSITIONS[from].includes(to);
}

/* ---------- Alert Rules ---------- */

export const CreateAlertRuleSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Rule name is required")
    .max(80, "Rule name must be at most 80 characters"),
  deviceId: z.string().trim().min(1).nullable().optional(),
  metric: z
    .string()
    .trim()
    .min(1, "Metric name is required")
    .max(64, "Metric name must be at most 64 characters"),
  operator: AlertOperatorSchema,
  threshold: z.number().finite("Threshold must be a finite number"),
  severity: AlertSeveritySchema.optional().default("WARNING"),
  enabled: z.boolean().optional().default(true),
});
export type CreateAlertRuleInput = z.input<typeof CreateAlertRuleSchema>;
export type CreateAlertRuleParsed = z.output<typeof CreateAlertRuleSchema>;

export const UpdateAlertRuleSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "Rule name cannot be empty")
      .max(80, "Rule name must be at most 80 characters")
      .optional(),
    deviceId: z.string().trim().min(1).nullable().optional(),
    metric: z
      .string()
      .trim()
      .min(1, "Metric name cannot be empty")
      .max(64, "Metric name must be at most 64 characters")
      .optional(),
    operator: AlertOperatorSchema.optional(),
    threshold: z.number().finite("Threshold must be a finite number").optional(),
    severity: AlertSeveritySchema.optional(),
    enabled: z.boolean().optional(),
  })
  .refine(
    (data) =>
      data.name !== undefined ||
      data.deviceId !== undefined ||
      data.metric !== undefined ||
      data.operator !== undefined ||
      data.threshold !== undefined ||
      data.severity !== undefined ||
      data.enabled !== undefined,
    { message: "At least one field must be provided" },
  );
export type UpdateAlertRuleInput = z.infer<typeof UpdateAlertRuleSchema>;

export const AlertRuleQuerySchema = z.object({
  deviceId: z.string().trim().min(1).optional(),
  enabled: z
    .preprocess((val) => {
      if (val === "true") return true;
      if (val === "false") return false;
      return val;
    }, z.boolean())
    .optional(),
});
export type AlertRuleQueryInput = z.infer<typeof AlertRuleQuerySchema>;

/* ---------- Incidents & Audit Trail ---------- */

export const IncidentFilterStatusSchema = z.enum([
  "OPEN",
  "ACKNOWLEDGED",
  "RESOLVED",
  "ACTIVE",
]);
export type IncidentFilterStatus = z.infer<typeof IncidentFilterStatusSchema>;

export const IncidentQuerySchema = z.object({
  status: IncidentFilterStatusSchema.optional(),
  severity: AlertSeveritySchema.optional(),
  deviceId: z.string().trim().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});
export type IncidentQueryInput = z.infer<typeof IncidentQuerySchema>;

export const TransitionIncidentSchema = z.object({
  note: z
    .string()
    .trim()
    .max(300, "Note must be at most 300 characters")
    .optional(),
});
export type TransitionIncidentInput = z.infer<typeof TransitionIncidentSchema>;

export const AuditLogEntrySchema = z.object({
  id: z.string().min(1),
  workspaceId: z.string().nullable(),
  actorUserId: z.string().nullable(),
  actorName: z.string().nullable().optional(),
  actorEmail: z.string().nullable().optional(),
  actorDeviceId: z.string().nullable(),
  actorDeviceSlug: z.string().nullable().optional(),
  channel: AuditChannelSchema,
  action: z.string().min(1),
  targetType: z.string().min(1),
  targetId: z.string().min(1),
  metadata: z.record(z.string(), z.unknown()).nullable(),
  createdAt: z.iso.datetime(),
});
export type AuditLogEntry = z.infer<typeof AuditLogEntrySchema>;

/* ---------- Remote Device Commands ---------- */

export const DeviceCommandTypeSchema = z.enum([
  "REBOOT",
  "SET_INTERVAL",
  "PING",
  "SET_LED",
  "SYNC_CONFIG",
]);
export type DeviceCommandType = z.infer<typeof DeviceCommandTypeSchema>;

export const LED_STATES = ["ON", "OFF", "BLINK"] as const;

export const CreateDeviceCommandSchema = z
  .object({
    type: DeviceCommandTypeSchema,
    payload: z.record(z.string(), z.unknown()).optional(),
  })
  .superRefine((val, ctx) => {
    if (val.type === "SET_INTERVAL") {
      const interval = val.payload?.intervalSeconds;
      if (
        typeof interval !== "number" ||
        !Number.isInteger(interval) ||
        interval < 1 ||
        interval > 3600
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["payload", "intervalSeconds"],
          message:
            "SET_INTERVAL requires payload.intervalSeconds as an integer between 1 and 3600",
        });
      }
    }

    if (val.type === "SET_LED" && val.payload?.state !== undefined) {
      const state = val.payload.state;
      if (
        typeof state !== "string" ||
        !(LED_STATES as readonly string[]).includes(state)
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["payload", "state"],
          message: "SET_LED payload.state must be one of ON, OFF, or BLINK",
        });
      }
    }
  });
export type CreateDeviceCommandInput = z.infer<
  typeof CreateDeviceCommandSchema
>;

export const CommandQuerySchema = z.object({
  deviceId: z.string().trim().min(1).optional(),
  status: CommandStatusSchema.optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});
export type CommandQueryInput = z.infer<typeof CommandQuerySchema>;

export const DeviceCommandDetailSchema = z.object({
  id: z.string().min(1),
  workspaceId: z.string().min(1),
  deviceId: z.string().min(1),
  deviceSlug: z.string().min(1).optional(),
  deviceName: z.string().min(1).optional(),
  type: z.string().min(1),
  payload: z.record(z.string(), z.unknown()).nullable(),
  status: CommandStatusSchema,
  requestedByUserId: z.string().nullable(),
  requestedByName: z.string().nullable().optional(),
  channel: AuditChannelSchema,
  ackedAt: z.iso.datetime().nullable(),
  completedAt: z.iso.datetime().nullable(),
  result: z.record(z.string(), z.unknown()).nullable(),
  errorMessage: z.string().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type DeviceCommandDetail = z.infer<typeof DeviceCommandDetailSchema>;

export const DeviceCommandPollQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).optional(),
});
export type DeviceCommandPollQueryInput = z.infer<
  typeof DeviceCommandPollQuerySchema
>;

export const DeviceCommandAckSchema = z.object({
  message: z
    .string()
    .trim()
    .max(300, "Ack message must be at most 300 characters")
    .optional(),
});
export type DeviceCommandAckInput = z.infer<typeof DeviceCommandAckSchema>;

export const DeviceCommandCompleteSchema = z.object({
  status: z.enum(["EXECUTED", "FAILED"]),
  result: z.record(z.string(), z.unknown()).optional(),
  errorMessage: z
    .string()
    .trim()
    .max(500, "Error message must be at most 500 characters")
    .optional(),
});
export type DeviceCommandCompleteInput = z.infer<
  typeof DeviceCommandCompleteSchema
>;

export { IncidentStatusSchema };
