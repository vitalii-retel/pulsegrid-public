import { Inject, Injectable } from "@nestjs/common";
import type { AuditChannel, AuditLogEntry } from "@pulsegrid/shared";
import type { Prisma } from "../generated/prisma/client.js";
import { PrismaService } from "../prisma/prisma.service.js";

export interface AuditRecordInput {
  workspaceId?: string | null;
  actorUserId?: string | null;
  actorDeviceId?: string | null;
  channel?: AuditChannel;
  action: string;
  targetType: string;
  targetId: string;
  metadata?: Prisma.InputJsonValue;
}

function toJsonRecord(value: unknown): Record<string, unknown> | null {
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

@Injectable()
export class AuditService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
  ) {}

  async record(input: AuditRecordInput): Promise<void> {
    await this.prisma.client.auditLog.create({
      data: {
        workspaceId: input.workspaceId ?? null,
        actorUserId: input.actorUserId ?? null,
        actorDeviceId: input.actorDeviceId ?? null,
        channel: input.channel ?? "web",
        action: input.action,
        targetType: input.targetType,
        targetId: input.targetId,
        metadataJson: input.metadata,
      },
    });
  }

  async listForTarget(
    workspaceId: string,
    targetType: string,
    targetId: string,
    limit = 50,
  ): Promise<AuditLogEntry[]> {
    const rows = await this.prisma.client.auditLog.findMany({
      where: {
        workspaceId,
        targetType,
        targetId,
      },
      include: {
        actorUser: {
          select: { name: true, email: true },
        },
        actorDevice: {
          select: { slug: true },
        },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit,
    });

    return rows.map((row) => ({
      id: row.id,
      workspaceId: row.workspaceId,
      actorUserId: row.actorUserId,
      actorName: row.actorUser?.name ?? null,
      actorEmail: row.actorUser?.email ?? null,
      actorDeviceId: row.actorDeviceId,
      actorDeviceSlug: row.actorDevice?.slug ?? null,
      channel: row.channel,
      action: row.action,
      targetType: row.targetType,
      targetId: row.targetId,
      metadata: toJsonRecord(row.metadataJson),
      createdAt: row.createdAt.toISOString(),
    }));
  }
}
