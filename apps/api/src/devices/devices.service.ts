import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type {
  CreateDeviceInput,
  DeviceDetail,
  UpdateDeviceInput,
} from "@pulsegrid/shared";
import { AuditService } from "../audit/audit.service.js";
import type { Device } from "../generated/prisma/client.js";
import { PrismaService } from "../prisma/prisma.service.js";

function toDeviceDetail(device: Device): DeviceDetail {
  return {
    id: device.id,
    workspaceId: device.workspaceId,
    slug: device.slug,
    name: device.name,
    kind: device.kind,
    location: device.location,
    status: device.status,
    lastSeenAt: device.lastSeenAt ? device.lastSeenAt.toISOString() : null,
    createdAt: device.createdAt.toISOString(),
    updatedAt: device.updatedAt.toISOString(),
  };
}

@Injectable()
export class DevicesService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly auditService: AuditService,
  ) {}

  async list(workspaceId: string): Promise<DeviceDetail[]> {
    const devices = await this.prisma.client.device.findMany({
      where: { workspaceId },
      orderBy: { createdAt: "asc" },
    });
    return devices.map(toDeviceDetail);
  }

  async get(workspaceId: string, deviceId: string): Promise<DeviceDetail> {
    const device = await this.prisma.client.device.findFirst({
      where: { id: deviceId, workspaceId },
    });
    if (!device) {
      throw new NotFoundException("Device not found in this workspace");
    }
    return toDeviceDetail(device);
  }

  async create(
    workspaceId: string,
    actorUserId: string,
    input: CreateDeviceInput,
  ): Promise<DeviceDetail> {
    const db = this.prisma.client;
    const existing = await db.device.findUnique({
      where: {
        workspaceId_slug: { workspaceId, slug: input.slug },
      },
      select: { id: true },
    });

    if (existing) {
      throw new ConflictException(
        "A device with this slug already exists in this workspace",
      );
    }

    const created = await db.device.create({
      data: {
        workspaceId,
        slug: input.slug,
        name: input.name,
        kind: input.kind,
        location: input.location ?? null,
        status: input.status ?? "OFFLINE",
      },
    });

    await this.auditService.record({
      workspaceId,
      actorUserId,
      channel: "web",
      action: "device.created",
      targetType: "device",
      targetId: created.id,
      metadata: { slug: created.slug, kind: created.kind },
    });

    return toDeviceDetail(created);
  }

  async update(
    workspaceId: string,
    deviceId: string,
    actorUserId: string,
    input: UpdateDeviceInput,
  ): Promise<DeviceDetail> {
    const db = this.prisma.client;
    const existing = await db.device.findFirst({
      where: { id: deviceId, workspaceId },
    });
    if (!existing) {
      throw new NotFoundException("Device not found in this workspace");
    }

    const updated = await db.device.update({
      where: { id: existing.id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.kind !== undefined ? { kind: input.kind } : {}),
        ...(input.location !== undefined ? { location: input.location } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
      },
    });

    await this.auditService.record({
      workspaceId,
      actorUserId,
      channel: "web",
      action: "device.updated",
      targetType: "device",
      targetId: updated.id,
      metadata: {
        name: updated.name,
        status: updated.status,
      },
    });

    return toDeviceDetail(updated);
  }

  async remove(
    workspaceId: string,
    deviceId: string,
    actorUserId: string,
  ): Promise<void> {
    const db = this.prisma.client;
    const existing = await db.device.findFirst({
      where: { id: deviceId, workspaceId },
    });
    if (!existing) {
      throw new NotFoundException("Device not found in this workspace");
    }

    await db.device.delete({ where: { id: existing.id } });

    await this.auditService.record({
      workspaceId,
      actorUserId,
      channel: "web",
      action: "device.deleted",
      targetType: "device",
      targetId: existing.id,
      metadata: { slug: existing.slug },
    });
  }
}
