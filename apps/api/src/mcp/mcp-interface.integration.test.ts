import { createHash } from "node:crypto";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";
import request from "supertest";
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import {
  MCP_ACCESS_TOKEN_PREFIX,
  MCP_APP_MIME_TYPE,
  MCP_UI_DEVICE_CARD_URI,
  MCP_UI_FLEET_STATUS_URI,
  type DeviceCardWidgetPayload,
  type FleetStatusWidgetPayload,
  type WorkspaceStreamEvent,
} from "@pulsegrid/shared";
import { WorkspaceEventBus } from "../stream/workspace-event-bus.service.js";
import {
  createIntegrationTestApp,
  type TestAppContext,
} from "../test/test-db.js";

describe("Remote MCP Server, PAT Security & MCP App Widgets (Phase 5)", () => {
  let ctx: TestAppContext;
  let baseUrl: string;

  beforeAll(async () => {
    ctx = await createIntegrationTestApp();
    await ctx.app.listen(0, "127.0.0.1");
    const address = ctx.app.getHttpServer().address();
    if (!address || typeof address === "string") {
      throw new Error("Expected ephemeral TCP port for integration test server");
    }
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  beforeEach(async () => {
    await ctx.resetDatabase();
  });

  afterAll(async () => {
    await ctx.close();
  });

  async function loginDemo() {
    const agent = request.agent(ctx.app.getHttpServer());
    const demoRes = await agent.post("/api/v1/auth/demo").expect(200);
    const workspaceId: string = demoRes.body.activeWorkspaceId;
    return { agent, workspaceId, user: demoRes.body.user };
  }

  async function createMcpClient(bearerToken: string): Promise<Client> {
    const client = new Client({
      name: "pulsegrid-integration-test-client",
      version: "0.1.0",
    });
    const transport = new StreamableHTTPClientTransport(
      new URL(`${baseUrl}/mcp`),
      {
        requestInit: {
          headers: {
            Authorization: `Bearer ${bearerToken}`,
          },
        },
      },
    );
    await client.connect(transport);
    return client;
  }

  it("enforces Bearer auth, Origin DNS-rebinding protection, role caps, revocation, and live membership downgrades", async () => {
    const { agent, workspaceId } = await loginDemo();

    // Missing Bearer token -> 401 + WWW-Authenticate
    const noAuthRes = await request(ctx.app.getHttpServer())
      .post("/mcp")
      .send({ jsonrpc: "2.0", id: 1, method: "initialize" })
      .expect(401);
    expect(noAuthRes.headers["www-authenticate"]).toContain("Bearer");
    expect(noAuthRes.headers["x-content-type-options"]).toBe("nosniff");

    // Untrusted browser Origin -> 403 (DNS rebinding guard)
    await request(ctx.app.getHttpServer())
      .post("/mcp")
      .set("Origin", "https://evil.example.com")
      .send({ jsonrpc: "2.0", id: 1, method: "initialize" })
      .expect(403);

    // Non-POST stateless Streamable HTTP -> 405
    const getRes = await request(ctx.app.getHttpServer())
      .get("/mcp")
      .expect(405);
    expect(getRes.headers.allow).toBe("POST");

    // Create a VIEWER-scoped MCP token
    const viewerTokenRes = await agent
      .post(`/api/v1/workspaces/${workspaceId}/mcp/tokens`)
      .send({ name: "Read-Only Agent", roleScope: "VIEWER", expiresInDays: 7 })
      .expect(201);
    const viewerToken: string = viewerTokenRes.body.plaintextToken;
    const viewerTokenId: string = viewerTokenRes.body.token.id;
    expect(viewerToken.startsWith(MCP_ACCESS_TOKEN_PREFIX)).toBe(true);

    // Register a second user and add as VIEWER -> cannot mint OPERATOR token (403)
    const viewerAgent = request.agent(ctx.app.getHttpServer());
    await viewerAgent
      .post("/api/v1/auth/register")
      .send({
        email: "viewer-mcp@example.com",
        password: "super-secure-password",
        name: "Viewer MCP",
      })
      .expect(201);
    await agent
      .post(`/api/v1/workspaces/${workspaceId}/members`)
      .send({ email: "viewer-mcp@example.com", role: "VIEWER" })
      .expect(201);

    await viewerAgent
      .post(`/api/v1/workspaces/${workspaceId}/mcp/tokens`)
      .send({ name: "Escalation Attempt", roleScope: "OPERATOR" })
      .expect(403);

    // Revoking token immediately rejects /mcp calls with 401
    await agent
      .delete(`/api/v1/workspaces/${workspaceId}/mcp/tokens/${viewerTokenId}`)
      .expect(200);

    await request(ctx.app.getHttpServer())
      .post("/mcp")
      .set("Authorization", `Bearer ${viewerToken}`)
      .send({ jsonrpc: "2.0", id: 1, method: "initialize" })
      .expect(401);

    // Expired token is also rejected with 401
    const shortTokenRes = await agent
      .post(`/api/v1/workspaces/${workspaceId}/mcp/tokens`)
      .send({ name: "Expiring Token", roleScope: "VIEWER", expiresInDays: 1 })
      .expect(201);
    await ctx.prisma.client.mcpAccessToken.update({
      where: { id: shortTokenRes.body.token.id },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });

    await request(ctx.app.getHttpServer())
      .post("/mcp")
      .set("Authorization", `Bearer ${shortTokenRes.body.plaintextToken}`)
      .send({ jsonrpc: "2.0", id: 1, method: "initialize" })
      .expect(401);

    // Live membership downgrade caps existing OPERATOR token immediately
    const opAgent = request.agent(ctx.app.getHttpServer());
    await opAgent
      .post("/api/v1/auth/register")
      .send({
        email: "op-downgrade@example.com",
        password: "super-secure-password",
        name: "Op Downgrade",
      })
      .expect(201);
    const addedMemberRes = await agent
      .post(`/api/v1/workspaces/${workspaceId}/members`)
      .send({ email: "op-downgrade@example.com", role: "OPERATOR" })
      .expect(201);
    const opTokenRes = await opAgent
      .post(`/api/v1/workspaces/${workspaceId}/mcp/tokens`)
      .send({ name: "Op Agent Token", roleScope: "OPERATOR" })
      .expect(201);

    // Downgrade member to VIEWER
    await agent
      .patch(
        `/api/v1/workspaces/${workspaceId}/members/${addedMemberRes.body.id}`,
      )
      .send({ role: "VIEWER" })
      .expect(200);

    const downgradedClient = await createMcpClient(
      opTokenRes.body.plaintextToken,
    );
    try {
      const deniedResult = await downgradedClient.callTool({
        name: "send_device_command",
        arguments: { deviceSlug: "esp32-lab-02", type: "REBOOT" },
      });
      expect(deniedResult.isError).toBe(true);
    } finally {
      await downgradedClient.close();
    }
  });

  it("provides full headless MCP tool/resource/prompt parity, RBAC enforcement, channel=mcp audit logs, live SSE sync, and cross-workspace isolation", async () => {
    const { agent, workspaceId } = await loginDemo();
    const eventBus = ctx.app.get(WorkspaceEventBus);
    const sseEvents: WorkspaceStreamEvent[] = [];
    const subscription = eventBus
      .subscribeWorkspace(workspaceId)
      .subscribe((evt) => {
        sseEvents.push(evt);
      });

    const opTokenRes = await agent
      .post(`/api/v1/workspaces/${workspaceId}/mcp/tokens`)
      .send({ name: "Operator Agent", roleScope: "OPERATOR" })
      .expect(201);
    const viewerTokenRes = await agent
      .post(`/api/v1/workspaces/${workspaceId}/mcp/tokens`)
      .send({ name: "Viewer Agent", roleScope: "VIEWER" })
      .expect(201);

    // Second isolated workspace owned by another user
    const otherAgent = request.agent(ctx.app.getHttpServer());
    const otherReg = await otherAgent
      .post("/api/v1/auth/register")
      .send({
        email: "other-ws@example.com",
        password: "super-secure-password",
        name: "Other Owner",
        workspaceName: "Private Isolated Lab",
      })
      .expect(201);
    const otherWorkspaceId: string = otherReg.body.activeWorkspaceId;
    const otherTokenRes = await otherAgent
      .post(`/api/v1/workspaces/${otherWorkspaceId}/mcp/tokens`)
      .send({ name: "Other Workspace Token", roleScope: "OWNER" })
      .expect(201);

    const opClient = await createMcpClient(opTokenRes.body.plaintextToken);
    const viewerClient = await createMcpClient(
      viewerTokenRes.body.plaintextToken,
    );
    const otherClient = await createMcpClient(
      otherTokenRes.body.plaintextToken,
    );

    try {
      // 1. Discovery: tools, resources, prompts
      const toolsList = await opClient.listTools();
      const toolNames = toolsList.tools.map((t) => t.name);
      expect(toolNames).toEqual(
        expect.arrayContaining([
          "get_workspace_overview",
          "list_devices",
          "get_device_telemetry",
          "list_alert_rules",
          "create_alert_rule",
          "toggle_alert_rule",
          "list_incidents",
          "acknowledge_incident",
          "resolve_incident",
          "send_device_command",
          "list_commands",
          "toggle_simulator",
          "trigger_simulator_scenario",
        ]),
      );

      const promptsList = await opClient.listPrompts();
      expect(promptsList.prompts.map((p) => p.name)).toEqual(
        expect.arrayContaining(["triage_active_alerts", "diagnose_device"]),
      );
      const diagPrompt = await opClient.getPrompt({
        name: "diagnose_device",
        arguments: { deviceSlug: "esp32-lab-02" },
      });
      expect(diagPrompt.messages.length).toBeGreaterThan(0);

      // 2. Read tools & resources work for VIEWER
      const listRes = await viewerClient.callTool({
        name: "list_devices",
        arguments: {},
      });
      expect(listRes.isError).toBeFalsy();
      const fleetPayload =
        listRes.structuredContent as unknown as FleetStatusWidgetPayload;
      expect(fleetPayload.kind).toBe("fleet-status");
      expect(fleetPayload.devices.length).toBeGreaterThanOrEqual(4);
      const labDevice = fleetPayload.devices.find(
        (d) => d.slug === "esp32-lab-02",
      )!;
      expect(labDevice).toBeDefined();

      // VIEWER cannot execute mutating tools
      const viewerCmdAttempt = await viewerClient.callTool({
        name: "send_device_command",
        arguments: { deviceSlug: "esp32-lab-02", type: "REBOOT" },
      });
      expect(viewerCmdAttempt.isError).toBe(true);
      const cmdsBefore = await ctx.prisma.client.deviceCommand.count({
        where: { workspaceId, type: "REBOOT" },
      });
      expect(cmdsBefore).toBe(0);

      // 3. Operator mutating workflows: alert rule, incident ack/resolve, command dispatch, simulator
      const createdRuleRes = await opClient.callTool({
        name: "create_alert_rule",
        arguments: {
          name: "MCP Voltage Guard",
          deviceSlug: "esp32-lab-02",
          metric: "voltage_v",
          operator: "LT",
          threshold: 3.1,
          severity: "WARNING",
        },
      });
      expect(createdRuleRes.isError).toBeFalsy();
      const createdRuleId = (
        createdRuleRes.structuredContent as { rule: { id: string } }
      ).rule.id;

      const toggledRuleRes = await opClient.callTool({
        name: "toggle_alert_rule",
        arguments: { ruleId: createdRuleId, enabled: false },
      });
      expect(toggledRuleRes.isError).toBeFalsy();

      // List active incidents & acknowledge OPEN incident via MCP
      const incidentsRes = await opClient.callTool({
        name: "list_incidents",
        arguments: { status: "OPEN" },
      });
      const openIncidents = (
        incidentsRes.structuredContent as { incidents: Array<{ id: string }> }
      ).incidents;
      expect(openIncidents.length).toBeGreaterThanOrEqual(1);
      const openIncidentId = openIncidents[0]!.id;

      const ackRes = await opClient.callTool({
        name: "acknowledge_incident",
        arguments: {
          incidentId: openIncidentId,
          note: "Triaged via AI agent over MCP",
        },
      });
      expect(ackRes.isError).toBeFalsy();

      const resolveRes = await opClient.callTool({
        name: "resolve_incident",
        arguments: { incidentId: openIncidentId, note: "Thermal nominal" },
      });
      expect(resolveRes.isError).toBeFalsy();

      // Queue command via MCP
      const cmdRes = await opClient.callTool({
        name: "send_device_command",
        arguments: {
          deviceSlug: "esp32-lab-02",
          type: "REBOOT",
        },
      });
      expect(cmdRes.isError).toBeFalsy();

      // Trigger simulator scenario via MCP
      const simRes = await opClient.callTool({
        name: "toggle_simulator",
        arguments: { action: "start", intervalMs: 5000 },
      });
      expect(simRes.isError).toBeFalsy();
      const simStopRes = await opClient.callTool({
        name: "toggle_simulator",
        arguments: { action: "stop" },
      });
      expect(simStopRes.isError).toBeFalsy();

      // 4. Verify AuditLog channel="mcp" & SSE live sync events
      const mcpAudits = await ctx.prisma.client.auditLog.findMany({
        where: { workspaceId, channel: "mcp" },
      });
      const auditActions = mcpAudits.map((a) => a.action);
      expect(auditActions).toEqual(
        expect.arrayContaining([
          "alert_rule.created",
          "alert_rule.updated",
          "incident.acknowledged",
          "incident.resolved",
          "command.queued",
          "simulator.started",
          "simulator.stopped",
        ]),
      );

      const sseTypes = sseEvents.map((e) => e.type);
      expect(sseTypes).toEqual(
        expect.arrayContaining([
          "alert_rule.updated",
          "incident.updated",
          "command.updated",
          "simulator.updated",
        ]),
      );

      // 5. Read-only MCP resources
      const overviewResource = await opClient.readResource({
        uri: "pulsegrid://workspace/overview",
      });
      expect(overviewResource.contents[0]?.mimeType).toBe("application/json");

      const deviceSummaryResource = await opClient.readResource({
        uri: `pulsegrid://devices/${labDevice.id}/summary`,
      });
      expect(deviceSummaryResource.contents[0]?.mimeType).toBe(
        "application/json",
      );

      // 6. Cross-workspace isolation: Workspace B token cannot access Workspace A device or incident
      const crossDeviceRes = await otherClient.callTool({
        name: "get_device_telemetry",
        arguments: { deviceId: labDevice.id },
      });
      expect(crossDeviceRes.isError).toBe(true);

      const crossIncidentRes = await otherClient.callTool({
        name: "acknowledge_incident",
        arguments: { incidentId: openIncidentId },
      });
      expect(crossIncidentRes.isError).toBe(true);
    } finally {
      subscription.unsubscribe();
      await opClient.close();
      await viewerClient.close();
      await otherClient.close();
    }
  });

  it("attaches interactive MCP App UI resources (ui://pulsegrid/*) with strict CSP, structured payloads, text fallbacks, and in-app preview endpoints", async () => {
    const { agent, workspaceId } = await loginDemo();
    const tokenRes = await agent
      .post(`/api/v1/workspaces/${workspaceId}/mcp/tokens`)
      .send({ name: "Widget Test Agent", roleScope: "OPERATOR" })
      .expect(201);

    const client = await createMcpClient(tokenRes.body.plaintextToken);
    try {
      const toolsList = await client.listTools();
      const telemetryTool = toolsList.tools.find(
        (t) => t.name === "get_device_telemetry",
      );
      const listDevicesTool = toolsList.tools.find(
        (t) => t.name === "list_devices",
      );

      expect(
        (telemetryTool?._meta as { ui?: { resourceUri?: string } })?.ui
          ?.resourceUri,
      ).toBe(MCP_UI_DEVICE_CARD_URI);
      expect(
        (listDevicesTool?._meta as { ui?: { resourceUri?: string } })?.ui
          ?.resourceUri,
      ).toBe(MCP_UI_FLEET_STATUS_URI);

      // Fetch both built MCP App HTML resources over MCP
      const fleetHtmlRes = await client.readResource({
        uri: MCP_UI_FLEET_STATUS_URI,
      });
      const fleetContent = fleetHtmlRes.contents[0];
      expect(fleetContent?.mimeType).toBe(MCP_APP_MIME_TYPE);
      expect("text" in fleetContent! && fleetContent.text).toContain(
        "<!doctype html>",
      );

      const deviceHtmlRes = await client.readResource({
        uri: MCP_UI_DEVICE_CARD_URI,
      });
      const deviceContent = deviceHtmlRes.contents[0];
      expect(deviceContent?.mimeType).toBe(MCP_APP_MIME_TYPE);
      expect("text" in deviceContent! && deviceContent.text).toContain(
        "<!doctype html>",
      );

      // Verify get_device_telemetry returns both text fallback AND structured DeviceCardWidgetPayload
      const telemetryRes = await client.callTool({
        name: "get_device_telemetry",
        arguments: { deviceSlug: "esp32-lab-02", window: "6h" },
      });
      expect(telemetryRes.isError).toBeFalsy();
      expect(
        Array.isArray(telemetryRes.content) && telemetryRes.content.length > 0,
      ).toBe(true);
      const cardPayload =
        telemetryRes.structuredContent as unknown as DeviceCardWidgetPayload;
      expect(cardPayload.kind).toBe("device-card");
      expect(cardPayload.device.slug).toBe("esp32-lab-02");
      expect(cardPayload.series.length).toBeGreaterThan(0);
      expect(cardPayload.alertRules.length).toBeGreaterThan(0);
    } finally {
      await client.close();
    }

    // In-app MCP catalog, CSP-hardened widget HTML, and preview tool proxy
    const catalogRes = await agent
      .get(`/api/v1/workspaces/${workspaceId}/mcp/catalog`)
      .expect(200);
    expect(catalogRes.body.endpointPath).toBe("/mcp");
    expect(catalogRes.body.tools.length).toBeGreaterThanOrEqual(15);
    expect(catalogRes.body.widgets).toHaveLength(2);

    const widgetHtmlRes = await agent
      .get(`/api/v1/workspaces/${workspaceId}/mcp/widgets/device-card/html`)
      .expect(200);
    expect(widgetHtmlRes.headers["content-security-policy"]).toContain(
      "default-src 'none'",
    );
    expect(widgetHtmlRes.text).toContain("<!doctype html>");

    const previewCallRes = await agent
      .post(`/api/v1/workspaces/${workspaceId}/mcp/preview/call-tool`)
      .send({
        name: "get_device_telemetry",
        arguments: { deviceSlug: "esp32-lab-02" },
      })
      .expect(200);
    expect(previewCallRes.body.structuredContent.kind).toBe("device-card");
  });

  it("supports MCP OAuth 2.1 discovery (RFC 9728 / RFC 8414), Dynamic Client Registration, PKCE S256 code exchange, refresh rotation, and revocation", async () => {
    const httpServer = ctx.app.getHttpServer();

    // 1. Unauthenticated POST /mcp advertises resource_metadata in WWW-Authenticate
    const unauthRes = await request(httpServer)
      .post("/mcp")
      .set("Accept", "application/json, text/event-stream")
      .send({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} })
      .expect(401);
    expect(unauthRes.headers["www-authenticate"]).toContain(
      'resource_metadata="http://localhost:5173/.well-known/oauth-protected-resource/mcp"',
    );

    // 2. Protected Resource Metadata & Authorization Server Metadata
    const prmRes = await request(httpServer)
      .get("/.well-known/oauth-protected-resource")
      .expect(200);
    expect(prmRes.headers["access-control-allow-origin"]).toBe("*");
    expect(prmRes.headers["access-control-allow-credentials"]).toBeUndefined();
    expect(prmRes.body.resource).toBe("http://localhost:5173/mcp");
    expect(prmRes.body.authorization_servers).toEqual([
      "http://localhost:5173",
    ]);

    const prmPathRes = await request(httpServer)
      .get("/.well-known/oauth-protected-resource/mcp")
      .expect(200);
    expect(prmPathRes.body.resource).toBe("http://localhost:5173/mcp");

    const asRes = await request(httpServer)
      .get("/.well-known/oauth-authorization-server")
      .expect(200);
    expect(asRes.body.issuer).toBe("http://localhost:5173");
    expect(asRes.body.authorization_endpoint).toBe(
      "http://localhost:5173/oauth/authorize",
    );
    expect(asRes.body.token_endpoint).toBe("http://localhost:5173/oauth/token");
    expect(asRes.body.registration_endpoint).toBe(
      "http://localhost:5173/oauth/register",
    );
    expect(asRes.body.code_challenge_methods_supported).toContain("S256");

    // 3. Dynamic Client Registration (rejects unsafe http:// non-localhost redirect URI)
    await request(httpServer)
      .post("/oauth/register")
      .send({
        client_name: "Unsafe Client",
        redirect_uris: ["http://evil.example.com/callback"],
      })
      .expect(400);

    const redirectUri =
      "https://chatgpt.com/connector_platform_oauth_redirect";
    const regRes = await request(httpServer)
      .post("/oauth/register")
      .send({
        client_name: "ChatGPT Connector",
        redirect_uris: [redirectUri],
      })
      .expect(201);
    const clientId = regRes.body.client_id as string;
    expect(clientId).toMatch(/^pg_oauth_client_/);

    // 4. PKCE S256 authorize-context + authenticated user approval
    const codeVerifier = "pulsegrid-pkce-verifier-0123456789abcdefghijklmnopqrstuvwxyz";
    const codeChallenge = createHash("sha256")
      .update(codeVerifier)
      .digest("base64url");

    const ctxRes = await request(httpServer)
      .get("/api/v1/mcp/oauth/authorize-context")
      .query({
        response_type: "code",
        client_id: clientId,
        redirect_uri: redirectUri,
        code_challenge: codeChallenge,
        code_challenge_method: "S256",
        state: "state-abc",
        resource: "http://localhost:5173/mcp",
      })
      .expect(200);
    expect(ctxRes.body.clientName).toBe("ChatGPT Connector");

    const { agent, workspaceId } = await loginDemo();
    const approveRes = await agent
      .post("/api/v1/mcp/oauth/approve")
      .send({
        clientId,
        redirectUri,
        codeChallenge,
        codeChallengeMethod: "S256",
        workspaceId,
        roleScope: "OPERATOR",
        state: "state-abc",
        resource: "http://localhost:5173/mcp",
      })
      .expect(201);

    const redirectUrl = new URL(approveRes.body.redirectUrl as string);
    expect(redirectUrl.origin + redirectUrl.pathname).toBe(redirectUri);
    expect(redirectUrl.searchParams.get("state")).toBe("state-abc");
    expect(redirectUrl.searchParams.get("iss")).toBe("http://localhost:5173");
    const authCode = redirectUrl.searchParams.get("code")!;
    expect(authCode).toMatch(/^pg_oauth_code_/);

    // 5. Token exchange rejects wrong PKCE verifier
    await request(httpServer)
      .post("/oauth/token")
      .type("form")
      .send({
        grant_type: "authorization_code",
        code: authCode,
        client_id: clientId,
        redirect_uri: redirectUri,
        code_verifier: "wrong-verifier-0123456789abcdefghijklmnopqrstuvwxyz",
      })
      .expect(400);

    // 6. Token exchange with valid PKCE verifier succeeds (form-urlencoded)
    const tokenRes = await request(httpServer)
      .post("/oauth/token")
      .type("form")
      .send({
        grant_type: "authorization_code",
        code: authCode,
        client_id: clientId,
        redirect_uri: redirectUri,
        code_verifier: codeVerifier,
        resource: "http://localhost:5173/mcp",
      })
      .expect(200);

    const accessToken = tokenRes.body.access_token as string;
    const refreshToken = tokenRes.body.refresh_token as string;
    expect(accessToken.startsWith(MCP_ACCESS_TOKEN_PREFIX)).toBe(true);
    expect(refreshToken).toMatch(/^pg_mcp_rt_/);
    expect(tokenRes.body.token_type).toBe("Bearer");

    // 7. Replaying authorization code fails
    await request(httpServer)
      .post("/oauth/token")
      .type("form")
      .send({
        grant_type: "authorization_code",
        code: authCode,
        client_id: clientId,
        redirect_uri: redirectUri,
        code_verifier: codeVerifier,
      })
      .expect(400);

    // 8. OAuth access token works against /mcp
    const mcpClient = await createMcpClient(accessToken);
    try {
      const devicesRes = await mcpClient.callTool({
        name: "list_devices",
        arguments: {},
      });
      expect(devicesRes.isError).toBeFalsy();
    } finally {
      await mcpClient.close();
    }

    // 9. Refresh token rotates and issues a fresh working access token
    const refreshedRes = await request(httpServer)
      .post("/oauth/token")
      .type("form")
      .send({
        grant_type: "refresh_token",
        refresh_token: refreshToken,
        client_id: clientId,
      })
      .expect(200);
    expect(refreshedRes.body.access_token).not.toBe(accessToken);
    expect(refreshedRes.body.refresh_token).not.toBe(refreshToken);

    // Replaying rotated refresh token fails
    await request(httpServer)
      .post("/oauth/token")
      .type("form")
      .send({
        grant_type: "refresh_token",
        refresh_token: refreshToken,
        client_id: clientId,
      })
      .expect(400);

    // 10. Revoking the new access token immediately blocks /mcp
    await request(httpServer)
      .post("/oauth/revoke")
      .type("form")
      .send({ token: refreshedRes.body.access_token })
      .expect(200);

    await request(httpServer)
      .post("/mcp")
      .set("Authorization", `Bearer ${refreshedRes.body.access_token}`)
      .set("Accept", "application/json, text/event-stream")
      .send({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} })
      .expect(401);
  });
});
