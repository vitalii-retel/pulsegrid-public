import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  UseGuards,
} from "@nestjs/common";
import {
  normalizeTelemetryIngestPayload,
  TelemetryIngestPayloadSchema,
  type TelemetryIngestPayload,
  type TelemetryIngestResponse,
} from "@pulsegrid/shared";
import {
  CurrentDevice,
  type DevicePrincipal,
} from "../common/auth/principals.js";
import { ZodValidationPipe } from "../common/pipes/zod-validation.pipe.js";
import { DeviceApiKeyGuard } from "../devices/device-api-key.guard.js";
import { TelemetryIngestionService } from "./telemetry-ingestion.service.js";

@Controller("ingest")
export class IngestController {
  constructor(
    @Inject(TelemetryIngestionService)
    private readonly ingestionService: TelemetryIngestionService,
  ) {}

  @Post("telemetry")
  @UseGuards(DeviceApiKeyGuard)
  @HttpCode(HttpStatus.OK)
  async ingestTelemetry(
    @CurrentDevice() device: DevicePrincipal,
    @Body(new ZodValidationPipe(TelemetryIngestPayloadSchema))
    body: TelemetryIngestPayload,
  ): Promise<TelemetryIngestResponse> {
    const readings = normalizeTelemetryIngestPayload(body);
    return this.ingestionService.ingest({
      deviceId: device.deviceId,
      workspaceId: device.workspaceId,
      readings,
      source: "device",
    });
  }
}
