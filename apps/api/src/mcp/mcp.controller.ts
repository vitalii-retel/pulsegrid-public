import { All, Controller, Inject, Req, Res } from "@nestjs/common";
import {
  NodeStreamableHTTPServerTransport,
  originValidation,
} from "@modelcontextprotocol/node";
import type { Request, Response } from "express";
import { APP_CONFIG_TOKEN, type AppConfig } from "../config/env.js";
import { McpOAuthService } from "./mcp-oauth.service.js";
import { McpServerService } from "./mcp-server.service.js";
import { McpTokensService } from "./mcp-tokens.service.js";

function extractHostname(originOrHost: string): string | null {
  try {
    const parsed = new URL(originOrHost);
    return parsed.hostname;
  } catch {
    return originOrHost.trim() || null;
  }
}

function buildAllowedOriginHostnames(config: AppConfig): string[] {
  const hosts = new Set<string>();
  const webHost = extractHostname(config.webOrigin);
  if (webHost) hosts.add(webHost);

  for (const extra of config.mcpAllowedOrigins) {
    const host = extractHostname(extra);
    if (host) hosts.add(host);
  }

  if (config.nodeEnv !== "production") {
    hosts.add("localhost");
    hosts.add("127.0.0.1");
    hosts.add("[::1]");
  }

  return Array.from(hosts);
}

function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || typeof authHeader !== "string") {
    return null;
  }
  const match = /^Bearer\s+(\S+)$/i.exec(authHeader.trim());
  return match?.[1] ?? null;
}

@Controller("mcp")
export class McpController {
  private readonly validateOrigin: ReturnType<typeof originValidation>;

  constructor(
    @Inject(APP_CONFIG_TOKEN) config: AppConfig,
    @Inject(McpTokensService) private readonly tokensService: McpTokensService,
    @Inject(McpServerService) private readonly serverService: McpServerService,
    @Inject(McpOAuthService) private readonly oauthService: McpOAuthService,
  ) {
    this.validateOrigin = originValidation(buildAllowedOriginHostnames(config));
  }

  @All()
  async handleMcpRequest(
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "no-store");

    // DNS rebinding & cross-origin browser request guard per MCP Streamable HTTP spec.
    if (!this.validateOrigin(req, res)) {
      return;
    }

    if (req.method === "OPTIONS") {
      res.status(204).end();
      return;
    }

    // Stateless Streamable HTTP: GET SSE streams and DELETE sessions are not used.
    if (req.method !== "POST") {
      res.setHeader("Allow", "POST");
      res.status(405).json({
        jsonrpc: "2.0",
        error: {
          code: -32000,
          message:
            "Method not allowed. Use POST /mcp with Streamable HTTP JSON-RPC.",
        },
        id: null,
      });
      return;
    }

    const resourceMetadataUrl =
      this.oauthService.getProtectedResourceMetadataUrl();

    const rawToken = extractBearerToken(req);
    if (!rawToken) {
      res.setHeader(
        "WWW-Authenticate",
        `Bearer realm="PulseGrid MCP", resource_metadata="${resourceMetadataUrl}"`,
      );
      res.status(401).json({
        jsonrpc: "2.0",
        error: {
          code: -32001,
          message:
            "Missing Authorization: Bearer pg_mcp_... token for PulseGrid MCP.",
        },
        id: null,
      });
      return;
    }

    const principal = await this.tokensService.authenticateBearerToken(rawToken);
    if (!principal) {
      res.setHeader(
        "WWW-Authenticate",
        `Bearer realm="PulseGrid MCP", error="invalid_token", resource_metadata="${resourceMetadataUrl}"`,
      );
      res.status(401).json({
        jsonrpc: "2.0",
        error: {
          code: -32001,
          message: "Invalid, expired, or revoked MCP access token.",
        },
        id: null,
      });
      return;
    }

    const server = this.serverService.createServerForPrincipal(principal);
    const transport = new NodeStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });

    res.on("close", () => {
      void transport.close().catch(() => undefined);
      void server.close().catch(() => undefined);
    });

    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch {
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: "2.0",
          error: {
            code: -32603,
            message: "Internal MCP server error",
          },
          id: null,
        });
      }
    }
  }
}
