import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { WorkspacesModule } from "../workspaces/workspaces.module.js";
import { AlertRulesController } from "./alert-rules.controller.js";
import { AlertsService } from "./alerts.service.js";
import { IncidentsController } from "./incidents.controller.js";

@Module({
  imports: [AuthModule, WorkspacesModule],
  controllers: [AlertRulesController, IncidentsController],
  providers: [AlertsService],
  exports: [AlertsService],
})
export class AlertsModule {}
