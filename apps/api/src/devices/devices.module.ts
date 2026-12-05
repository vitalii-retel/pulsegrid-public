import { Module } from "@nestjs/common";
import { DeviceApiKeyGuard } from "./device-api-key.guard.js";
import { DeviceAuthController } from "./device-auth.controller.js";
import { DeviceKeysService } from "./device-keys.service.js";
import { DevicesController } from "./devices.controller.js";
import { DevicesService } from "./devices.service.js";

@Module({
  controllers: [DevicesController, DeviceAuthController],
  providers: [DevicesService, DeviceKeysService, DeviceApiKeyGuard],
  exports: [DevicesService, DeviceKeysService, DeviceApiKeyGuard],
})
export class DevicesModule {}
