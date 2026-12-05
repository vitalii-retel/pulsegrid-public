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
  CreateDeviceApiKeySchema,
  CreateDeviceSchema,
  UpdateDeviceSchema,
  type CreateDeviceApiKeyInput,
  type CreateDeviceInput,
  type DeviceApiKeyCreated,
  type DeviceApiKeyMetadata,
  type DeviceDetail,
  type UpdateDeviceInput,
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
import { DeviceKeysService } from "./device-keys.service.js";
import { DevicesService } from "./devices.service.js";

@Controller("workspaces/:workspaceId/devices")
@UseGuards(AuthCookieGuard, WorkspaceRoleGuard)
export class DevicesController {
  constructor(
    @Inject(DevicesService) private readonly devicesService: DevicesService,
    @Inject(DeviceKeysService)
    private readonly deviceKeysService: DeviceKeysService,
  ) {}

  @Get()
  @RequireWorkspaceRole("VIEWER")
  async list(
    @CurrentWorkspace() ctx: WorkspaceMembershipContext,
  ): Promise<DeviceDetail[]> {
    return this.devicesService.list(ctx.workspaceId);
  }

  @Post()
  @RequireWorkspaceRole("OPERATOR")
  @HttpCode(HttpStatus.CREATED)
  async create(
    @CurrentWorkspace() ctx: WorkspaceMembershipContext,
    @CurrentUser() user: UserPrincipal,
    @Body(new ZodValidationPipe(CreateDeviceSchema)) body: CreateDeviceInput,
  ): Promise<DeviceDetail> {
    return this.devicesService.create(ctx.workspaceId, user.id, body);
  }

  @Get(":deviceId")
  @RequireWorkspaceRole("VIEWER")
  async get(
    @CurrentWorkspace() ctx: WorkspaceMembershipContext,
    @Param("deviceId") deviceId: string,
  ): Promise<DeviceDetail> {
    return this.devicesService.get(ctx.workspaceId, deviceId);
  }

  @Patch(":deviceId")
  @RequireWorkspaceRole("OPERATOR")
  async update(
    @CurrentWorkspace() ctx: WorkspaceMembershipContext,
    @CurrentUser() user: UserPrincipal,
    @Param("deviceId") deviceId: string,
    @Body(new ZodValidationPipe(UpdateDeviceSchema)) body: UpdateDeviceInput,
  ): Promise<DeviceDetail> {
    return this.devicesService.update(ctx.workspaceId, deviceId, user.id, body);
  }

  @Delete(":deviceId")
  @RequireWorkspaceRole("OPERATOR")
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @CurrentWorkspace() ctx: WorkspaceMembershipContext,
    @CurrentUser() user: UserPrincipal,
    @Param("deviceId") deviceId: string,
  ): Promise<void> {
    await this.devicesService.remove(ctx.workspaceId, deviceId, user.id);
  }

  @Get(":deviceId/keys")
  @RequireWorkspaceRole("OWNER")
  async listKeys(
    @CurrentWorkspace() ctx: WorkspaceMembershipContext,
    @Param("deviceId") deviceId: string,
  ): Promise<DeviceApiKeyMetadata[]> {
    return this.deviceKeysService.listKeys(ctx.workspaceId, deviceId);
  }

  @Post(":deviceId/keys")
  @RequireWorkspaceRole("OWNER")
  @HttpCode(HttpStatus.CREATED)
  async createKey(
    @CurrentWorkspace() ctx: WorkspaceMembershipContext,
    @CurrentUser() user: UserPrincipal,
    @Param("deviceId") deviceId: string,
    @Body(new ZodValidationPipe(CreateDeviceApiKeySchema))
    body: CreateDeviceApiKeyInput,
  ): Promise<DeviceApiKeyCreated> {
    return this.deviceKeysService.createKey(
      ctx.workspaceId,
      deviceId,
      user.id,
      body,
    );
  }

  @Delete(":deviceId/keys/:keyId")
  @RequireWorkspaceRole("OWNER")
  async revokeKey(
    @CurrentWorkspace() ctx: WorkspaceMembershipContext,
    @CurrentUser() user: UserPrincipal,
    @Param("deviceId") deviceId: string,
    @Param("keyId") keyId: string,
  ): Promise<DeviceApiKeyMetadata> {
    return this.deviceKeysService.revokeKey(
      ctx.workspaceId,
      deviceId,
      keyId,
      user.id,
    );
  }
}
