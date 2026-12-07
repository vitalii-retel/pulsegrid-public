import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
} from "@nestjs/common";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import {
  MCP_ACCESS_TOKEN_PREFIX,
  MCP_OAUTH_SCOPES,
  hasMinimumWorkspaceRole,
  minWorkspaceRole,
  type McpOAuthApproveInput,
  type McpOAuthApproveResponse,
  type McpOAuthAuthorizeContextResponse,
  type WorkspaceRole,
} from "@pulsegrid/shared";
import { AuditService } from "../audit/audit.service.js";
import { TokenService } from "../auth/token.service.js";
import { APP_CONFIG_TOKEN, type AppConfig } from "../config/env.js";
import { PrismaService } from "../prisma/prisma.service.js";

const OAUTH_CLIENT_ID_PREFIX = "pg_oauth_client_";
const OAUTH_CODE_PREFIX = "pg_oauth_code_";
const OAUTH_REFRESH_TOKEN_PREFIX = "pg_mcp_rt_";

const OAUTH_CODE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const OAUTH_ACCESS_TOKEN_TTL_SECONDS = 3600; // 1 hour
const OAUTH_REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

export class OAuthProtocolError extends Error {
  constructor(
    readonly oauthError: string,
    readonly errorDescription: string,
    readonly statusCode = 400,
  ) {
    super(errorDescription);
    this.name = "OAuthProtocolError";
  }
}

export interface OAuthTokenResponse {
  access_token: string;
  token_type: "Bearer";
  expires_in: number;
  refresh_token: string;
  scope: string;
}

export interface OAuthRegisterClientResponse {
  client_id: string;
  client_name: string;
  redirect_uris: string[];
  grant_types: string[];
  response_types: string[];
  token_endpoint_auth_method: "none";
  client_id_issued_at: number;
}

function isAllowedRedirectUri(raw: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return false;
  }

  if (parsed.hash) {
    return false;
  }

  if (parsed.protocol === "https:") {
    return Boolean(parsed.hostname);
  }

  if (parsed.protocol === "http:") {
    const host = parsed.hostname.toLowerCase();
    return host === "localhost" || host === "127.0.0.1" || host === "[::1]";
  }

  return false;
}

function roleToScope(role: WorkspaceRole): string {
  switch (role) {
    case "OWNER":
      return "mcp:owner";
    case "OPERATOR":
      return "mcp:operator";
    case "VIEWER":
    default:
      return "mcp:viewer";
  }
}

