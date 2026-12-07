import { All, Controller, Inject, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import {
  McpOAuthService,
  OAuthProtocolError,
} from "./mcp-oauth.service.js";

function applyPublicOAuthHeaders(res: Response, methods = "GET, POST, OPTIONS") {
  res.removeHeader("Access-Control-Allow-Credentials");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", methods);
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type, Authorization, MCP-Protocol-Version",
  );
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Pragma", "no-cache");
}

function sendOAuthError(res: Response, error: unknown): void {
  if (error instanceof OAuthProtocolError) {
    res.status(error.statusCode).json({
      error: error.oauthError,
      error_description: error.errorDescription,
    });
    return;
  }
  res.status(500).json({
    error: "server_error",
    error_description: "Internal OAuth server error.",
  });
}

@Controller()
export class McpOAuthController {
  constructor(
    @Inject(McpOAuthService) private readonly oauthService: McpOAuthService,
  ) {}

  @All([
    ".well-known/oauth-protected-resource",
    ".well-known/oauth-protected-resource/mcp",
  ])
  handleProtectedResourceMetadata(
    @Req() req: Request,
    @Res() res: Response,
  ): void {
    applyPublicOAuthHeaders(res, "GET, OPTIONS");
    if (req.method === "OPTIONS") {
      res.status(204).end();
      return;
    }
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.setHeader("Allow", "GET, HEAD, OPTIONS");
      res.status(405).json({ error: "method_not_allowed" });
      return;
    }
    res.status(200).json(this.oauthService.getProtectedResourceMetadata());
  }

  @All([
    ".well-known/oauth-authorization-server",
    ".well-known/openid-configuration",
  ])
  handleAuthorizationServerMetadata(
    @Req() req: Request,
    @Res() res: Response,
  ): void {
    applyPublicOAuthHeaders(res, "GET, OPTIONS");
    if (req.method === "OPTIONS") {
      res.status(204).end();
      return;
    }
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.setHeader("Allow", "GET, HEAD, OPTIONS");
      res.status(405).json({ error: "method_not_allowed" });
      return;
    }
    res.status(200).json(this.oauthService.getAuthorizationServerMetadata());
  }

  @All("oauth/register")
  async handleRegister(
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    applyPublicOAuthHeaders(res, "POST, OPTIONS");
    if (req.method === "OPTIONS") {
      res.status(204).end();
      return;
    }
    if (req.method !== "POST") {
      res.setHeader("Allow", "POST, OPTIONS");
      res.status(405).json({ error: "method_not_allowed" });
      return;
    }
    try {
      const client = await this.oauthService.registerClient(req.body);
      res.status(201).json(client);
    } catch (error) {
      sendOAuthError(res, error);
    }
  }

  @All("oauth/token")
  async handleToken(
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    applyPublicOAuthHeaders(res, "POST, OPTIONS");
    if (req.method === "OPTIONS") {
      res.status(204).end();
      return;
    }
    if (req.method !== "POST") {
      res.setHeader("Allow", "POST, OPTIONS");
      res.status(405).json({ error: "method_not_allowed" });
      return;
    }
    try {
      const tokens = await this.oauthService.handleTokenRequest(req.body);
      res.status(200).json(tokens);
    } catch (error) {
      sendOAuthError(res, error);
    }
  }

  @All("oauth/revoke")
  async handleRevoke(
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    applyPublicOAuthHeaders(res, "POST, OPTIONS");
    if (req.method === "OPTIONS") {
      res.status(204).end();
      return;
    }
    if (req.method !== "POST") {
      res.setHeader("Allow", "POST, OPTIONS");
      res.status(405).json({ error: "method_not_allowed" });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const rawToken =
      typeof body.token === "string" ? body.token : undefined;
    await this.oauthService.revokeToken(rawToken);
    res.status(200).json({ revoked: true });
  }
}
