import { describe, expect, it } from "vitest";
import {
  AlertSeveritySchema,
  CommandStatusSchema,
  DeviceStatusSchema,
  DeviceSummarySchema,
  IncidentStatusSchema,
  TelemetryBatchSchema,
  WorkspaceRoleSchema,
} from "./domain.js";

describe("@pulsegrid/shared domain contracts", () => {
  it("validates core domain enums", () => {
    expect(WorkspaceRoleSchema.parse("OWNER")).toBe("OWNER");
    expect(DeviceStatusSchema.parse("ONLINE")).toBe("ONLINE");
    expect(AlertSeveritySchema.parse("CRITICAL")).toBe("CRITICAL");
    expect(IncidentStatusSchema.parse("ACKNOWLEDGED")).toBe("ACKNOWLEDGED");
    expect(CommandStatusSchema.parse("EXECUTED")).toBe("EXECUTED");
    expect(() => DeviceStatusSchema.parse("UNKNOWN")).toThrow();
  });

  it("validates telemetry batches and rejects empty or non-finite readings", () => {
    const valid = TelemetryBatchSchema.parse({
      readings: [
        {
          metric: "cpu_temp_c",
          value: 58.4,
          unit: "°C",
          recordedAt: "2026-12-05T14:00:00.000Z",
        },
      ],
    });
    expect(valid.readings).toHaveLength(1);

    expect(() => TelemetryBatchSchema.parse({ readings: [] })).toThrow();
    expect(() =>
      TelemetryBatchSchema.parse({
        readings: [{ metric: "cpu_temp_c", value: Number.NaN }],
      }),
    ).toThrow();
  });

  it("validates device summary payloads", () => {
    const device = DeviceSummarySchema.parse({
      id: "dev_01",
      name: "proxmox-node-01",
      kind: "Proxmox Host",
      status: "ONLINE",
      lastSeenAt: "2026-12-05T14:00:00.000Z",
    });
    expect(device.status).toBe("ONLINE");
  });
});
