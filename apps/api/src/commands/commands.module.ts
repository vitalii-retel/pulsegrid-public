import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { DevicesModule } from "../devices/devices.module.js";
import { WorkspacesModule } from "../workspaces/workspaces.module.js";
import { CommandsController } from "./commands.controller.js";
import { CommandsService } from "./commands.service.js";
import { DeviceCommandsController } from "./device-commands.controller.js";

@Module({
  imports: [AuthModule, DevicesModule, WorkspacesModule],
  controllers: [CommandsController, DeviceCommandsController],
  providers: [CommandsService],
  exports: [CommandsService],
})
export class CommandsModule {}
