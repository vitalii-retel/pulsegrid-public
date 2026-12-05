import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import {
  CommandQuerySchema,
  CreateDeviceCommandSchema,
  type AuditLogEntry,
  type CommandQueryInput,
  type CreateDeviceCommandInput,
  type DeviceCommandDetail,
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
import { WorkspaceRoleGuard } from "../workspaces/workspace-role.guard.js";
import { CommandsService } from "./commands.service.js";

@Controller("workspaces/:workspaceId")
@UseGuards(AuthCookieGuard, WorkspaceRoleGuard)
export class CommandsController {
  constructor(
    @Inject(CommandsService) private readonly commandsService: CommandsService,
  ) {}

  @Get("commands")
  @RequireWorkspaceRole("VIEWER")
  async listWorkspaceCommands(
    @CurrentWorkspace() ctx: WorkspaceMembershipContext,
    @Query(new ZodValidationPipe(CommandQuerySchema))
    query: CommandQueryInput,
  ): Promise<DeviceCommandDetail[]> {
    return this.commandsService.listWorkspaceCommands(ctx.workspaceId, query);
  }

  @Get("commands/:commandId")
  @RequireWorkspaceRole("VIEWER")
  async getCommand(
    @CurrentWorkspace() ctx: WorkspaceMembershipContext,
    @Param("commandId") commandId: string,
  ): Promise<DeviceCommandDetail> {
    return this.commandsService.getCommand(ctx.workspaceId, commandId);
  }

  @Get("commands/:commandId/audit")
  @RequireWorkspaceRole("VIEWER")
  async getCommandAudit(
    @CurrentWorkspace() ctx: WorkspaceMembershipContext,
    @Param("commandId") commandId: string,
  ): Promise<AuditLogEntry[]> {
    return this.commandsService.listCommandAudit(ctx.workspaceId, commandId);
  }

  @Get("devices/:deviceId/commands")
  @RequireWorkspaceRole("VIEWER")
  async listDeviceCommands(
    @CurrentWorkspace() ctx: WorkspaceMembershipContext,
    @Param("deviceId") deviceId: string,
    @Query(new ZodValidationPipe(CommandQuerySchema))
    query: CommandQueryInput,
  ): Promise<DeviceCommandDetail[]> {
    return this.commandsService.listWorkspaceCommands(ctx.workspaceId, {
      ...query,
      deviceId,
    });
  }

  @Post("devices/:deviceId/commands")
  @RequireWorkspaceRole("OPERATOR")
  @HttpCode(HttpStatus.CREATED)
  async enqueueCommand(
    @CurrentWorkspace() ctx: WorkspaceMembershipContext,
    @CurrentUser() user: UserPrincipal,
    @Param("deviceId") deviceId: string,
    @Body(new ZodValidationPipe(CreateDeviceCommandSchema))
    body: CreateDeviceCommandInput,
  ): Promise<DeviceCommandDetail> {
    return this.commandsService.enqueueCommand(
      ctx.workspaceId,
      deviceId,
      user.id,
      body,
      "web",
    );
  }
}
