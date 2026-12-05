import { Controller, Get, UseGuards } from "@nestjs/common";
import type { DevicePrincipalResponse } from "@pulsegrid/shared";
import {
  CurrentDevice,
  type DevicePrincipal,
} from "../common/auth/principals.js";
import { DeviceApiKeyGuard } from "./device-api-key.guard.js";

@Controller("device")
export class DeviceAuthController {
  @Get("me")
  @UseGuards(DeviceApiKeyGuard)
  me(@CurrentDevice() device: DevicePrincipal): DevicePrincipalResponse {
    return {
      deviceId: device.deviceId,
      workspaceId: device.workspaceId,
      slug: device.slug,
      name: device.name,
      keyId: device.keyId,
      keyPrefix: device.keyPrefix,
    };
  }
}
