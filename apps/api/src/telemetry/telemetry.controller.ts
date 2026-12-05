import { Controller, Get, Inject, Param, Query, UseGuards } from "@nestjs/common";
import {
  TelemetryQuerySchema,
  type DeviceContextResponse,
  type IncidentSummary,
  type TelemetryQueryInput,
  type TelemetryQueryResponse,
} from "@pulsegrid/shared";
import { AuthCookieGuard } from "../auth/auth-cookie.guard.js";
import {
  CurrentWorkspace,
  RequireWorkspaceRole,
  type WorkspaceMembershipContext,
} from "../common/auth/principals.js";
import { ZodValidationPipe } from "../common/pipes/zod-validation.pipe.js";
import { WorkspaceRoleGuard } from "../workspaces/workspace-role.guard.js";
import { TelemetryQueryService } from "./telemetry-query.service.js";

@Controller("workspaces/:workspaceId")
@UseGuards(AuthCookieGuard, WorkspaceRoleGuard)
export class TelemetryController {
  constructor(
    @Inject(TelemetryQueryService)
    private readonly queryService: TelemetryQueryService,
  ) {}

  @Get("telemetry")
  @RequireWorkspaceRole("VIEWER")
  async queryWorkspaceTelemetry(
    @CurrentWorkspace() ctx: WorkspaceMembershipContext,
    @Query(new ZodValidationPipe(TelemetryQuerySchema))
    query: TelemetryQueryInput,
  ): Promise<TelemetryQueryResponse> {
    return this.queryService.query(ctx.workspaceId, query);
  }

  @Get("devices/:deviceId/telemetry")
  @RequireWorkspaceRole("VIEWER")
  async queryDeviceTelemetry(
    @CurrentWorkspace() ctx: WorkspaceMembershipContext,
    @Param("deviceId") deviceId: string,
    @Query(new ZodValidationPipe(TelemetryQuerySchema))
    query: TelemetryQueryInput,
  ): Promise<TelemetryQueryResponse> {
    return this.queryService.query(ctx.workspaceId, {
      ...query,
      deviceId,
    });
  }

  @Get("devices/:deviceId/context")
  @RequireWorkspaceRole("VIEWER")
  async getDeviceContext(
    @CurrentWorkspace() ctx: WorkspaceMembershipContext,
    @Param("deviceId") deviceId: string,
  ): Promise<DeviceContextResponse> {
    return this.queryService.getDeviceContext(ctx.workspaceId, deviceId);
  }

  @Get("incidents")
  @RequireWorkspaceRole("VIEWER")
  async listIncidents(
    @CurrentWorkspace() ctx: WorkspaceMembershipContext,
  ): Promise<IncidentSummary[]> {
    return this.queryService.listWorkspaceIncidents(ctx.workspaceId);
  }
}
