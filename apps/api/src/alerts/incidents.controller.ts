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
  IncidentQuerySchema,
  TransitionIncidentSchema,
  type AuditLogEntry,
  type IncidentQueryInput,
  type IncidentSummary,
  type TransitionIncidentInput,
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
import { AlertsService } from "./alerts.service.js";

@Controller("workspaces/:workspaceId/incidents")
@UseGuards(AuthCookieGuard, WorkspaceRoleGuard)
export class IncidentsController {
  constructor(
    @Inject(AlertsService) private readonly alertsService: AlertsService,
  ) {}

  @Get()
  @RequireWorkspaceRole("VIEWER")
  async list(
    @CurrentWorkspace() ctx: WorkspaceMembershipContext,
    @Query(new ZodValidationPipe(IncidentQuerySchema))
    query: IncidentQueryInput,
  ): Promise<IncidentSummary[]> {
    return this.alertsService.listIncidents(ctx.workspaceId, query);
  }

  @Get(":incidentId")
  @RequireWorkspaceRole("VIEWER")
  async get(
    @CurrentWorkspace() ctx: WorkspaceMembershipContext,
    @Param("incidentId") incidentId: string,
  ): Promise<IncidentSummary> {
    return this.alertsService.getIncident(ctx.workspaceId, incidentId);
  }

  @Post(":incidentId/acknowledge")
  @RequireWorkspaceRole("OPERATOR")
  @HttpCode(HttpStatus.OK)
  async acknowledge(
    @CurrentWorkspace() ctx: WorkspaceMembershipContext,
    @CurrentUser() user: UserPrincipal,
    @Param("incidentId") incidentId: string,
    @Body(new ZodValidationPipe(TransitionIncidentSchema))
    body: TransitionIncidentInput = {},
  ): Promise<IncidentSummary> {
    return this.alertsService.acknowledgeIncident(
      ctx.workspaceId,
      incidentId,
      user.id,
      body,
      "web",
    );
  }

  @Post(":incidentId/resolve")
  @RequireWorkspaceRole("OPERATOR")
  @HttpCode(HttpStatus.OK)
  async resolve(
    @CurrentWorkspace() ctx: WorkspaceMembershipContext,
    @CurrentUser() user: UserPrincipal,
    @Param("incidentId") incidentId: string,
    @Body(new ZodValidationPipe(TransitionIncidentSchema))
    body: TransitionIncidentInput = {},
  ): Promise<IncidentSummary> {
    return this.alertsService.resolveIncident(
      ctx.workspaceId,
      incidentId,
      user.id,
      body,
      "web",
    );
  }

  @Get(":incidentId/audit")
  @RequireWorkspaceRole("VIEWER")
  async audit(
    @CurrentWorkspace() ctx: WorkspaceMembershipContext,
    @Param("incidentId") incidentId: string,
  ): Promise<AuditLogEntry[]> {
    return this.alertsService.listIncidentAudit(ctx.workspaceId, incidentId);
  }
}
