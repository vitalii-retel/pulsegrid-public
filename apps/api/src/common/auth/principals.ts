import {
  createParamDecorator,
  SetMetadata,
  type ExecutionContext,
} from "@nestjs/common";
import type { Request } from "express";
import type { WorkspaceRole } from "@pulsegrid/shared";

export interface UserPrincipal {
  id: string;
  email: string;
  name: string;
  isDemo: boolean;
  sessionId: string;
}

export interface DevicePrincipal {
  deviceId: string;
  workspaceId: string;
  slug: string;
  name: string;
  keyId: string;
  keyPrefix: string;
}

export interface McpPrincipal {
  tokenId: string | null;
  tokenPrefix: string | null;
  workspaceId: string;
  workspaceName: string;
  workspaceSlug: string;
  userId: string;
  userEmail: string;
  userName: string;
  role: WorkspaceRole;
  tokenRoleScope: WorkspaceRole;
}

export interface WorkspaceMembershipContext {
  workspaceId: string;
  role: WorkspaceRole;
}

export interface AuthenticatedRequest extends Request {
  user?: UserPrincipal;
  device?: DevicePrincipal;
  workspaceMembership?: WorkspaceMembershipContext;
  cookies: Record<string, string | undefined>;
}

export const WORKSPACE_ROLE_METADATA_KEY = "pulsegrid:requiredWorkspaceRole";

export const RequireWorkspaceRole = (role: WorkspaceRole) =>
  SetMetadata(WORKSPACE_ROLE_METADATA_KEY, role);

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): UserPrincipal => {
    const request = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!request.user) {
      throw new Error("CurrentUser used on an unauthenticated route");
    }
    return request.user;
  },
);

export const CurrentDevice = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): DevicePrincipal => {
    const request = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!request.device) {
      throw new Error("CurrentDevice used on an unauthenticated device route");
    }
    return request.device;
  },
);

export const CurrentWorkspace = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): WorkspaceMembershipContext => {
    const request = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!request.workspaceMembership) {
      throw new Error(
        "CurrentWorkspace used without WorkspaceRoleGuard protection",
      );
    }
    return request.workspaceMembership;
  },
);
