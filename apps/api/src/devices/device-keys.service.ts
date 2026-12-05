import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import {
  DEVICE_API_KEY_PREFIX,
  type CreateDeviceApiKeyInput,
  type DeviceApiKeyCreated,
  type DeviceApiKeyMetadata,
} from "@pulsegrid/shared";
import { AuditService } from "../audit/audit.service.js";
import { TokenService } from "../auth/token.service.js";
import type { DevicePrincipal } from "../common/auth/principals.js";
import type { DeviceApiKey } from "../generated/prisma/client.js";
import { PrismaService } from "../prisma/prisma.service.js";

function toKeyMetadata(row: DeviceApiKey): DeviceApiKeyMetadata {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    deviceId: row.deviceId,
    name: row.name,
    keyPrefix: row.keyPrefix,
    lastUsedAt: row.lastUsedAt ? row.lastUsedAt.toISOString() : null,
    expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
    revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

@Injectable()
export class DeviceKeysService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(TokenService) private readonly tokenService: TokenService,
    @Inject(AuditService) private readonly auditService: AuditService,
  ) {}

  async listKeys(
    workspaceId: string,
    deviceId: string,
  ): Promise<DeviceApiKeyMetadata[]> {
    const db = this.prisma.client;
    const device = await db.device.findFirst({
      where: { id: deviceId, workspaceId },
      select: { id: true },
    });
    if (!device) {
      throw new NotFoundException("Device not found in this workspace");
    }

    const keys = await db.deviceApiKey.findMany({
      where: { workspaceId, deviceId },
      orderBy: { createdAt: "desc" },
    });

    return keys.map(toKeyMetadata);
  }

  async createKey(
    workspaceId: string,
    deviceId: string,
    actorUserId: string,
    input: CreateDeviceApiKeyInput,
  ): Promise<DeviceApiKeyCreated> {
    const db = this.prisma.client;
    const device = await db.device.findFirst({
      where: { id: deviceId, workspaceId },
      select: { id: true, slug: true },
    });
    if (!device) {
      throw new NotFoundException("Device not found in this workspace");
    }

    const generated = this.tokenService.generateDeviceApiKey();
    const expiresAt = input.expiresInDays
      ? new Date(Date.now() + input.expiresInDays * 24 * 60 * 60 * 1000)
      : null;

    const created = await db.deviceApiKey.create({
      data: {
        workspaceId,
        deviceId,
        name: input.name,
        keyPrefix: generated.keyPrefix,
        keyHash: generated.keyHash,
        createdByUserId: actorUserId,
        expiresAt,
      },
    });

    await this.auditService.record({
      workspaceId,
      actorUserId,
      channel: "web",
      action: "device_key.created",
      targetType: "device_api_key",
      targetId: created.id,
      metadata: {
        deviceId,
        deviceSlug: device.slug,
        keyPrefix: created.keyPrefix,
      },
    });

    return {
      key: toKeyMetadata(created),
      plaintextKey: generated.plaintextKey,
    };
  }

  async revokeKey(
    workspaceId: string,
    deviceId: string,
    keyId: string,
    actorUserId: string,
  ): Promise<DeviceApiKeyMetadata> {
    const db = this.prisma.client;
    const existing = await db.deviceApiKey.findFirst({
      where: { id: keyId, deviceId, workspaceId },
    });

    if (!existing) {
      throw new NotFoundException("Device API key not found");
    }

    const updated =
      existing.revokedAt !== null
        ? existing
        : await db.deviceApiKey.update({
            where: { id: existing.id },
            data: { revokedAt: new Date() },
          });

    if (existing.revokedAt === null) {
      await this.auditService.record({
        workspaceId,
        actorUserId,
        channel: "web",
        action: "device_key.revoked",
        targetType: "device_api_key",
        targetId: updated.id,
        metadata: {
          deviceId,
          keyPrefix: updated.keyPrefix,
        },
      });
    }

    return toKeyMetadata(updated);
  }

  async authenticateBearerToken(
    rawToken: string,
  ): Promise<DevicePrincipal | null> {
    if (!rawToken.startsWith(DEVICE_API_KEY_PREFIX)) {
      return null;
    }

    const db = this.prisma.client;
    const keyHash = this.tokenService.hashToken(rawToken);
    const key = await db.deviceApiKey.findUnique({
      where: { keyHash },
      include: { device: true },
    });

    if (!key || key.revokedAt !== null) {
      return null;
    }

    const now = new Date();
    if (key.expiresAt !== null && key.expiresAt <= now) {
      return null;
    }

    await db.deviceApiKey.update({
      where: { id: key.id },
      data: { lastUsedAt: now },
    });

    return {
      deviceId: key.device.id,
      workspaceId: key.workspaceId,
      slug: key.device.slug,
      name: key.device.name,
      keyId: key.id,
      keyPrefix: key.keyPrefix,
    };
  }
}
