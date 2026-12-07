import {
  ConflictException,
  Inject,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { randomBytes } from "node:crypto";
import type {
  AuthSessionResponse,
  LoginInput,
  RegisterInput,
} from "@pulsegrid/shared";
import { AuditService } from "../audit/audit.service.js";
import type { UserPrincipal } from "../common/auth/principals.js";
import { APP_CONFIG_TOKEN, type AppConfig } from "../config/env.js";
import { DemoSeedService } from "../demo/demo-seed.service.js";
import { PrismaService } from "../prisma/prisma.service.js";
import {
  GoogleOAuthError,
  type GoogleProfile,
} from "./google-oauth.service.js";
import { PasswordService } from "./password.service.js";
import { TokenService } from "./token.service.js";

export interface RequestMeta {
  userAgent?: string;
  ipAddress?: string;
}

export interface AuthTokenBundle {
  sessionResponse: AuthSessionResponse;
  accessToken: string;
  refreshToken: string;
}

function slugifyWorkspace(raw: string): string {
  const base = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  const suffix = randomBytes(3).toString("hex");
  return `${base || "workspace"}-${suffix}`;
}

const GENERIC_AUTH_ERROR = "Invalid email or password";

@Injectable()
export class AuthService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(PasswordService) private readonly passwordService: PasswordService,
    @Inject(TokenService) private readonly tokenService: TokenService,
    @Inject(AuditService) private readonly auditService: AuditService,
    @Inject(DemoSeedService) private readonly demoSeedService: DemoSeedService,
    @Inject(APP_CONFIG_TOKEN) private readonly config: AppConfig,
  ) {}

  async register(
    input: RegisterInput,
    meta: RequestMeta = {},
  ): Promise<AuthTokenBundle> {
    const db = this.prisma.client;
    const existing = await db.user.findUnique({
      where: { email: input.email },
      select: { id: true },
    });

    if (existing) {
      throw new ConflictException("An account with this email already exists");
    }

    const passwordHash = await this.passwordService.hash(input.password);
    const workspaceName = input.workspaceName ?? `${input.name}'s Workspace`;
    const workspaceSlug = slugifyWorkspace(workspaceName);

    const { user, workspace } = await db.$transaction(async (tx) => {
      const createdUser = await tx.user.create({
        data: {
          email: input.email,
          name: input.name,
          passwordHash,
          isDemo: false,
        },
      });

      const createdWorkspace = await tx.workspace.create({
        data: {
          slug: workspaceSlug,
          name: workspaceName,
          isDemo: false,
        },
      });

      await tx.membership.create({
        data: {
          workspaceId: createdWorkspace.id,
          userId: createdUser.id,
          role: "OWNER",
        },
      });

      return { user: createdUser, workspace: createdWorkspace };
    });

    const tokens = await this.issueSession(user.id, meta);

    await this.auditService.record({
      workspaceId: workspace.id,
      actorUserId: user.id,
      channel: "web",
      action: "auth.registered",
      targetType: "user",
      targetId: user.id,
    });

    const sessionResponse = await this.getSessionResponse(
      user.id,
      workspace.id,
    );

    return {
      sessionResponse,
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
    };
  }

  async login(
    input: LoginInput,
    meta: RequestMeta = {},
  ): Promise<AuthTokenBundle> {
    const user = await this.prisma.client.user.findUnique({
      where: { email: input.email },
    });

    if (!user || !user.passwordHash) {
      await this.passwordService.verifyDummy(input.password);
      throw new UnauthorizedException(GENERIC_AUTH_ERROR);
    }

    const passwordValid = await this.passwordService.verify(
      input.password,
      user.passwordHash,
    );
    if (!passwordValid) {
      throw new UnauthorizedException(GENERIC_AUTH_ERROR);
    }

    const tokens = await this.issueSession(user.id, meta);
    const sessionResponse = await this.getSessionResponse(user.id);

    await this.auditService.record({
      workspaceId: sessionResponse.activeWorkspaceId,
      actorUserId: user.id,
      channel: "web",
      action: "auth.logged_in",
      targetType: "session",
      targetId: tokens.sessionId,
    });

    return {
      sessionResponse,
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
    };
  }

  async authenticateWithGoogle(
    profile: GoogleProfile,
    meta: RequestMeta = {},
    nextPath = "/",
  ): Promise<AuthTokenBundle> {
    if (!profile.emailVerified) {
      throw new GoogleOAuthError(
        "google_unverified_email",
        "Your Google account email address must be verified to sign in.",
        nextPath,
      );
    }

    const db = this.prisma.client;
    const normalizedEmail = profile.email.trim().toLowerCase();

    let user = await db.user.findUnique({
      where: { googleSub: profile.sub },
    });

    let preferredWorkspaceId: string | undefined;
    let auditAction = "auth.google_logged_in";

    if (!user) {
      const existingByEmail = await db.user.findUnique({
        where: { email: normalizedEmail },
      });

      if (existingByEmail) {
        if (
          existingByEmail.googleSub &&
          existingByEmail.googleSub !== profile.sub
        ) {
          throw new GoogleOAuthError(
            "google_account_conflict",
            "This email is already linked to a different Google account.",
            nextPath,
          );
        }

        user = await db.user.update({
          where: { id: existingByEmail.id },
          data: { googleSub: profile.sub },
        });
        auditAction = "auth.google_linked";
      } else {
        const workspaceName = `${profile.name}'s Workspace`;
        const workspaceSlug = slugifyWorkspace(workspaceName);

        const created = await db.$transaction(async (tx) => {
          const createdUser = await tx.user.create({
            data: {
              email: normalizedEmail,
              name: profile.name,
              passwordHash: null,
              googleSub: profile.sub,
              isDemo: false,
            },
          });

          const createdWorkspace = await tx.workspace.create({
            data: {
              slug: workspaceSlug,
              name: workspaceName,
              isDemo: false,
            },
          });

          await tx.membership.create({
            data: {
              workspaceId: createdWorkspace.id,
              userId: createdUser.id,
              role: "OWNER",
            },
          });

          return { user: createdUser, workspace: createdWorkspace };
        });

        user = created.user;
        preferredWorkspaceId = created.workspace.id;
        auditAction = "auth.google_registered";
      }
    }

    const tokens = await this.issueSession(user.id, meta);
    const sessionResponse = await this.getSessionResponse(
      user.id,
      preferredWorkspaceId,
    );

    await this.auditService.record({
      workspaceId: sessionResponse.activeWorkspaceId,
      actorUserId: user.id,
      channel: "web",
      action: auditAction,
      targetType: "user",
      targetId: user.id,
    });

    return {
      sessionResponse,
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
    };
  }

  async launchDemo(meta: RequestMeta = {}): Promise<AuthTokenBundle> {
    const seeded = await this.demoSeedService.ensureDemoWorkspace();
    const tokens = await this.issueSession(seeded.userId, meta);
    const sessionResponse = await this.getSessionResponse(
      seeded.userId,
      seeded.workspaceId,
    );

    await this.auditService.record({
      workspaceId: seeded.workspaceId,
      actorUserId: seeded.userId,
      channel: "web",
      action: "auth.demo_launched",
      targetType: "workspace",
      targetId: seeded.workspaceId,
    });

    return {
      sessionResponse,
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
    };
  }

  async refresh(
    rawRefreshToken: string | undefined,
    meta: RequestMeta = {},
  ): Promise<AuthTokenBundle> {
    if (!rawRefreshToken) {
      throw new UnauthorizedException("Invalid or expired session");
    }

    const db = this.prisma.client;
    const tokenHash = this.tokenService.hashToken(rawRefreshToken);
    const existing = await db.session.findUnique({
      where: { refreshTokenHash: tokenHash },
      include: { user: true },
    });

    if (!existing) {
      throw new UnauthorizedException("Invalid or expired session");
    }

    const now = new Date();

    if (existing.rotatedAt !== null || existing.revokedAt !== null) {
      await db.session.updateMany({
        where: {
          tokenFamilyId: existing.tokenFamilyId,
          revokedAt: null,
        },
        data: { revokedAt: now },
      });

      await this.auditService.record({
        actorUserId: existing.userId,
        channel: "web",
        action: "auth.refresh_reuse_detected",
        targetType: "session_family",
        targetId: existing.tokenFamilyId,
      });

      throw new UnauthorizedException("Session revoked due to token reuse");
    }

    if (existing.expiresAt <= now) {
      await db.session.update({
        where: { id: existing.id },
        data: { revokedAt: now },
      });
      throw new UnauthorizedException("Invalid or expired session");
    }

    const nextRefreshToken = this.tokenService.generateRefreshToken();
    const nextRefreshHash = this.tokenService.hashToken(nextRefreshToken);
    const expiresAt = new Date(
      now.getTime() + this.config.refreshTokenTtlSeconds * 1000,
    );

    const nextSession = await db.$transaction(async (tx) => {
      const created = await tx.session.create({
        data: {
          userId: existing.userId,
          tokenFamilyId: existing.tokenFamilyId,
          refreshTokenHash: nextRefreshHash,
          expiresAt,
          userAgent: meta.userAgent ?? existing.userAgent,
          ipAddress: meta.ipAddress ?? existing.ipAddress,
        },
      });

      await tx.session.update({
        where: { id: existing.id },
        data: {
          rotatedAt: now,
          replacedBySessionId: created.id,
        },
      });

      return created;
    });

    const accessToken = await this.tokenService.signAccessToken({
      sub: existing.userId,
      sid: nextSession.id,
    });
    const sessionResponse = await this.getSessionResponse(existing.userId);

    return {
      sessionResponse,
      accessToken,
      refreshToken: nextRefreshToken,
    };
  }

  async logout(
    rawRefreshToken: string | undefined,
    rawAccessToken: string | undefined,
  ): Promise<void> {
    const db = this.prisma.client;
    const now = new Date();
    let actorUserId: string | null = null;
    let revokedSessionId: string | null = null;

    if (rawRefreshToken) {
      const tokenHash = this.tokenService.hashToken(rawRefreshToken);
      const session = await db.session.findUnique({
        where: { refreshTokenHash: tokenHash },
      });
      if (session && session.revokedAt === null) {
        await db.session.update({
          where: { id: session.id },
          data: { revokedAt: now },
        });
        actorUserId = session.userId;
        revokedSessionId = session.id;
      }
    }

    if (rawAccessToken) {
      const claims = await this.tokenService.verifyAccessToken(rawAccessToken);
      if (claims) {
        await db.session.updateMany({
          where: { id: claims.sid, revokedAt: null },
          data: { revokedAt: now },
        });
        actorUserId ??= claims.sub;
        revokedSessionId ??= claims.sid;
      }
    }

    if (actorUserId && revokedSessionId) {
      await this.auditService.record({
        actorUserId,
        channel: "web",
        action: "auth.logged_out",
        targetType: "session",
        targetId: revokedSessionId,
      });
    }
  }

  async authenticateAccessToken(token: string): Promise<UserPrincipal | null> {
    const claims = await this.tokenService.verifyAccessToken(token);
    if (!claims) {
      return null;
    }

    const session = await this.prisma.client.session.findUnique({
      where: { id: claims.sid },
      include: { user: true },
    });

    if (
      !session ||
      session.userId !== claims.sub ||
      session.revokedAt !== null ||
      session.rotatedAt !== null ||
      session.expiresAt <= new Date()
    ) {
      return null;
    }

    return {
      id: session.user.id,
      email: session.user.email,
      name: session.user.name,
      isDemo: session.user.isDemo,
      sessionId: session.id,
    };
  }

  async getSessionResponse(
    userId: string,
    preferredWorkspaceId?: string,
  ): Promise<AuthSessionResponse> {
    const user = await this.prisma.client.user.findUnique({
      where: { id: userId },
      include: {
        memberships: {
          include: { workspace: true },
          orderBy: { createdAt: "asc" },
        },
      },
    });

    if (!user) {
      throw new UnauthorizedException("User not found");
    }

    const workspaces = user.memberships.map((m) => ({
      id: m.workspace.id,
      slug: m.workspace.slug,
      name: m.workspace.name,
      isDemo: m.workspace.isDemo,
      role: m.role,
      createdAt: m.workspace.createdAt.toISOString(),
    }));

    const activeWorkspaceId =
      preferredWorkspaceId &&
      workspaces.some((w) => w.id === preferredWorkspaceId)
        ? preferredWorkspaceId
        : (workspaces[0]?.id ?? null);

    return {
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        isDemo: user.isDemo,
        createdAt: user.createdAt.toISOString(),
      },
      workspaces,
      activeWorkspaceId,
    };
  }

  private async issueSession(
    userId: string,
    meta: RequestMeta,
  ): Promise<{ sessionId: string; accessToken: string; refreshToken: string }> {
    const refreshToken = this.tokenService.generateRefreshToken();
    const refreshTokenHash = this.tokenService.hashToken(refreshToken);
    const tokenFamilyId = this.tokenService.generateTokenFamilyId();
    const expiresAt = new Date(
      Date.now() + this.config.refreshTokenTtlSeconds * 1000,
    );

    const session = await this.prisma.client.session.create({
      data: {
        userId,
        tokenFamilyId,
        refreshTokenHash,
        expiresAt,
        userAgent: meta.userAgent,
        ipAddress: meta.ipAddress,
      },
    });

    const accessToken = await this.tokenService.signAccessToken({
      sub: userId,
      sid: session.id,
    });

    return {
      sessionId: session.id,
      accessToken,
      refreshToken,
    };
  }
}
