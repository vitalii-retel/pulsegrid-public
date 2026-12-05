import {
  BadRequestException,
  Inject,
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { WorkspaceRole } from "@pulsegrid/shared";
import {
  WORKSPACE_ROLE_METADATA_KEY,
  type AuthenticatedRequest,
} from "../common/auth/principals.js";
import { WorkspacesService } from "./workspaces.service.js";

@Injectable()
export class WorkspaceRoleGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(WorkspacesService)
    private readonly workspacesService: WorkspacesService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!request.user) {
      throw new UnauthorizedException("Authentication required");
    }

    const rawWorkspaceId = request.params?.workspaceId;
    const workspaceId =
      typeof rawWorkspaceId === "string" ? rawWorkspaceId : undefined;
    if (!workspaceId) {
      throw new BadRequestException("Missing workspaceId route parameter");
    }

    const requiredRole =
      this.reflector.getAllAndOverride<WorkspaceRole>(
        WORKSPACE_ROLE_METADATA_KEY,
        [context.getHandler(), context.getClass()],
      ) ?? "VIEWER";

    const membership = await this.workspacesService.assertMembership(
      request.user.id,
      workspaceId,
      requiredRole,
    );

    request.workspaceMembership = membership;
    return true;
  }
}
