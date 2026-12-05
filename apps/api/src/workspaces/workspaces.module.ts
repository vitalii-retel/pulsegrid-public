import { Global, Module } from "@nestjs/common";
import { WorkspaceRoleGuard } from "./workspace-role.guard.js";
import { WorkspacesController } from "./workspaces.controller.js";
import { WorkspacesService } from "./workspaces.service.js";

@Global()
@Module({
  controllers: [WorkspacesController],
  providers: [WorkspacesService, WorkspaceRoleGuard],
  exports: [WorkspacesService, WorkspaceRoleGuard],
})
export class WorkspacesModule {}
