import { Module } from "@nestjs/common";
import { AlertsModule } from "../alerts/alerts.module.js";
import { DevicesModule } from "../devices/devices.module.js";
import { WorkspacesModule } from "../workspaces/workspaces.module.js";
import { IngestController } from "./ingest.controller.js";
import { TelemetryController } from "./telemetry.controller.js";
import { TelemetryIngestionService } from "./telemetry-ingestion.service.js";
import { TelemetryQueryService } from "./telemetry-query.service.js";

@Module({
  imports: [AlertsModule, DevicesModule, WorkspacesModule],
  controllers: [IngestController, TelemetryController],
  providers: [TelemetryIngestionService, TelemetryQueryService],
  exports: [TelemetryIngestionService, TelemetryQueryService],
})
export class TelemetryModule {}
