import { Module } from "@nestjs/common";
import { AlertsModule } from "../alerts/alerts.module.js";
import { AuthModule } from "../auth/auth.module.js";
import { CommandsModule } from "../commands/commands.module.js";
import { DevicesModule } from "../devices/devices.module.js";
import { SimulatorModule } from "../simulator/simulator.module.js";
import { TelemetryModule } from "../telemetry/telemetry.module.js";
import { WorkspacesModule } from "../workspaces/workspaces.module.js";
import { McpOAuthWorkspaceController } from "./mcp-oauth-workspace.controller.js";
import { McpOAuthController } from "./mcp-oauth.controller.js";
import { McpOAuthService } from "./mcp-oauth.service.js";
import { McpServerService } from "./mcp-server.service.js";
import { McpTokensService } from "./mcp-tokens.service.js";
import { McpWidgetsService } from "./mcp-widgets.service.js";
import { McpWorkspaceController } from "./mcp-workspace.controller.js";
import { McpController } from "./mcp.controller.js";

@Module({
  imports: [
    AuthModule,
    WorkspacesModule,
    DevicesModule,
    TelemetryModule,
    AlertsModule,
    CommandsModule,
    SimulatorModule,
  ],
  controllers: [
    McpController,
    McpWorkspaceController,
    McpOAuthController,
    McpOAuthWorkspaceController,
  ],
  providers: [
    McpTokensService,
    McpOAuthService,
    McpWidgetsService,
    McpServerService,
  ],
  exports: [
    McpTokensService,
    McpOAuthService,
    McpWidgetsService,
    McpServerService,
  ],
})
export class McpModule {}
