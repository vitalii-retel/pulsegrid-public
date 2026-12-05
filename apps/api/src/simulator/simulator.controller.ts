import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  UseGuards,
} from "@nestjs/common";
import {
  SimulatorScenarioTriggerSchema,
  SimulatorStartSchema,
  type SimulatorScenarioResult,
  type SimulatorScenarioTriggerInput,
  type SimulatorStartInput,
  type SimulatorStatus,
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
import { SimulatorService } from "./simulator.service.js";

@Controller("workspaces/:workspaceId/simulator")
@UseGuards(AuthCookieGuard, WorkspaceRoleGuard)
export class SimulatorController {
  constructor(
    @Inject(SimulatorService)
    private readonly simulatorService: SimulatorService,
  ) {}

  @Get("status")
  @RequireWorkspaceRole("VIEWER")
  getStatus(
    @CurrentWorkspace() ctx: WorkspaceMembershipContext,
  ): SimulatorStatus {
    return this.simulatorService.getStatus(ctx.workspaceId);
  }

  @Post("start")
  @RequireWorkspaceRole("OPERATOR")
  @HttpCode(HttpStatus.OK)
  async start(
    @CurrentWorkspace() ctx: WorkspaceMembershipContext,
    @CurrentUser() user: UserPrincipal,
    @Body(new ZodValidationPipe(SimulatorStartSchema.optional()))
    body?: SimulatorStartInput,
  ): Promise<SimulatorStatus> {
    return this.simulatorService.start(ctx.workspaceId, user.id, body ?? {});
  }

  @Post("stop")
  @RequireWorkspaceRole("OPERATOR")
  @HttpCode(HttpStatus.OK)
  async stop(
    @CurrentWorkspace() ctx: WorkspaceMembershipContext,
    @CurrentUser() user: UserPrincipal,
  ): Promise<SimulatorStatus> {
    return this.simulatorService.stop(ctx.workspaceId, user.id);
  }

  @Post("scenario")
  @RequireWorkspaceRole("OPERATOR")
  @HttpCode(HttpStatus.OK)
  async triggerScenario(
    @CurrentWorkspace() ctx: WorkspaceMembershipContext,
    @CurrentUser() user: UserPrincipal,
    @Body(new ZodValidationPipe(SimulatorScenarioTriggerSchema))
    body: SimulatorScenarioTriggerInput,
  ): Promise<SimulatorScenarioResult> {
    return this.simulatorService.triggerScenario(
      ctx.workspaceId,
      user.id,
      body,
    );
  }
}
