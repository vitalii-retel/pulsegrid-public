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
import {
  CreateDeviceApiKeySchema,
  CreateDeviceSchema,
  DEVICE_API_KEY_PREFIX,
  hasMinimumWorkspaceRole,
  RegisterSchema,
} from "./auth.js";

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

  it("validates auth registration, role hierarchy, devices, and device API key payloads", () => {
    const reg = RegisterSchema.parse({
      email: "  Alice@Example.COM ",
      password: "super-secure-password",
      name: "Alice",
    });
    expect(reg.email).toBe("alice@example.com");

    expect(hasMinimumWorkspaceRole("OWNER", "OPERATOR")).toBe(true);
    expect(hasMinimumWorkspaceRole("OPERATOR", "VIEWER")).toBe(true);
    expect(hasMinimumWorkspaceRole("VIEWER", "OPERATOR")).toBe(false);
    expect(hasMinimumWorkspaceRole("OPERATOR", "OWNER")).toBe(false);

    const dev = CreateDeviceSchema.parse({
      slug: "ESP32-Lab-02",
      name: "Lab Sensor 02",
      kind: "ESP32-S3",
    });
    expect(dev.slug).toBe("esp32-lab-02");

    const keyReq = CreateDeviceApiKeySchema.parse({
      name: "Primary Ingest Key",
      expiresInDays: 90,
    });
    expect(keyReq.expiresInDays).toBe(90);
    expect(DEVICE_API_KEY_PREFIX).toBe("pg_dev_");
  });
});
