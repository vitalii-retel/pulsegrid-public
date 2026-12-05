import { Inject, Injectable } from "@nestjs/common";
import type { AuditChannel } from "@pulsegrid/shared";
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
}
