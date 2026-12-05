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
  DeviceCommandAckSchema,
  DeviceCommandCompleteSchema,
  DeviceCommandPollQuerySchema,
  type DeviceCommandAckInput,
  type DeviceCommandCompleteInput,
  type DeviceCommandDetail,
  type DeviceCommandPollQueryInput,
  type PendingDeviceCommand,
} from "@pulsegrid/shared";
import {
  CurrentDevice,
  type DevicePrincipal,
} from "../common/auth/principals.js";
import { ZodValidationPipe } from "../common/pipes/zod-validation.pipe.js";
import { DeviceApiKeyGuard } from "../devices/device-api-key.guard.js";
import { CommandsService } from "./commands.service.js";

@Controller("device/commands")
@UseGuards(DeviceApiKeyGuard)
export class DeviceCommandsController {
  constructor(
    @Inject(CommandsService) private readonly commandsService: CommandsService,
  ) {}

  @Get("pending")
  async pollPending(
    @CurrentDevice() device: DevicePrincipal,
    @Query(new ZodValidationPipe(DeviceCommandPollQuerySchema))
    query: DeviceCommandPollQueryInput,
  ): Promise<PendingDeviceCommand[]> {
    return this.commandsService.pollPendingCommands(
      device.workspaceId,
      device.deviceId,
      query.limit ?? 20,
    );
  }

  @Post(":commandId/ack")
  @HttpCode(HttpStatus.OK)
  async ack(
    @CurrentDevice() device: DevicePrincipal,
    @Param("commandId") commandId: string,
    @Body(new ZodValidationPipe(DeviceCommandAckSchema))
    body: DeviceCommandAckInput = {},
  ): Promise<DeviceCommandDetail> {
    return this.commandsService.ackCommand(
      device.workspaceId,
      device.deviceId,
      commandId,
      body,
      "device",
    );
  }

  @Post(":commandId/complete")
  @HttpCode(HttpStatus.OK)
  async complete(
    @CurrentDevice() device: DevicePrincipal,
    @Param("commandId") commandId: string,
    @Body(new ZodValidationPipe(DeviceCommandCompleteSchema))
    body: DeviceCommandCompleteInput,
  ): Promise<DeviceCommandDetail> {
    return this.commandsService.completeCommand(
      device.workspaceId,
      device.deviceId,
      commandId,
      body,
      "device",
    );
  }
}
