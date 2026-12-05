import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import type {
  AlertOperator,
  DeviceStatus,
  IncidentSummary,
  PendingDeviceCommand,
  TelemetryIngestResponse,
  TelemetryPointDto,
  TelemetryReading,
  TelemetrySource,
} from "@pulsegrid/shared";
import type {
  Device,
  DeviceCommand,
  Incident,
} from "../generated/prisma/client.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { WorkspaceEventBus } from "../stream/workspace-event-bus.service.js";

export interface IngestTelemetryInput {
  deviceId: string;
  workspaceId?: string;
  readings: readonly TelemetryReading[];
  source: TelemetrySource;
}

function matchesRuleOperator(
  value: number,
  operator: AlertOperator,
  threshold: number,
): boolean {
  switch (operator) {
    case "GT":
      return value > threshold;
    case "GTE":
      return value >= threshold;
    case "LT":
      return value < threshold;
    case "LTE":
      return value <= threshold;
  }
}

function operatorSymbol(operator: AlertOperator): string {
  switch (operator) {
    case "GT":
      return ">";
    case "GTE":
      return "≥";
    case "LT":
      return "<";
    case "LTE":
      return "≤";
  }
}

function toJsonRecord(value: unknown): Record<string, unknown> | null {
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

function toPendingCommand(cmd: DeviceCommand): PendingDeviceCommand {
  return {
    id: cmd.id,
    type: cmd.type,
    payload: toJsonRecord(cmd.payloadJson),
    status: cmd.status,
    createdAt: cmd.createdAt.toISOString(),
  };
}

function toIncidentSummary(
  incident: Incident,
  device: Pick<Device, "slug" | "name">,
): IncidentSummary {
  return {
    id: incident.id,
    workspaceId: incident.workspaceId,
    deviceId: incident.deviceId,
    deviceSlug: device.slug,
    deviceName: device.name,
    alertRuleId: incident.alertRuleId,
    status: incident.status,
    severity: incident.severity,
    title: incident.title,
    observedValue: incident.observedValue,
    openedAt: incident.openedAt.toISOString(),
    acknowledgedAt: incident.acknowledgedAt
      ? incident.acknowledgedAt.toISOString()
      : null,
    resolvedAt: incident.resolvedAt ? incident.resolvedAt.toISOString() : null,
  };
}

@Injectable()
export class TelemetryIngestionService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(WorkspaceEventBus) private readonly eventBus: WorkspaceEventBus,
  ) {}

  async ingest(input: IngestTelemetryInput): Promise<TelemetryIngestResponse> {
    const db = this.prisma.client;
    const device = await db.device.findFirst({
      where: {
        id: input.deviceId,
        ...(input.workspaceId ? { workspaceId: input.workspaceId } : {}),
      },
    });

    if (!device) {
      throw new NotFoundException("Device not found for telemetry ingestion");
    }

    const receivedAt = new Date();
    const normalizedPoints = input.readings.map((reading) => ({
      workspaceId: device.workspaceId,
      deviceId: device.id,
      metric: reading.metric.trim(),
      value: reading.value,
      unit: reading.unit?.trim() ? reading.unit.trim() : null,
      recordedAt: reading.recordedAt
        ? new Date(reading.recordedAt)
        : receivedAt,
    }));

    const insertedRows = await db.telemetryPoint.createManyAndReturn({
      data: normalizedPoints,
    });

    // Evaluate enabled alert rules for this device (device-scoped or workspace-wide)
    const uniqueMetrics = Array.from(
      new Set(normalizedPoints.map((p) => p.metric)),
    );
    const rules = await db.alertRule.findMany({
      where: {
        workspaceId: device.workspaceId,
        enabled: true,
        metric: { in: uniqueMetrics },
        OR: [{ deviceId: device.id }, { deviceId: null }],
      },
    });

    const triggeredIncidents: IncidentSummary[] = [];
    const incidentEvents: Array<{
      action: "opened" | "updated";
      incident: IncidentSummary;
    }> = [];

    for (const rule of rules) {
      // Find the latest breaching reading for this rule in the batch
      let breachingPoint: (typeof normalizedPoints)[number] | null = null;
      for (const pt of normalizedPoints) {
        if (
          pt.metric === rule.metric &&
          matchesRuleOperator(pt.value, rule.operator, rule.threshold)
        ) {
          if (
            !breachingPoint ||
            pt.recordedAt.getTime() >= breachingPoint.recordedAt.getTime()
          ) {
            breachingPoint = pt;
          }
        }
      }

      if (!breachingPoint) {
        continue;
      }

      const existingIncident = await db.incident.findFirst({
        where: {
          workspaceId: device.workspaceId,
          deviceId: device.id,
          alertRuleId: rule.id,
          status: { in: ["OPEN", "ACKNOWLEDGED"] },
        },
        orderBy: { openedAt: "desc" },
      });

      if (existingIncident) {
        const updated = await db.incident.update({
          where: { id: existingIncident.id },
          data: { observedValue: breachingPoint.value },
        });
        const summary = toIncidentSummary(updated, device);
        triggeredIncidents.push(summary);
        incidentEvents.push({ action: "updated", incident: summary });
      } else {
        const unitSuffix = breachingPoint.unit ?? "";
        const created = await db.incident.create({
          data: {
            workspaceId: device.workspaceId,
            deviceId: device.id,
            alertRuleId: rule.id,
            status: "OPEN",
            severity: rule.severity,
            title: `${device.name} ${rule.metric} breached ${operatorSymbol(rule.operator)} ${rule.threshold}${unitSuffix}`,
            observedValue: breachingPoint.value,
            openedAt: breachingPoint.recordedAt,
          },
        });
        const summary = toIncidentSummary(created, device);
        triggeredIncidents.push(summary);
        incidentEvents.push({ action: "opened", incident: summary });
      }
    }

    const activeIncidentCount = await db.incident.count({
      where: {
        workspaceId: device.workspaceId,
        deviceId: device.id,
        status: { in: ["OPEN", "ACKNOWLEDGED"] },
      },
    });

    const nextStatus: DeviceStatus =
      device.status === "MAINTENANCE"
        ? "MAINTENANCE"
        : activeIncidentCount > 0
          ? "DEGRADED"
          : "ONLINE";

    const updatedDevice = await db.device.update({
      where: { id: device.id },
      data: {
        lastSeenAt: receivedAt,
        status: nextStatus,
      },
    });

    const queuedCommands = await db.deviceCommand.findMany({
      where: {
        workspaceId: device.workspaceId,
        deviceId: device.id,
        status: "QUEUED",
      },
      orderBy: { createdAt: "asc" },
    });

    const pointDtos: TelemetryPointDto[] = insertedRows
      .slice()
      .sort((a, b) => a.recordedAt.getTime() - b.recordedAt.getTime())
      .map((row) => ({
        id: row.id,
        workspaceId: row.workspaceId,
        deviceId: row.deviceId,
        deviceSlug: updatedDevice.slug,
        deviceName: updatedDevice.name,
        location: updatedDevice.location,
        metric: row.metric,
        value: row.value,
        unit: row.unit,
        recordedAt: row.recordedAt.toISOString(),
      }));

    this.eventBus.publish({
      type: "telemetry.ingested",
      workspaceId: updatedDevice.workspaceId,
      deviceId: updatedDevice.id,
      deviceSlug: updatedDevice.slug,
      deviceName: updatedDevice.name,
      deviceStatus: updatedDevice.status,
      lastSeenAt: receivedAt.toISOString(),
      source: input.source,
      points: pointDtos,
    });

    for (const evt of incidentEvents) {
      this.eventBus.publish({
        type: "incident.updated",
        workspaceId: updatedDevice.workspaceId,
        action: evt.action,
        incident: evt.incident,
      });
    }

    if (updatedDevice.status !== device.status) {
      this.eventBus.publish({
        type: "device.updated",
        workspaceId: updatedDevice.workspaceId,
        device: {
          id: updatedDevice.id,
          workspaceId: updatedDevice.workspaceId,
          slug: updatedDevice.slug,
          name: updatedDevice.name,
          kind: updatedDevice.kind,
          location: updatedDevice.location,
          status: updatedDevice.status,
          lastSeenAt: updatedDevice.lastSeenAt
            ? updatedDevice.lastSeenAt.toISOString()
            : null,
          createdAt: updatedDevice.createdAt.toISOString(),
          updatedAt: updatedDevice.updatedAt.toISOString(),
        },
      });
    }

    return {
      deviceId: updatedDevice.id,
      workspaceId: updatedDevice.workspaceId,
      accepted: pointDtos.length,
      deviceStatus: updatedDevice.status,
      lastSeenAt: receivedAt.toISOString(),
      triggeredIncidents,
      pendingCommands: queuedCommands.map(toPendingCommand),
    };
  }
}
