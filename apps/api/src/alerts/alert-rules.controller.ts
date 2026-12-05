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
  Query,
  UseGuards,
} from "@nestjs/common";
import {
  AlertRuleQuerySchema,
  CreateAlertRuleSchema,
  UpdateAlertRuleSchema,
  type AlertRuleQueryInput,
  type AlertRuleSummary,
  type CreateAlertRuleParsed,
  type UpdateAlertRuleInput,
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

@Controller("workspaces/:workspaceId/alert-rules")
@UseGuards(AuthCookieGuard, WorkspaceRoleGuard)
export class AlertRulesController {
  constructor(
    @Inject(AlertsService) private readonly alertsService: AlertsService,
  ) {}

  @Get()
  @RequireWorkspaceRole("VIEWER")
  async list(
    @CurrentWorkspace() ctx: WorkspaceMembershipContext,
    @Query(new ZodValidationPipe(AlertRuleQuerySchema))
    query: AlertRuleQueryInput,
  ): Promise<AlertRuleSummary[]> {
    return this.alertsService.listRules(ctx.workspaceId, query);
  }

  @Post()
  @RequireWorkspaceRole("OPERATOR")
  @HttpCode(HttpStatus.CREATED)
  async create(
    @CurrentWorkspace() ctx: WorkspaceMembershipContext,
    @CurrentUser() user: UserPrincipal,
    @Body(new ZodValidationPipe(CreateAlertRuleSchema))
    body: CreateAlertRuleParsed,
  ): Promise<AlertRuleSummary> {
    return this.alertsService.createRule(ctx.workspaceId, user.id, body, "web");
  }

  @Get(":ruleId")
  @RequireWorkspaceRole("VIEWER")
  async get(
    @CurrentWorkspace() ctx: WorkspaceMembershipContext,
    @Param("ruleId") ruleId: string,
  ): Promise<AlertRuleSummary> {
    return this.alertsService.getRule(ctx.workspaceId, ruleId);
  }

  @Patch(":ruleId")
  @RequireWorkspaceRole("OPERATOR")
  async update(
    @CurrentWorkspace() ctx: WorkspaceMembershipContext,
    @CurrentUser() user: UserPrincipal,
    @Param("ruleId") ruleId: string,
    @Body(new ZodValidationPipe(UpdateAlertRuleSchema))
    body: UpdateAlertRuleInput,
  ): Promise<AlertRuleSummary> {
    return this.alertsService.updateRule(
      ctx.workspaceId,
      ruleId,
      user.id,
      body,
      "web",
    );
  }

  @Delete(":ruleId")
  @RequireWorkspaceRole("OPERATOR")
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @CurrentWorkspace() ctx: WorkspaceMembershipContext,
    @CurrentUser() user: UserPrincipal,
    @Param("ruleId") ruleId: string,
  ): Promise<void> {
    await this.alertsService.deleteRule(ctx.workspaceId, ruleId, user.id, "web");
  }
}
