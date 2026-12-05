import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  canTransitionCommandStatus,
  type AuditChannel,
  type AuditLogEntry,
  type CommandQueryInput,
  type CreateDeviceCommandInput,
  type DeviceCommandAckInput,
  type DeviceCommandCompleteInput,
  type DeviceCommandDetail,
  type PendingDeviceCommand,
} from "@pulsegrid/shared";
import { AuditService } from "../audit/audit.service.js";
import type {
  Device,
  DeviceCommand,
  Prisma,
  User,
} from "../generated/prisma/client.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { WorkspaceEventBus } from "../stream/workspace-event-bus.service.js";

function toJsonRecord(value: unknown): Record<string, unknown> | null {
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

type CommandWithRelations = DeviceCommand & {
  device: Pick<Device, "slug" | "name">;
  requestedByUser?: Pick<User, "name"> | null;
};

function toCommandDetail(cmd: CommandWithRelations): DeviceCommandDetail {
  return {
    id: cmd.id,
    workspaceId: cmd.workspaceId,
    deviceId: cmd.deviceId,
    deviceSlug: cmd.device.slug,
    deviceName: cmd.device.name,
    type: cmd.type,
    payload: toJsonRecord(cmd.payloadJson),
    status: cmd.status,
    requestedByUserId: cmd.requestedByUserId,
    requestedByName: cmd.requestedByUser?.name ?? null,
    channel: cmd.channel,
    ackedAt: cmd.ackedAt ? cmd.ackedAt.toISOString() : null,
    completedAt: cmd.completedAt ? cmd.completedAt.toISOString() : null,
    result: toJsonRecord(cmd.resultJson),
    errorMessage: cmd.errorMessage,
    createdAt: cmd.createdAt.toISOString(),
    updatedAt: cmd.updatedAt.toISOString(),
  };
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

function toStreamCommand(cmd: DeviceCommandDetail): PendingDeviceCommand {
  return {
    id: cmd.id,
    type: cmd.type,
    payload: cmd.payload,
    status: cmd.status,
    createdAt: cmd.createdAt,
    deviceSlug: cmd.deviceSlug,
    deviceName: cmd.deviceName,
    channel: cmd.channel,
    ackedAt: cmd.ackedAt,
    completedAt: cmd.completedAt,
    result: cmd.result,
    errorMessage: cmd.errorMessage,
    updatedAt: cmd.updatedAt,
  };
}

@Injectable()
export class CommandsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(WorkspaceEventBus) private readonly eventBus: WorkspaceEventBus,
    @Inject(AuditService) private readonly auditService: AuditService,
  ) {}

  /* ---------- Operator / Workspace-facing ---------- */

  async listWorkspaceCommands(
    workspaceId: string,
    query: CommandQueryInput = {},
  ): Promise<DeviceCommandDetail[]> {
    const rows = await this.prisma.client.deviceCommand.findMany({
      where: {
        workspaceId,
        ...(query.deviceId ? { deviceId: query.deviceId } : {}),
        ...(query.status ? { status: query.status } : {}),
      },
      include: {
        device: { select: { slug: true, name: true } },
        requestedByUser: { select: { name: true } },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: query.limit ?? 50,
    });

    return rows.map(toCommandDetail);
  }

  async getCommand(
    workspaceId: string,
    commandId: string,
  ): Promise<DeviceCommandDetail> {
    const row = await this.prisma.client.deviceCommand.findFirst({
      where: { id: commandId, workspaceId },
      include: {
        device: { select: { slug: true, name: true } },
        requestedByUser: { select: { name: true } },
      },
    });
    if (!row) {
      throw new NotFoundException("Command not found in this workspace");
    }
    return toCommandDetail(row);
  }

  async enqueueCommand(
    workspaceId: string,
    deviceId: string,
    actorUserId: string,
    input: CreateDeviceCommandInput,
    channel: AuditChannel = "web",
  ): Promise<DeviceCommandDetail> {
    const db = this.prisma.client;
    const device = await db.device.findFirst({
      where: { id: deviceId, workspaceId },
      select: { id: true, slug: true, name: true },
    });
    if (!device) {
      throw new NotFoundException("Device not found in this workspace");
    }

    const created = await db.deviceCommand.create({
      data: {
        workspaceId,
        deviceId: device.id,
        type: input.type,
        payloadJson: input.payload as Prisma.InputJsonValue | undefined,
        status: "QUEUED",
        requestedByUserId: actorUserId,
        channel,
      },
      include: {
        device: { select: { slug: true, name: true } },
        requestedByUser: { select: { name: true } },
      },
    });

    await this.auditService.record({
      workspaceId,
      actorUserId,
      channel,
      action: "command.queued",
      targetType: "command",
      targetId: created.id,
      metadata: {
        deviceId: device.id,
        deviceSlug: device.slug,
        type: created.type,
        payload: (input.payload ?? null) as Prisma.InputJsonValue,
        previousStatus: null,
        nextStatus: "QUEUED",
      },
    });

    const detail = toCommandDetail(created);
    this.eventBus.publish({
      type: "command.updated",
      workspaceId,
      deviceId: device.id,
      command: toStreamCommand(detail),
    });

    return detail;
  }

  async listCommandAudit(
    workspaceId: string,
    commandId: string,
  ): Promise<AuditLogEntry[]> {
    const existing = await this.prisma.client.deviceCommand.findFirst({
      where: { id: commandId, workspaceId },
      select: { id: true },
    });
    if (!existing) {
      throw new NotFoundException("Command not found in this workspace");
    }
    return this.auditService.listForTarget(workspaceId, "command", commandId);
  }

  /* ---------- Device-facing Poll, Ack & Completion ---------- */

  async pollPendingCommands(
    workspaceId: string,
    deviceId: string,
    limit = 20,
  ): Promise<PendingDeviceCommand[]> {
    const db = this.prisma.client;
    const commands = await db.deviceCommand.findMany({
      where: {
        workspaceId,
        deviceId,
        status: "QUEUED",
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      take: limit,
    });

    await db.device.updateMany({
      where: { id: deviceId, workspaceId },
      data: { lastSeenAt: new Date() },
    });

    return commands.map(toPendingCommand);
  }

  async ackCommand(
    workspaceId: string,
    deviceId: string,
    commandId: string,
    input: DeviceCommandAckInput = {},
    channel: AuditChannel = "device",
  ): Promise<DeviceCommandDetail> {
    const db = this.prisma.client;
    const existing = await db.deviceCommand.findFirst({
      where: { id: commandId, workspaceId, deviceId },
      include: {
        device: { select: { slug: true, name: true } },
        requestedByUser: { select: { name: true } },
      },
    });
    if (!existing) {
      throw new NotFoundException("Command not found for this device");
    }

    if (!canTransitionCommandStatus(existing.status, "ACKED")) {
      throw new ConflictException(
        `Cannot transition command from ${existing.status} to ACKED`,
      );
    }

    const now = new Date();
    const updated = await db.deviceCommand.update({
      where: { id: existing.id },
      data: {
        status: "ACKED",
        ackedAt: now,
      },
      include: {
        device: { select: { slug: true, name: true } },
        requestedByUser: { select: { name: true } },
      },
    });

    await this.auditService.record({
      workspaceId,
      actorDeviceId: deviceId,
      channel,
      action: "command.acked",
      targetType: "command",
      targetId: updated.id,
      metadata: {
        deviceId,
        deviceSlug: existing.device.slug,
        type: existing.type,
        previousStatus: existing.status,
        nextStatus: "ACKED",
        ...(input.message ? { message: input.message } : {}),
      },
    });

    const detail = toCommandDetail(updated);
    this.eventBus.publish({
      type: "command.updated",
      workspaceId,
      deviceId,
      command: toStreamCommand(detail),
    });

    return detail;
  }

  async completeCommand(
    workspaceId: string,
    deviceId: string,
    commandId: string,
    input: DeviceCommandCompleteInput,
    channel: AuditChannel = "device",
  ): Promise<DeviceCommandDetail> {
    const db = this.prisma.client;
    const existing = await db.deviceCommand.findFirst({
      where: { id: commandId, workspaceId, deviceId },
      include: {
        device: { select: { slug: true, name: true } },
        requestedByUser: { select: { name: true } },
      },
    });
    if (!existing) {
      throw new NotFoundException("Command not found for this device");
    }

    if (!canTransitionCommandStatus(existing.status, input.status)) {
      throw new ConflictException(
        `Cannot transition command from ${existing.status} to ${input.status}`,
      );
    }

    const now = new Date();
    const resolvedError =
      input.status === "FAILED"
        ? (input.errorMessage ?? "Device reported command execution failure")
        : null;

    const updated = await db.deviceCommand.update({
      where: { id: existing.id },
      data: {
        status: input.status,
        completedAt: now,
        resultJson: input.result as Prisma.InputJsonValue | undefined,
        errorMessage: resolvedError,
      },
      include: {
        device: { select: { slug: true, name: true } },
        requestedByUser: { select: { name: true } },
      },
    });

    await this.auditService.record({
      workspaceId,
      actorDeviceId: deviceId,
      channel,
      action:
        input.status === "EXECUTED" ? "command.executed" : "command.failed",
      targetType: "command",
      targetId: updated.id,
      metadata: {
        deviceId,
        deviceSlug: existing.device.slug,
        type: existing.type,
        previousStatus: existing.status,
        nextStatus: input.status,
        ...(input.result
          ? { result: input.result as Prisma.InputJsonValue }
          : {}),
        ...(resolvedError ? { errorMessage: resolvedError } : {}),
      },
    });

    const detail = toCommandDetail(updated);
    this.eventBus.publish({
      type: "command.updated",
      workspaceId,
      deviceId,
      command: toStreamCommand(detail),
    });

    return detail;
  }

  /**
   * Advances queued/acked commands for simulated devices during active simulator ticks:
   * ACKED commands finish as EXECUTED first, then QUEUED commands transition to ACKED
   * so visitors observe the full QUEUED → ACKED → EXECUTED progression live via SSE.
   */
  async advanceSimulatedCommandsForDevice(
    workspaceId: string,
    deviceId: string,
  ): Promise<void> {
    const db = this.prisma.client;

    const acked = await db.deviceCommand.findMany({
      where: { workspaceId, deviceId, status: "ACKED" },
      orderBy: { createdAt: "asc" },
      take: 10,
    });

    for (const cmd of acked) {
      const payload = toJsonRecord(cmd.payloadJson);
      const result: Record<string, unknown> = {
        ok: true,
        simulated: true,
        type: cmd.type,
        ...(cmd.type === "SET_INTERVAL" && payload?.intervalSeconds
          ? { appliedIntervalSeconds: payload.intervalSeconds }
          : {}),
        ...(cmd.type === "REBOOT" ? { uptimeSeconds: 1 } : {}),
        ...(cmd.type === "SET_LED" && payload?.state
          ? { ledState: payload.state }
          : {}),
      };
      await this.completeCommand(
        workspaceId,
        deviceId,
        cmd.id,
        { status: "EXECUTED", result },
        "system",
      );
    }

    const queued = await db.deviceCommand.findMany({
      where: { workspaceId, deviceId, status: "QUEUED" },
      orderBy: { createdAt: "asc" },
      take: 10,
    });

    for (const cmd of queued) {
      await this.ackCommand(
        workspaceId,
        deviceId,
        cmd.id,
        { message: "Acknowledged by built-in telemetry simulator" },
        "system",
      );
    }
  }
}
