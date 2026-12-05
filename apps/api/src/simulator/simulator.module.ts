import { Module } from "@nestjs/common";
import { TelemetryModule } from "../telemetry/telemetry.module.js";
import { WorkspacesModule } from "../workspaces/workspaces.module.js";
import { SimulatorController } from "./simulator.controller.js";
import { SimulatorService } from "./simulator.service.js";

@Module({
  imports: [TelemetryModule, WorkspacesModule],
  controllers: [SimulatorController],
  providers: [SimulatorService],
  exports: [SimulatorService],
})
export class SimulatorModule {}
