import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  MCP_ACCESS_TOKEN_PREFIX,
  hasMinimumWorkspaceRole,
  minWorkspaceRole,
  type CreateMcpAccessTokenParsed,
  type McpAccessTokenCreated,
  type McpAccessTokenMetadata,
  type WorkspaceRole,
} from "@pulsegrid/shared";
import { AuditService } from "../audit/audit.service.js";
import { TokenService } from "../auth/token.service.js";
import type { McpPrincipal } from "../common/auth/principals.js";
import type {
  McpAccessToken,
  User,
} from "../generated/prisma/client.js";
import { PrismaService } from "../prisma/prisma.service.js";

type TokenWithUser = McpAccessToken & {
  user?: Pick<User, "name" | "email"> | null;
};

function toTokenMetadata(
  row: TokenWithUser,
  liveMembershipRole?: WorkspaceRole,
): McpAccessTokenMetadata {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    userId: row.userId,
    userName: row.user?.name,
    userEmail: row.user?.email,
    name: row.name,
    tokenPrefix: row.tokenPrefix,
    roleScope: row.roleScope,
    effectiveRole: liveMembershipRole
      ? minWorkspaceRole(row.roleScope, liveMembershipRole)
      : row.roleScope,
    lastUsedAt: row.lastUsedAt ? row.lastUsedAt.toISOString() : null,
    expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
    revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

@Injectable()
export class McpTokensService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(TokenService) private readonly tokenService: TokenService,
    @Inject(AuditService) private readonly auditService: AuditService,
  ) {}

  async listTokens(
    workspaceId: string,
    actorUserId: string,
    actorRole: WorkspaceRole,
  ): Promise<McpAccessTokenMetadata[]> {
    const db = this.prisma.client;
    const isOwner = hasMinimumWorkspaceRole(actorRole, "OWNER");

    const tokens = await db.mcpAccessToken.findMany({
      where: {
        workspaceId,
        ...(isOwner ? {} : { userId: actorUserId }),
      },
      include: {
        user: { select: { name: true, email: true } },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });

    const memberships = await db.membership.findMany({
      where: {
        workspaceId,
        userId: { in: Array.from(new Set(tokens.map((t) => t.userId))) },
      },
      select: { userId: true, role: true },
    });
    const roleByUserId = new Map(memberships.map((m) => [m.userId, m.role]));

    return tokens.map((token) =>
      toTokenMetadata(token, roleByUserId.get(token.userId)),
    );
  }

  async createToken(
    workspaceId: string,
    actorUserId: string,
    actorRole: WorkspaceRole,
    input: CreateMcpAccessTokenParsed,
  ): Promise<McpAccessTokenCreated> {
    if (!hasMinimumWorkspaceRole(actorRole, input.roleScope)) {
      throw new ForbiddenException(
        `Cannot mint a ${input.roleScope} MCP token with your ${actorRole} workspace role`,
      );
    }

    const db = this.prisma.client;
    const generated = this.tokenService.generateMcpAccessToken();
    const expiresAt = input.expiresInDays
      ? new Date(Date.now() + input.expiresInDays * 24 * 60 * 60 * 1000)
      : null;

    const created = await db.mcpAccessToken.create({
      data: {
        workspaceId,
        userId: actorUserId,
        name: input.name,
        tokenPrefix: generated.tokenPrefix,
        tokenHash: generated.tokenHash,
        roleScope: input.roleScope,
        expiresAt,
      },
      include: {
        user: { select: { name: true, email: true } },
      },
    });

    await this.auditService.record({
      workspaceId,
      actorUserId,
      channel: "web",
      action: "mcp_token.created",
      targetType: "mcp_access_token",
      targetId: created.id,
      metadata: {
        name: created.name,
        tokenPrefix: created.tokenPrefix,
        roleScope: created.roleScope,
        expiresAt: expiresAt ? expiresAt.toISOString() : null,
      },
    });

    return {
      token: toTokenMetadata(created, actorRole),
      plaintextToken: generated.plaintextToken,
    };
  }

  async revokeToken(
    workspaceId: string,
    tokenId: string,
    actorUserId: string,
    actorRole: WorkspaceRole,
  ): Promise<McpAccessTokenMetadata> {
    const db = this.prisma.client;
    const existing = await db.mcpAccessToken.findFirst({
      where: { id: tokenId, workspaceId },
      include: {
        user: { select: { name: true, email: true } },
      },
    });

    if (!existing) {
      throw new NotFoundException("MCP access token not found");
    }

    const isOwner = hasMinimumWorkspaceRole(actorRole, "OWNER");
    if (!isOwner && existing.userId !== actorUserId) {
      throw new ForbiddenException(
        "Only workspace OWNERs can revoke another member's MCP token",
      );
    }

    const updated =
      existing.revokedAt !== null
        ? existing
        : await db.mcpAccessToken.update({
            where: { id: existing.id },
            data: { revokedAt: new Date() },
            include: {
              user: { select: { name: true, email: true } },
            },
          });

    if (existing.revokedAt === null) {
      await this.auditService.record({
        workspaceId,
        actorUserId,
        channel: "web",
        action: "mcp_token.revoked",
        targetType: "mcp_access_token",
        targetId: updated.id,
        metadata: {
          name: updated.name,
          tokenPrefix: updated.tokenPrefix,
          roleScope: updated.roleScope,
        },
      });
    }

    return toTokenMetadata(updated);
  }

  async authenticateBearerToken(rawToken: string): Promise<McpPrincipal | null> {
    if (!rawToken.startsWith(MCP_ACCESS_TOKEN_PREFIX)) {
      return null;
    }

    const db = this.prisma.client;
    const tokenHash = this.tokenService.hashToken(rawToken);
    const token = await db.mcpAccessToken.findUnique({
      where: { tokenHash },
      include: {
        workspace: true,
        user: true,
      },
    });

    if (!token || token.revokedAt !== null) {
      return null;
    }

    const now = new Date();
    if (token.expiresAt !== null && token.expiresAt <= now) {
      return null;
    }

    // Re-check live workspace membership so demotions/removals take effect immediately.
    const membership = await db.membership.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId: token.workspaceId,
          userId: token.userId,
        },
      },
      select: { role: true },
    });

    if (!membership) {
      return null;
    }

    const effectiveRole = minWorkspaceRole(token.roleScope, membership.role);

    await db.mcpAccessToken.update({
      where: { id: token.id },
      data: { lastUsedAt: now },
    });

    return {
      tokenId: token.id,
      tokenPrefix: token.tokenPrefix,
      workspaceId: token.workspaceId,
      workspaceName: token.workspace.name,
      workspaceSlug: token.workspace.slug,
      userId: token.userId,
      userEmail: token.user.email,
      userName: token.user.name,
      role: effectiveRole,
      tokenRoleScope: token.roleScope,
    };
  }
}