function parseRequestedRoleScope(scopeRaw?: string | null): WorkspaceRole {
  if (!scopeRaw) return "OPERATOR";
  const tokens = scopeRaw
    .split(/\s+/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  if (tokens.includes("mcp:owner")) return "OWNER";
  if (tokens.includes("mcp:operator")) return "OPERATOR";
  if (tokens.includes("mcp:viewer")) return "VIEWER";
  return "OPERATOR";
}

function verifyPkceS256(verifier: string, expectedChallenge: string): boolean {
  if (verifier.length < 43 || verifier.length > 128) {
    return false;
  }
  const actual = createHash("sha256").update(verifier).digest("base64url");
  const actualBuf = Buffer.from(actual);
  const expectedBuf = Buffer.from(expectedChallenge);
  if (actualBuf.length !== expectedBuf.length) {
    return false;
  }
  return timingSafeEqual(actualBuf, expectedBuf);
}

@Injectable()
export class McpOAuthService {
  constructor(
    @Inject(APP_CONFIG_TOKEN) private readonly config: AppConfig,
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(TokenService) private readonly tokenService: TokenService,
    @Inject(AuditService) private readonly auditService: AuditService,
  ) {}

  getCanonicalOrigin(): string {
    return this.config.webOrigin.replace(/\/+$/, "");
  }

  getResourceUri(): string {
    return `${this.getCanonicalOrigin()}/mcp`;
  }

  getProtectedResourceMetadataUrl(): string {
    return `${this.getCanonicalOrigin()}/.well-known/oauth-protected-resource/mcp`;
  }

  getProtectedResourceMetadata() {
    const origin = this.getCanonicalOrigin();
    return {
      resource: `${origin}/mcp`,
      authorization_servers: [origin],
      bearer_methods_supported: ["header"],
      scopes_supported: [...MCP_OAUTH_SCOPES],
      resource_name: "PulseGrid MCP Server",
    };
  }

  getAuthorizationServerMetadata() {
    const origin = this.getCanonicalOrigin();
    return {
      issuer: origin,
      authorization_endpoint: `${origin}/oauth/authorize`,
      token_endpoint: `${origin}/oauth/token`,
      registration_endpoint: `${origin}/oauth/register`,
      revocation_endpoint: `${origin}/oauth/revoke`,
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
      scopes_supported: [...MCP_OAUTH_SCOPES],
      authorization_response_iss_parameter_supported: true,
    };
  }

  private validateResourceParameter(resource?: string | null): string | null {
    if (!resource || !resource.trim()) {
      return null;
    }
    const normalized = resource.trim().replace(/\/+$/, "");
    const origin = this.getCanonicalOrigin();
    const mcpUri = `${origin}/mcp`;
    if (normalized !== mcpUri && normalized !== origin) {
      throw new OAuthProtocolError(
        "invalid_target",
        `Unsupported resource indicator '${resource}'. Expected '${mcpUri}'.`,
        400,
      );
    }
    return mcpUri;
  }

  async registerClient(body: unknown): Promise<OAuthRegisterClientResponse> {
    if (!body || typeof body !== "object") {
      throw new OAuthProtocolError(
        "invalid_client_metadata",
        "Registration payload must be a JSON object.",
      );
    }

    const record = body as Record<string, unknown>;
    const rawRedirectUris = record.redirect_uris;
    if (!Array.isArray(rawRedirectUris) || rawRedirectUris.length === 0) {
      throw new OAuthProtocolError(
        "invalid_redirect_uri",
        "redirect_uris must be a non-empty array of HTTPS or localhost URLs.",
      );
    }

    const redirectUris: string[] = [];
    for (const item of rawRedirectUris) {
      if (typeof item !== "string" || !isAllowedRedirectUri(item)) {
        throw new OAuthProtocolError(
          "invalid_redirect_uri",
          `Invalid redirect_uri: ${String(item)}. Must be https:// or loopback http:// without a fragment.`,
        );
      }
      if (!redirectUris.includes(item)) {
        redirectUris.push(item);
      }
    }

    const rawName =
      typeof record.client_name === "string" && record.client_name.trim()
        ? record.client_name.trim().slice(0, 80)
        : "MCP Client";

    const clientId = `${OAUTH_CLIENT_ID_PREFIX}${randomBytes(16).toString("base64url")}`;

    const created = await this.prisma.client.mcpOAuthClient.create({
      data: {
        clientId,
        clientName: rawName,
        redirectUris,
      },
    });

    return {
      client_id: created.clientId,
      client_name: created.clientName,
      redirect_uris: created.redirectUris,
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      client_id_issued_at: Math.floor(created.createdAt.getTime() / 1000),
    };
  }

  async getAuthorizeContext(params: {
    clientId?: string;
    redirectUri?: string;
    responseType?: string;
    codeChallenge?: string;
    codeChallengeMethod?: string;
    state?: string;
    scope?: string;
    resource?: string;
  }): Promise<McpOAuthAuthorizeContextResponse> {
    if (params.responseType !== "code") {
      throw new BadRequestException(
        "Unsupported response_type. Only 'code' is supported.",
      );
    }
    if (!params.clientId) {
      throw new BadRequestException("Missing client_id parameter.");
    }
    if (!params.redirectUri) {
      throw new BadRequestException("Missing redirect_uri parameter.");
    }
    if (
      !params.codeChallenge ||
      params.codeChallenge.length < 43 ||
      params.codeChallenge.length > 128
    ) {
      throw new BadRequestException(
        "Missing or invalid PKCE code_challenge parameter.",
      );
    }
    if (params.codeChallengeMethod !== "S256") {
      throw new BadRequestException(
        "Unsupported code_challenge_method. Only 'S256' is supported.",
      );
    }

    const client = await this.prisma.client.mcpOAuthClient.findUnique({
      where: { clientId: params.clientId },
    });
    if (!client) {
      throw new BadRequestException("Unknown OAuth client_id.");
    }
    if (!client.redirectUris.includes(params.redirectUri)) {
      throw new BadRequestException(
        "redirect_uri does not match any URI registered for this client.",
      );
    }

    let validatedResource: string | null;
    try {
      validatedResource = this.validateResourceParameter(params.resource);
    } catch (err) {
      throw new BadRequestException(
        err instanceof Error ? err.message : "Invalid resource parameter.",
      );
    }

    const requestedRoleScope = parseRequestedRoleScope(params.scope);
    const redirectHost = new URL(params.redirectUri).host;

    return {
      clientId: client.clientId,
      clientName: client.clientName,
      redirectUri: params.redirectUri,
      redirectHost,
      scope: roleToScope(requestedRoleScope),
      requestedRoleScope,
      state: params.state ?? null,
      resource: validatedResource,
      issuer: this.getCanonicalOrigin(),
    };
  }

  async approveAuthorization(
    actorUserId: string,
    input: McpOAuthApproveInput,
  ): Promise<McpOAuthApproveResponse> {
    const context = await this.getAuthorizeContext({
      clientId: input.clientId,
      redirectUri: input.redirectUri,
      responseType: "code",
      codeChallenge: input.codeChallenge,
      codeChallengeMethod: input.codeChallengeMethod,
      state: input.state,
      scope: input.scope,
      resource: input.resource,
    });

    const db = this.prisma.client;
    const membership = await db.membership.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId: input.workspaceId,
          userId: actorUserId,
        },
      },
      select: { role: true },
    });

    if (!membership) {
      throw new ForbiddenException(
        "You are not a member of the selected workspace.",
      );
    }

    if (!hasMinimumWorkspaceRole(membership.role, input.roleScope)) {
      throw new ForbiddenException(
        `Cannot authorize ${input.roleScope} MCP access with your ${membership.role} workspace role.`,
      );
    }

    const rawCode = `${OAUTH_CODE_PREFIX}${randomBytes(32).toString("base64url")}`;
    const codeHash = this.tokenService.hashToken(rawCode);
    const grantedScope = roleToScope(input.roleScope);
    const expiresAt = new Date(Date.now() + OAUTH_CODE_TTL_MS);

    const createdCode = await db.mcpOAuthAuthorizationCode.create({
      data: {
        codeHash,
        clientId: context.clientId,
        userId: actorUserId,
        workspaceId: input.workspaceId,
        roleScope: input.roleScope,
        redirectUri: context.redirectUri,
        codeChallenge: input.codeChallenge,
        resource: context.resource ?? this.getResourceUri(),
        scope: grantedScope,
        expiresAt,
      },
    });

    await this.auditService.record({
      workspaceId: input.workspaceId,
      actorUserId,
      channel: "web",
      action: "mcp_oauth.authorized",
      targetType: "mcp_oauth_client",
      targetId: createdCode.clientId,
      metadata: {
        clientName: context.clientName,
        roleScope: input.roleScope,
        scope: grantedScope,
      },
    });

    const redirect = new URL(context.redirectUri);
    redirect.searchParams.set("code", rawCode);
    if (context.state) {
      redirect.searchParams.set("state", context.state);
    }
    redirect.searchParams.set("iss", context.issuer);

    return { redirectUrl: redirect.toString() };
  }

  async handleTokenRequest(body: unknown): Promise<OAuthTokenResponse> {
    if (!body || typeof body !== "object") {
      throw new OAuthProtocolError(
        "invalid_request",
        "Token request body is required.",
      );
    }

    const params = body as Record<string, unknown>;
    const grantType =
      typeof params.grant_type === "string" ? params.grant_type : "";

    if (grantType === "authorization_code") {
      return this.exchangeAuthorizationCode(params);
    }
    if (grantType === "refresh_token") {
      return this.exchangeRefreshToken(params);
    }

    throw new OAuthProtocolError(
      "unsupported_grant_type",
      "Only authorization_code and refresh_token grant types are supported.",
    );
  }

  private async mintOAuthTokenPair(params: {
    clientId: string;
    clientName: string;
    userId: string;
    workspaceId: string;
    roleScope: WorkspaceRole;
    scope: string;
  }): Promise<OAuthTokenResponse> {
    const db = this.prisma.client;

    const membership = await db.membership.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId: params.workspaceId,
          userId: params.userId,
        },
      },
      select: { role: true },
    });

    if (!membership) {
      throw new OAuthProtocolError(
        "invalid_grant",
        "Workspace membership is no longer active.",
      );
    }

    const effectiveRoleScope = minWorkspaceRole(
      params.roleScope,
      membership.role,
    );
    const effectiveScope = roleToScope(effectiveRoleScope);

    const accessGenerated = this.tokenService.generateMcpAccessToken();
    const accessExpiresAt = new Date(
      Date.now() + OAUTH_ACCESS_TOKEN_TTL_SECONDS * 1000,
    );

    const rawRefreshToken = `${OAUTH_REFRESH_TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
    const refreshTokenHash = this.tokenService.hashToken(rawRefreshToken);
    const refreshExpiresAt = new Date(Date.now() + OAUTH_REFRESH_TOKEN_TTL_MS);

    await db.mcpAccessToken.create({
      data: {
        workspaceId: params.workspaceId,
        userId: params.userId,
        name: `OAuth: ${params.clientName}`.slice(0, 80),
        tokenPrefix: accessGenerated.tokenPrefix,
        tokenHash: accessGenerated.tokenHash,
        roleScope: effectiveRoleScope,
        expiresAt: accessExpiresAt,
      },
    });

    await db.mcpOAuthRefreshToken.create({
      data: {
        tokenHash: refreshTokenHash,
        clientId: params.clientId,
        userId: params.userId,
        workspaceId: params.workspaceId,
        roleScope: effectiveRoleScope,
        scope: effectiveScope,
        expiresAt: refreshExpiresAt,
      },
    });

    return {
      access_token: accessGenerated.plaintextToken,
      token_type: "Bearer",
      expires_in: OAUTH_ACCESS_TOKEN_TTL_SECONDS,
      refresh_token: rawRefreshToken,
      scope: effectiveScope,
    };
  }

  private async exchangeAuthorizationCode(
    params: Record<string, unknown>,
  ): Promise<OAuthTokenResponse> {
    const code = typeof params.code === "string" ? params.code.trim() : "";
    const clientId =
      typeof params.client_id === "string" ? params.client_id.trim() : "";
    const redirectUri =
      typeof params.redirect_uri === "string" ? params.redirect_uri.trim() : "";
    const codeVerifier =
      typeof params.code_verifier === "string"
        ? params.code_verifier.trim()
        : "";
    const resource =
      typeof params.resource === "string" ? params.resource.trim() : undefined;

    if (!code || !clientId || !redirectUri || !codeVerifier) {
      throw new OAuthProtocolError(
        "invalid_request",
        "code, client_id, redirect_uri, and code_verifier are required.",
      );
    }

    if (resource) {
      this.validateResourceParameter(resource);
    }

    const db = this.prisma.client;
    const codeHash = this.tokenService.hashToken(code);
    const authCode = await db.mcpOAuthAuthorizationCode.findUnique({
      where: { codeHash },
    });

    if (
      !authCode ||
      authCode.consumedAt !== null ||
      authCode.expiresAt <= new Date() ||
      authCode.clientId !== clientId ||
      authCode.redirectUri !== redirectUri
    ) {
      throw new OAuthProtocolError(
        "invalid_grant",
        "Authorization code is invalid, expired, or already used.",
      );
    }

    if (!verifyPkceS256(codeVerifier, authCode.codeChallenge)) {
      throw new OAuthProtocolError(
        "invalid_grant",
        "PKCE code_verifier verification failed.",
      );
    }

    const consumed = await db.mcpOAuthAuthorizationCode.updateMany({
      where: { id: authCode.id, consumedAt: null },
      data: { consumedAt: new Date() },
    });
    if (consumed.count !== 1) {
      throw new OAuthProtocolError(
        "invalid_grant",
        "Authorization code has already been redeemed.",
      );
    }

    const client = await db.mcpOAuthClient.findUnique({
      where: { clientId },
      select: { clientName: true },
    });

    return this.mintOAuthTokenPair({
      clientId,
      clientName: client?.clientName ?? "MCP Client",
      userId: authCode.userId,
      workspaceId: authCode.workspaceId,
      roleScope: authCode.roleScope,
      scope: authCode.scope,
    });
  }

  private async exchangeRefreshToken(
    params: Record<string, unknown>,
  ): Promise<OAuthTokenResponse> {
    const rawRefresh =
      typeof params.refresh_token === "string"
        ? params.refresh_token.trim()
        : "";
    const clientId =
      typeof params.client_id === "string" ? params.client_id.trim() : "";

    if (!rawRefresh || !clientId) {
      throw new OAuthProtocolError(
        "invalid_request",
        "refresh_token and client_id are required.",
      );
    }

    const db = this.prisma.client;
    const tokenHash = this.tokenService.hashToken(rawRefresh);
    const existing = await db.mcpOAuthRefreshToken.findUnique({
      where: { tokenHash },
    });

    if (
      !existing ||
      existing.revokedAt !== null ||
      existing.rotatedAt !== null ||
      existing.expiresAt <= new Date() ||
      existing.clientId !== clientId
    ) {
      throw new OAuthProtocolError(
        "invalid_grant",
        "Refresh token is invalid, expired, or revoked.",
      );
    }

    const rotated = await db.mcpOAuthRefreshToken.updateMany({
      where: { id: existing.id, rotatedAt: null, revokedAt: null },
      data: { rotatedAt: new Date() },
    });
    if (rotated.count !== 1) {
      throw new OAuthProtocolError(
        "invalid_grant",
        "Refresh token has already been rotated.",
      );
    }

    const client = await db.mcpOAuthClient.findUnique({
      where: { clientId },
      select: { clientName: true },
    });

    return this.mintOAuthTokenPair({
      clientId,
      clientName: client?.clientName ?? "MCP Client",
      userId: existing.userId,
      workspaceId: existing.workspaceId,
      roleScope: existing.roleScope,
      scope: existing.scope,
    });
  }

  async revokeToken(rawToken?: string): Promise<void> {
    if (!rawToken || !rawToken.trim()) {
      return;
    }
    const trimmed = rawToken.trim();
    const tokenHash = this.tokenService.hashToken(trimmed);
    const now = new Date();
    const db = this.prisma.client;

    if (trimmed.startsWith(OAUTH_REFRESH_TOKEN_PREFIX)) {
      await db.mcpOAuthRefreshToken.updateMany({
        where: { tokenHash, revokedAt: null },
        data: { revokedAt: now },
      });
      return;
    }

    if (trimmed.startsWith(MCP_ACCESS_TOKEN_PREFIX)) {
      await db.mcpAccessToken.updateMany({
        where: { tokenHash, revokedAt: null },
        data: { revokedAt: now },
      });
    }
  }
}
