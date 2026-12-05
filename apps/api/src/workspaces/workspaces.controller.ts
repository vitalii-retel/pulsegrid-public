import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Patch,
  Post,
  UseGuards,
} from "@nestjs/common";
import {
  AddWorkspaceMemberSchema,
  CreateWorkspaceSchema,
  UpdateWorkspaceMemberRoleSchema,
  UpdateWorkspaceSchema,
  type AddWorkspaceMemberInput,
  type CreateWorkspaceInput,
  type UpdateWorkspaceInput,
  type UpdateWorkspaceMemberRoleInput,
  type WorkspaceMember,
  type WorkspaceOverview,
  type WorkspaceSummary,
} from "@pulsegrid/shared";
import { AuthCookieGuard } from "../auth/auth-cookie.guard.js";
import {
  CurrentUser,
  CurrentWorkspace,
  RequireWorkspaceRole,
  type UserPrincipal,
  type WorkspaceMembershipContext,
} from "../common/auth/principals.js";
import { ZodValidationPipe } from "../common/pipes/zod-validation.pipe.js";
import { WorkspaceRoleGuard } from "./workspace-role.guard.js";
import { WorkspacesService } from "./workspaces.service.js";

@Controller("workspaces")
@UseGuards(AuthCookieGuard)
export class WorkspacesController {
  constructor(
    @Inject(WorkspacesService)
    private readonly workspacesService: WorkspacesService,
  ) {}

  @Get()
  async list(@CurrentUser() user: UserPrincipal): Promise<WorkspaceSummary[]> {
    return this.workspacesService.listForUser(user.id);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async create(
    @CurrentUser() user: UserPrincipal,
    @Body(new ZodValidationPipe(CreateWorkspaceSchema))
    body: CreateWorkspaceInput,
  ): Promise<WorkspaceSummary> {
    return this.workspacesService.createWorkspace(user.id, body);
  }

  @Get(":workspaceId")
  @UseGuards(WorkspaceRoleGuard)
  @RequireWorkspaceRole("VIEWER")
  async getOverview(
    @CurrentWorkspace() ctx: WorkspaceMembershipContext,
  ): Promise<WorkspaceOverview> {
    return this.workspacesService.getOverview(ctx.workspaceId, ctx.role);
  }

  @Patch(":workspaceId")
  @UseGuards(WorkspaceRoleGuard)
  @RequireWorkspaceRole("OWNER")
  async update(
    @CurrentWorkspace() ctx: WorkspaceMembershipContext,
    @CurrentUser() user: UserPrincipal,
    @Body(new ZodValidationPipe(UpdateWorkspaceSchema))
    body: UpdateWorkspaceInput,
  ): Promise<WorkspaceSummary> {
    return this.workspacesService.updateWorkspace(
      ctx.workspaceId,
      user.id,
      body,
    );
  }

  @Get(":workspaceId/members")
  @UseGuards(WorkspaceRoleGuard)
  @RequireWorkspaceRole("VIEWER")
  async listMembers(
    @CurrentWorkspace() ctx: WorkspaceMembershipContext,
  ): Promise<WorkspaceMember[]> {
    return this.workspacesService.listMembers(ctx.workspaceId);
  }

  @Post(":workspaceId/members")
  @UseGuards(WorkspaceRoleGuard)
  @RequireWorkspaceRole("OWNER")
  @HttpCode(HttpStatus.CREATED)
  async addMember(
    @CurrentWorkspace() ctx: WorkspaceMembershipContext,
    @CurrentUser() user: UserPrincipal,
    @Body(new ZodValidationPipe(AddWorkspaceMemberSchema))
    body: AddWorkspaceMemberInput,
  ): Promise<WorkspaceMember> {
    return this.workspacesService.addMember(ctx.workspaceId, user.id, body);
  }

  @Patch(":workspaceId/members/:memberId")
  @UseGuards(WorkspaceRoleGuard)
  @RequireWorkspaceRole("OWNER")
  async updateMemberRole(
    @CurrentWorkspace() ctx: WorkspaceMembershipContext,
    @CurrentUser() user: UserPrincipal,
    @Param("memberId") memberId: string,
    @Body(new ZodValidationPipe(UpdateWorkspaceMemberRoleSchema))
    body: UpdateWorkspaceMemberRoleInput,
  ): Promise<WorkspaceMember> {
    return this.workspacesService.updateMemberRole(
      ctx.workspaceId,
      memberId,
      user.id,
      body,
    );
  }

  @Delete(":workspaceId/members/:memberId")
  @UseGuards(WorkspaceRoleGuard)
  @RequireWorkspaceRole("OWNER")
  @HttpCode(HttpStatus.NO_CONTENT)
  async removeMember(
    @CurrentWorkspace() ctx: WorkspaceMembershipContext,
    @CurrentUser() user: UserPrincipal,
    @Param("memberId") memberId: string,
  ): Promise<void> {
    await this.workspacesService.removeMember(
      ctx.workspaceId,
      memberId,
      user.id,
    );
  }
}
