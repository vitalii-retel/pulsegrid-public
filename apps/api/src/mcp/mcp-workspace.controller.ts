import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  Res,
  UseGuards,
} from "@nestjs/common";
import type { Response } from "express";
import { z } from "zod";
import {
  CreateMcpAccessTokenSchema,
  type CreateMcpAccessTokenParsed,
} from "@pulsegrid/shared";
import { AuthCookieGuard } from "../auth/auth-cookie.guard.js";
import {
  CurrentUser,
  CurrentWorkspace,
  RequireWorkspaceRole,
  type McpPrincipal,
  type UserPrincipal,
  type WorkspaceMembershipContext,
} from "../common/auth/principals.js";
import { ZodValidationPipe } from "../common/pipes/zod-validation.pipe.js";
import { WorkspaceRoleGuard } from "../workspaces/workspace-role.guard.js";
import { WorkspacesService } from "../workspaces/workspaces.service.js";
import { McpServerService } from "./mcp-server.service.js";
import { McpTokensService } from "./mcp-tokens.service.js";
import {
  McpWidgetsService,
  type PulseGridWidgetId,
} from "./mcp-widgets.service.js";

const PreviewToolCallSchema = z.object({
  name: z.string().trim().min(1).max(80),
  arguments: z.record(z.string(), z.unknown()).optional().default({}),
});
type PreviewToolCallInput = z.infer<typeof PreviewToolCallSchema>;

@Controller("workspaces/:workspaceId/mcp")
@UseGuards(AuthCookieGuard, WorkspaceRoleGuard)
export class McpWorkspaceController {
  constructor(
    @Inject(McpTokensService) private readonly tokensService: McpTokensService,
    @Inject(McpServerService) private readonly serverService: McpServerService,
    @Inject(McpWidgetsService)
    private readonly widgetsService: McpWidgetsService,
    @Inject(WorkspacesService)
    private readonly workspacesService: WorkspacesService,
  ) {}

  @Get("catalog")
  @RequireWorkspaceRole("VIEWER")
  async getCatalog(@CurrentWorkspace() workspace: WorkspaceMembershipContext) {
    return this.serverService.getCatalog(workspace.workspaceId, workspace.role);
  }

  @Get("tokens")
  @RequireWorkspaceRole("VIEWER")
  async listTokens(
    @CurrentWorkspace() workspace: WorkspaceMembershipContext,
    @CurrentUser() user: UserPrincipal,
  ) {
    const tokens = await this.tokensService.listTokens(
      workspace.workspaceId,
      user.id,
      workspace.role,
    );
    return { tokens };
  }

  @Post("tokens")
  @RequireWorkspaceRole("VIEWER")
  async createToken(
    @CurrentWorkspace() workspace: WorkspaceMembershipContext,
    @CurrentUser() user: UserPrincipal,
    @Body(new ZodValidationPipe(CreateMcpAccessTokenSchema))
    body: CreateMcpAccessTokenParsed,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader("Cache-Control", "no-store");
    return this.tokensService.createToken(
      workspace.workspaceId,
      user.id,
      workspace.role,
      body,
    );
  }

  @Delete("tokens/:tokenId")
  @HttpCode(HttpStatus.OK)
  @RequireWorkspaceRole("VIEWER")
  async revokeToken(
    @CurrentWorkspace() workspace: WorkspaceMembershipContext,
    @CurrentUser() user: UserPrincipal,
    @Param("tokenId") tokenId: string,
  ) {
    const token = await this.tokensService.revokeToken(
      workspace.workspaceId,
      tokenId,
      user.id,
      workspace.role,
    );
    return { token };
  }

  @Get("widgets/:widgetId/html")
  @RequireWorkspaceRole("VIEWER")
  getWidgetHtml(
    @Param("widgetId") widgetId: string,
    @Res() res: Response,
  ): void {
    if (widgetId !== "fleet-status" && widgetId !== "device-card") {
      throw new BadRequestException("Unknown widgetId");
    }
    const html = this.widgetsService.getWidgetHtml(
      widgetId as PulseGridWidgetId,
    );
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:;",
    );
    res.setHeader("Cache-Control", "no-store");
    res.status(200).send(html);
  }

  @Post("preview/call-tool")
  @HttpCode(HttpStatus.OK)
  @RequireWorkspaceRole("VIEWER")
  async previewCallTool(
    @CurrentWorkspace() workspace: WorkspaceMembershipContext,
    @CurrentUser() user: UserPrincipal,
    @Body(new ZodValidationPipe(PreviewToolCallSchema))
    body: PreviewToolCallInput,
  ) {
    const overview = await this.workspacesService.getOverview(
      workspace.workspaceId,
      workspace.role,
    );

    const principal: McpPrincipal = {
      tokenId: null,
      tokenPrefix: null,
      workspaceId: workspace.workspaceId,
      workspaceName: overview.workspace.name,
      workspaceSlug: overview.workspace.slug,
      userId: user.id,
      userEmail: user.email,
      userName: user.name,
      role: workspace.role,
      tokenRoleScope: workspace.role,
    };

    return this.serverService.executeToolForPrincipal(
      principal,
      body.name,
      body.arguments,
    );
  }
}
