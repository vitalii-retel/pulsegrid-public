import { Global, Module } from "@nestjs/common";
import { WorkspacesModule } from "../workspaces/workspaces.module.js";
import { StreamController } from "./stream.controller.js";
import { WorkspaceEventBus } from "./workspace-event-bus.service.js";

@Global()
@Module({
  imports: [WorkspacesModule],
  controllers: [StreamController],
  providers: [WorkspaceEventBus],
  exports: [WorkspaceEventBus],
})
export class StreamModule {}
