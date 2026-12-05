import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import type {
  DeviceStatus,
  PendingDeviceCommand,
  TelemetryIngestResponse,
  TelemetryPointDto,
  TelemetryReading,
  TelemetrySource,
} from "@pulsegrid/shared";
import { AlertsService } from "../alerts/alerts.service.js";
import type { DeviceCommand } from "../generated/prisma/client.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { WorkspaceEventBus } from "../stream/workspace-event-bus.service.js";

export interface IngestTelemetryInput {
  deviceId: string;
  workspaceId?: string;
  readings: readonly TelemetryReading[];
  source: TelemetrySource;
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

@Injectable()
export class TelemetryIngestionService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(WorkspaceEventBus) private readonly eventBus: WorkspaceEventBus,
    @Inject(AlertsService) private readonly alertsService: AlertsService,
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

    const { triggeredIncidents, incidentEvents } =
      await this.alertsService.evaluateTelemetryBatch(device, normalizedPoints);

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
