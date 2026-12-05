import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { randomBytes } from "node:crypto";
import {
  hasMinimumWorkspaceRole,
  type AddWorkspaceMemberInput,
  type CreateWorkspaceInput,
  type UpdateWorkspaceInput,
  type UpdateWorkspaceMemberRoleInput,
  type WorkspaceMember,
  type WorkspaceOverview,
  type WorkspaceRole,
  type WorkspaceSummary,
} from "@pulsegrid/shared";
import { AuditService } from "../audit/audit.service.js";
import type { WorkspaceMembershipContext } from "../common/auth/principals.js";
import { PrismaService } from "../prisma/prisma.service.js";

function slugifyWorkspaceName(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return `${base || "workspace"}-${randomBytes(3).toString("hex")}`;
}

@Injectable()
export class WorkspacesService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly auditService: AuditService,
  ) {}

  async assertMembership(
    userId: string,
    workspaceId: string,
    requiredRole: WorkspaceRole,
  ): Promise<WorkspaceMembershipContext> {
    const membership = await this.prisma.client.membership.findUnique({
      where: {
        workspaceId_userId: { workspaceId, userId },
      },
      select: { workspaceId: true, role: true },
    });

    if (!membership) {
      throw new ForbiddenException("Access to this workspace is forbidden");
    }

    if (!hasMinimumWorkspaceRole(membership.role, requiredRole)) {
      throw new ForbiddenException(
        `Requires at least ${requiredRole} role in this workspace`,
      );
    }

    return {
      workspaceId: membership.workspaceId,
      role: membership.role,
    };
  }

  async listForUser(userId: string): Promise<WorkspaceSummary[]> {
    const memberships = await this.prisma.client.membership.findMany({
      where: { userId },
      include: { workspace: true },
      orderBy: { createdAt: "asc" },
    });

    return memberships.map((m) => ({
      id: m.workspace.id,
      slug: m.workspace.slug,
      name: m.workspace.name,
      isDemo: m.workspace.isDemo,
      role: m.role,
      createdAt: m.workspace.createdAt.toISOString(),
    }));
  }

  async createWorkspace(
    userId: string,
    input: CreateWorkspaceInput,
  ): Promise<WorkspaceSummary> {
    const slug = slugifyWorkspaceName(input.name);
    const workspace = await this.prisma.client.$transaction(async (tx) => {
      const created = await tx.workspace.create({
        data: {
          slug,
          name: input.name,
          isDemo: false,
        },
      });
      await tx.membership.create({
        data: {
          workspaceId: created.id,
          userId,
          role: "OWNER",
        },
      });
      return created;
    });

    await this.auditService.record({
      workspaceId: workspace.id,
      actorUserId: userId,
      channel: "web",
      action: "workspace.created",
      targetType: "workspace",
      targetId: workspace.id,
      metadata: { name: workspace.name },
    });

    return {
      id: workspace.id,
      slug: workspace.slug,
      name: workspace.name,
      isDemo: workspace.isDemo,
      role: "OWNER",
      createdAt: workspace.createdAt.toISOString(),
    };
  }

  async getOverview(
    workspaceId: string,
    role: WorkspaceRole,
  ): Promise<WorkspaceOverview> {
    const db = this.prisma.client;
    const workspace = await db.workspace.findUnique({
      where: { id: workspaceId },
    });

    if (!workspace) {
      throw new NotFoundException("Workspace not found");
    }

    const [
      devices,
      onlineDevices,
      alertRules,
      openIncidents,
      telemetryPoints,
    ] = await Promise.all([
      db.device.count({ where: { workspaceId } }),
      db.device.count({ where: { workspaceId, status: "ONLINE" } }),
      db.alertRule.count({ where: { workspaceId } }),
      db.incident.count({
        where: { workspaceId, status: { in: ["OPEN", "ACKNOWLEDGED"] } },
      }),
      db.telemetryPoint.count({ where: { workspaceId } }),
    ]);

    return {
      workspace: {
        id: workspace.id,
        slug: workspace.slug,
        name: workspace.name,
        isDemo: workspace.isDemo,
        role,
        createdAt: workspace.createdAt.toISOString(),
      },
      counts: {
        devices,
        onlineDevices,
        alertRules,
        openIncidents,
        telemetryPoints,
      },
    };
  }

  async updateWorkspace(
    workspaceId: string,
    actorUserId: string,
    input: UpdateWorkspaceInput,
  ): Promise<WorkspaceSummary> {
    const updated = await this.prisma.client.workspace.update({
      where: { id: workspaceId },
      data: { name: input.name },
    });

    await this.auditService.record({
      workspaceId,
      actorUserId,
      channel: "web",
      action: "workspace.updated",
      targetType: "workspace",
      targetId: workspaceId,
      metadata: { name: updated.name },
    });

    return {
      id: updated.id,
      slug: updated.slug,
      name: updated.name,
      isDemo: updated.isDemo,
      role: "OWNER",
      createdAt: updated.createdAt.toISOString(),
    };
  }

  async listMembers(workspaceId: string): Promise<WorkspaceMember[]> {
    const members = await this.prisma.client.membership.findMany({
      where: { workspaceId },
      include: { user: true },
      orderBy: { createdAt: "asc" },
    });

    return members.map((m) => ({
      id: m.id,
      workspaceId: m.workspaceId,
      userId: m.userId,
      email: m.user.email,
      name: m.user.name,
      role: m.role,
      createdAt: m.createdAt.toISOString(),
    }));
  }

  async addMember(
    workspaceId: string,
    actorUserId: string,
    input: AddWorkspaceMemberInput,
  ): Promise<WorkspaceMember> {
    const db = this.prisma.client;
    const targetUser = await db.user.findUnique({
      where: { email: input.email },
    });

    if (!targetUser) {
      throw new NotFoundException("No user found with that email address");
    }

    const existing = await db.membership.findUnique({
      where: {
        workspaceId_userId: { workspaceId, userId: targetUser.id },
      },
    });

    if (existing) {
      throw new ConflictException("User is already a member of this workspace");
    }

    const created = await db.membership.create({
      data: {
        workspaceId,
        userId: targetUser.id,
        role: input.role,
      },
    });

    await this.auditService.record({
      workspaceId,
      actorUserId,
      channel: "web",
      action: "workspace.member_added",
      targetType: "membership",
      targetId: created.id,
      metadata: { targetUserId: targetUser.id, role: created.role },
    });

    return {
      id: created.id,
      workspaceId: created.workspaceId,
      userId: created.userId,
      email: targetUser.email,
      name: targetUser.name,
      role: created.role,
      createdAt: created.createdAt.toISOString(),
    };
  }

  async updateMemberRole(
    workspaceId: string,
    memberId: string,
    actorUserId: string,
    input: UpdateWorkspaceMemberRoleInput,
  ): Promise<WorkspaceMember> {
    const db = this.prisma.client;
    const existing = await db.membership.findFirst({
      where: { id: memberId, workspaceId },
      include: { user: true },
    });

    if (!existing) {
      throw new NotFoundException("Workspace member not found");
    }

    if (existing.role === "OWNER" && input.role !== "OWNER") {
      const ownerCount = await db.membership.count({
        where: { workspaceId, role: "OWNER" },
      });
      if (ownerCount <= 1) {
        throw new BadRequestException(
          "Cannot demote the last OWNER of a workspace",
        );
      }
    }

    const updated = await db.membership.update({
      where: { id: existing.id },
      data: { role: input.role },
    });

    await this.auditService.record({
      workspaceId,
      actorUserId,
      channel: "web",
      action: "workspace.member_role_updated",
      targetType: "membership",
      targetId: updated.id,
      metadata: { previousRole: existing.role, nextRole: updated.role },
    });

    return {
      id: updated.id,
      workspaceId: updated.workspaceId,
      userId: updated.userId,
      email: existing.user.email,
      name: existing.user.name,
      role: updated.role,
      createdAt: updated.createdAt.toISOString(),
    };
  }

  async removeMember(
    workspaceId: string,
    memberId: string,
    actorUserId: string,
  ): Promise<void> {
    const db = this.prisma.client;
    const existing = await db.membership.findFirst({
      where: { id: memberId, workspaceId },
    });

    if (!existing) {
      throw new NotFoundException("Workspace member not found");
    }

    if (existing.role === "OWNER") {
      const ownerCount = await db.membership.count({
        where: { workspaceId, role: "OWNER" },
      });
      if (ownerCount <= 1) {
        throw new BadRequestException(
          "Cannot remove the last OWNER of a workspace",
        );
      }
    }

    await db.membership.delete({ where: { id: existing.id } });

    await this.auditService.record({
      workspaceId,
      actorUserId,
      channel: "web",
      action: "workspace.member_removed",
      targetType: "membership",
      targetId: existing.id,
      metadata: { removedUserId: existing.userId, role: existing.role },
    });
  }
}
