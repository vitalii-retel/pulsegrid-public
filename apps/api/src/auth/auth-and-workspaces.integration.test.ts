import request from "supertest";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { DEVICE_API_KEY_PREFIX } from "@pulsegrid/shared";
import { DEMO_USER_EMAIL, DEMO_WORKSPACE_SLUG } from "../demo/demo-seed.service.js";
import {
  createIntegrationTestApp,
  type TestAppContext,
} from "../test/test-db.js";
import { GoogleOAuthService } from "./google-oauth.service.js";

function extractCookieValue(
  setCookieHeaders: string[] | string | undefined,
  name: string,
): string | null {
  const list = Array.isArray(setCookieHeaders)
    ? setCookieHeaders
    : setCookieHeaders
      ? [setCookieHeaders]
      : [];
  const prefix = `${name}=`;
  for (const header of list) {
    if (header.startsWith(prefix)) {
      const value = header.slice(prefix.length).split(";")[0];
      return value ?? null;
    }
  }
  return null;
}

describe("Auth, Workspaces, RBAC, Seeded Demo & Device API Keys", () => {
  let ctx: TestAppContext;

  beforeAll(async () => {
    ctx = await createIntegrationTestApp();
  });

  beforeEach(async () => {
    await ctx.resetDatabase();
  });

  afterAll(async () => {
    await ctx.close();
  });

  it("TEST-auth-sessions-and-demo: registers, logs in with generic errors, rotates refresh cookies with reuse detection, signs out, and launches one-click seeded demo workspace", async () => {
    const httpServer = ctx.app.getHttpServer();

    // 1. Unauthenticated request to protected endpoint is rejected
    await request(httpServer).get("/api/v1/auth/me").expect(401);

    // 2. Register a new user and verify HttpOnly + SameSite cookies are set
    const agent = request.agent(httpServer);
    const registerRes = await agent
      .post("/api/v1/auth/register")
      .send({
        email: "Alice@PulseGrid.dev",
        password: "strong-password-123",
        name: "Alice Operator",
        workspaceName: "Alice Homelab",
      })
      .expect(201);

    expect(registerRes.body.user.email).toBe("alice@pulsegrid.dev");
    expect(registerRes.body.workspaces).toHaveLength(1);
    expect(registerRes.body.workspaces[0].role).toBe("OWNER");

    const setCookies = registerRes.headers["set-cookie"] as unknown as string[];
    expect(setCookies.some((c) => c.startsWith("pg_access=") && c.includes("HttpOnly") && c.includes("SameSite=Lax"))).toBe(true);
    expect(setCookies.some((c) => c.startsWith("pg_refresh=") && c.includes("HttpOnly") && c.includes("SameSite=Lax"))).toBe(true);

    // Password must be hashed, never stored in plaintext
    const storedUser = await ctx.prisma.client.user.findUniqueOrThrow({
      where: { email: "alice@pulsegrid.dev" },
    });
    expect(storedUser.passwordHash).toMatch(/^scrypt\$/);
    expect(storedUser.passwordHash).not.toContain("strong-password-123");

    // Duplicate registration returns 409
    await request(httpServer)
      .post("/api/v1/auth/register")
      .send({
        email: "alice@pulsegrid.dev",
        password: "another-password-456",
        name: "Duplicate",
      })
      .expect(409);

    // 3. Protected endpoint accepts authenticated cookie session
    const meRes = await agent.get("/api/v1/auth/me").expect(200);
    expect(meRes.body.user.email).toBe("alice@pulsegrid.dev");

    // 4. Invalid credentials return identical generic error without leaking account existence
    const wrongPassRes = await request(httpServer)
      .post("/api/v1/auth/login")
      .send({
        email: "alice@pulsegrid.dev",
        password: "wrong-password",
      })
      .expect(401);

    const unknownUserRes = await request(httpServer)
      .post("/api/v1/auth/login")
      .send({
        email: "nonexistent@pulsegrid.dev",
        password: "wrong-password",
      })
      .expect(401);

    expect(wrongPassRes.body.message).toBe("Invalid email or password");
    expect(unknownUserRes.body.message).toBe(wrongPassRes.body.message);

    // 5. Sign in with valid credentials and test refresh rotation + reuse detection
    const loginAgent = request.agent(httpServer);
    const loginRes = await loginAgent
      .post("/api/v1/auth/login")
      .send({
        email: "alice@pulsegrid.dev",
        password: "strong-password-123",
      })
      .expect(200);

    const initialRefresh = extractCookieValue(
      loginRes.headers["set-cookie"],
      "pg_refresh",
    );
    expect(initialRefresh).toBeTruthy();

    // Rotate refresh token once
    const refreshRes = await loginAgent
      .post("/api/v1/auth/refresh")
      .expect(200);
    const rotatedRefresh = extractCookieValue(
      refreshRes.headers["set-cookie"],
      "pg_refresh",
    );
    expect(rotatedRefresh).toBeTruthy();
    expect(rotatedRefresh).not.toBe(initialRefresh);

    // New rotated session works
    await loginAgent.get("/api/v1/auth/me").expect(200);

    // Replaying the old rotated refresh token triggers family revocation
    await request(httpServer)
      .post("/api/v1/auth/refresh")
      .set("Cookie", [`pg_refresh=${initialRefresh}`])
      .expect(401);

    // Even the rotated session in that compromised family is now rejected
    await loginAgent.get("/api/v1/auth/me").expect(401);

    // 6. Sign out revokes session and clears cookies
    const signOutRes = await agent.post("/api/v1/auth/logout").expect(204);
    expect(signOutRes.headers["set-cookie"]).toBeDefined();
    await agent.get("/api/v1/auth/me").expect(401);

    // 7. One-click Demo Workspace launches populated fleet idempotently
    const demoAgent = request.agent(httpServer);
    const demoRes = await demoAgent.post("/api/v1/auth/demo").expect(200);

    expect(demoRes.body.user.email).toBe(DEMO_USER_EMAIL);
    expect(demoRes.body.user.isDemo).toBe(true);
    const demoWorkspaceId = demoRes.body.activeWorkspaceId as string;
    expect(demoWorkspaceId).toBeTruthy();

    const overviewRes = await demoAgent
      .get(`/api/v1/workspaces/${demoWorkspaceId}`)
      .expect(200);
    expect(overviewRes.body.workspace.slug).toBe(DEMO_WORKSPACE_SLUG);
    expect(overviewRes.body.counts.devices).toBeGreaterThanOrEqual(4);
    expect(overviewRes.body.counts.telemetryPoints).toBeGreaterThan(0);
    expect(overviewRes.body.counts.alertRules).toBeGreaterThanOrEqual(2);
    expect(overviewRes.body.counts.openIncidents).toBeGreaterThanOrEqual(2);

    const demoDevicesRes = await demoAgent
      .get(`/api/v1/workspaces/${demoWorkspaceId}/devices`)
      .expect(200);
    expect(demoDevicesRes.body.length).toBeGreaterThanOrEqual(4);

    // Launching demo a second time is idempotent and does not duplicate seeded rows
    await request(httpServer).post("/api/v1/auth/demo").expect(200);
    const overviewAfterSecondDemo = await demoAgent
      .get(`/api/v1/workspaces/${demoWorkspaceId}`)
      .expect(200);
    expect(overviewAfterSecondDemo.body.counts).toEqual(overviewRes.body.counts);
  });

  it("TEST-auth-rbac-and-device-keys: enforces OWNER/OPERATOR/VIEWER workspace RBAC, blocks cross-workspace access, and hashes/revokes pg_dev_ device API keys", async () => {
    const httpServer = ctx.app.getHttpServer();

    // Register 4 users: Owner A, Operator A, Viewer A, and Owner B (separate tenant)
    const ownerA = request.agent(httpServer);
    const ownerAReg = await ownerA
      .post("/api/v1/auth/register")
      .send({
        email: "owner-a@pulsegrid.dev",
        password: "password-owner-a",
        name: "Owner A",
        workspaceName: "Workspace A",
      })
      .expect(201);
    const workspaceAId = ownerAReg.body.activeWorkspaceId as string;

    const operatorA = request.agent(httpServer);
    await operatorA
      .post("/api/v1/auth/register")
      .send({
        email: "operator-a@pulsegrid.dev",
        password: "password-operator-a",
        name: "Operator A",
      })
      .expect(201);

    const viewerA = request.agent(httpServer);
    await viewerA
      .post("/api/v1/auth/register")
      .send({
        email: "viewer-a@pulsegrid.dev",
        password: "password-viewer-a",
        name: "Viewer A",
      })
      .expect(201);

    const ownerB = request.agent(httpServer);
    const ownerBReg = await ownerB
      .post("/api/v1/auth/register")
      .send({
        email: "owner-b@pulsegrid.dev",
        password: "password-owner-b",
        name: "Owner B",
        workspaceName: "Workspace B",
      })
      .expect(201);
    const workspaceBId = ownerBReg.body.activeWorkspaceId as string;

    // Owner A adds Operator A (OPERATOR) and Viewer A (VIEWER)
    const addedOperator = await ownerA
      .post(`/api/v1/workspaces/${workspaceAId}/members`)
      .send({ email: "operator-a@pulsegrid.dev", role: "OPERATOR" })
      .expect(201);
    expect(addedOperator.body.role).toBe("OPERATOR");

    const addedViewer = await ownerA
      .post(`/api/v1/workspaces/${workspaceAId}/members`)
      .send({ email: "viewer-a@pulsegrid.dev", role: "VIEWER" })
      .expect(201);
    expect(addedViewer.body.role).toBe("VIEWER");

    // VIEWER can read Workspace A, but cannot mutate devices, workspace settings, members, or keys
    await viewerA.get(`/api/v1/workspaces/${workspaceAId}`).expect(200);
    await viewerA.get(`/api/v1/workspaces/${workspaceAId}/devices`).expect(200);
    await viewerA
      .post(`/api/v1/workspaces/${workspaceAId}/devices`)
      .send({ slug: "blocked-node", name: "Blocked", kind: "ESP32" })
      .expect(403);
    await viewerA
      .patch(`/api/v1/workspaces/${workspaceAId}`)
      .send({ name: "Hijacked" })
      .expect(403);

    // OPERATOR can create & update devices, but cannot update workspace settings or manage API keys
    const createdDeviceRes = await operatorA
      .post(`/api/v1/workspaces/${workspaceAId}/devices`)
      .send({
        slug: "esp32-bench-01",
        name: "Bench Sensor 01",
        kind: "ESP32-S3",
        location: "Lab Desk",
      })
      .expect(201);
    const deviceAId = createdDeviceRes.body.id as string;

    await operatorA
      .patch(`/api/v1/workspaces/${workspaceAId}/devices/${deviceAId}`)
      .send({ status: "ONLINE" })
      .expect(200);

    await operatorA
      .patch(`/api/v1/workspaces/${workspaceAId}`)
      .send({ name: "Operator Rename" })
      .expect(403);

    await operatorA
      .post(`/api/v1/workspaces/${workspaceAId}/devices/${deviceAId}/keys`)
      .send({ name: "Forbidden Key" })
      .expect(403);

    await viewerA
      .get(`/api/v1/workspaces/${workspaceAId}/devices/${deviceAId}/keys`)
      .expect(403);

    // Owner B creates a device in Workspace B
    const deviceBRes = await ownerB
      .post(`/api/v1/workspaces/${workspaceBId}/devices`)
      .send({
        slug: "tenant-b-node",
        name: "Tenant B Node",
        kind: "Proxmox Host",
      })
      .expect(201);
    const deviceBId = deviceBRes.body.id as string;

    // Cross-workspace isolation: Owner A cannot access Workspace B or Workspace B's device ID via Workspace A
    await ownerA.get(`/api/v1/workspaces/${workspaceBId}`).expect(403);
    await ownerA
      .get(`/api/v1/workspaces/${workspaceAId}/devices/${deviceBId}`)
      .expect(404);
    await ownerA
      .post(`/api/v1/workspaces/${workspaceAId}/devices/${deviceBId}/keys`)
      .send({ name: "Cross Tenant Key" })
      .expect(404);

    // OWNER can update workspace settings and cannot demote the sole owner
    await ownerA
      .patch(`/api/v1/workspaces/${workspaceAId}`)
      .send({ name: "Workspace A Prime" })
      .expect(200);

    const membersRes = await ownerA
      .get(`/api/v1/workspaces/${workspaceAId}/members`)
      .expect(200);
    const ownerMember = (membersRes.body as Array<{ id: string; role: string }>).find(
      (m) => m.role === "OWNER",
    )!;
    await ownerA
      .patch(`/api/v1/workspaces/${workspaceAId}/members/${ownerMember.id}`)
      .send({ role: "OPERATOR" })
      .expect(400);

    // Device API key creation: plaintext returned once with pg_dev_ prefix, stored exclusively as SHA-256 hash
    const createKeyRes = await ownerA
      .post(`/api/v1/workspaces/${workspaceAId}/devices/${deviceAId}/keys`)
      .send({ name: "ESP32 Primary Ingest", expiresInDays: 30 })
      .expect(201);

    const plaintextKey = createKeyRes.body.plaintextKey as string;
    const keyId = createKeyRes.body.key.id as string;
    expect(plaintextKey.startsWith(DEVICE_API_KEY_PREFIX)).toBe(true);
    expect(createKeyRes.body.key.keyPrefix.startsWith(DEVICE_API_KEY_PREFIX)).toBe(true);

    // DB stores ONLY the hash — never the plaintext key
    const dbKeyRow = await ctx.prisma.client.deviceApiKey.findUniqueOrThrow({
      where: { id: keyId },
    });
    expect(dbKeyRow.keyHash).not.toBe(plaintextKey);
    expect(dbKeyRow.keyHash).toMatch(/^[a-f0-9]{64}$/);
    expect(dbKeyRow.revokedAt).toBeNull();

    // Listing keys never exposes plaintext or keyHash
    const listKeysRes = await ownerA
      .get(`/api/v1/workspaces/${workspaceAId}/devices/${deviceAId}/keys`)
      .expect(200);
    expect(listKeysRes.body).toHaveLength(1);
    expect(listKeysRes.body[0].keyHash).toBeUndefined();
    expect(listKeysRes.body[0].plaintextKey).toBeUndefined();

    // Active Bearer token authenticates the device endpoint and updates lastUsedAt
    const deviceAuthRes = await request(httpServer)
      .get("/api/v1/device/me")
      .set("Authorization", `Bearer ${plaintextKey}`)
      .expect(200);
    expect(deviceAuthRes.body.deviceId).toBe(deviceAId);
    expect(deviceAuthRes.body.workspaceId).toBe(workspaceAId);

    const usedKeyRow = await ctx.prisma.client.deviceApiKey.findUniqueOrThrow({
      where: { id: keyId },
    });
    expect(usedKeyRow.lastUsedAt).not.toBeNull();

    // Missing or invalid Bearer tokens are rejected
    await request(httpServer).get("/api/v1/device/me").expect(401);
    await request(httpServer)
      .get("/api/v1/device/me")
      .set("Authorization", "Bearer pg_dev_invalidtokenvalue")
      .expect(401);

    // OWNER revokes the key -> immediate subsequent request with that Bearer token is rejected (401)
    const revokeRes = await ownerA
      .delete(
        `/api/v1/workspaces/${workspaceAId}/devices/${deviceAId}/keys/${keyId}`,
      )
      .expect(200);
    expect(revokeRes.body.revokedAt).toBeTruthy();

    await request(httpServer)
      .get("/api/v1/device/me")
      .set("Authorization", `Bearer ${plaintextKey}`)
      .expect(401);

    // Audit trail recorded privileged mutations
    const auditActions = await ctx.prisma.client.auditLog.findMany({
      where: { workspaceId: workspaceAId },
      select: { action: true },
    });
    const actionNames = auditActions.map((a) => a.action);
    expect(actionNames).toContain("device.created");
    expect(actionNames).toContain("device_key.created");
    expect(actionNames).toContain("device_key.revoked");
    expect(actionNames).toContain("workspace.updated");
  });

  it("reports google provider disabled when unconfigured", async () => {
    const httpServer = ctx.app.getHttpServer();

    const providersRes = await request(httpServer)
      .get("/api/v1/auth/providers")
      .expect(200);
    expect(providersRes.body).toEqual({ google: false });

    const startRes = await request(httpServer)
      .get("/api/v1/auth/google")
      .expect(302);
    expect(startRes.headers.location).toBe("/login?error=google_not_configured");
  });
});

describe("Google OAuth / OIDC authentication", () => {
  let ctx: TestAppContext;

  beforeAll(async () => {
    ctx = await createIntegrationTestApp({
      googleOAuth: {
        clientId: "test-google-client-id.apps.googleusercontent.com",
        clientSecret: "test-google-client-secret",
        redirectUri: "http://localhost:5173/api/v1/auth/google/callback",
      },
    });
  });

  beforeEach(async () => {
    vi.restoreAllMocks();
    await ctx.resetDatabase();
  });

  afterAll(async () => {
    await ctx.close();
  });

  it("TEST-auth-google-oidc: signs in new Google users, auto-links verified existing accounts, blocks password login for Google-only accounts, and preserves MCP OAuth next redirects", async () => {
    const httpServer = ctx.app.getHttpServer();
    const googleOAuthService = ctx.app.get(GoogleOAuthService);

    // 1. Providers endpoint reports Google enabled
    const providersRes = await request(httpServer)
      .get("/api/v1/auth/providers")
      .expect(200);
    expect(providersRes.body).toEqual({ google: true });

    // 2. Start Google OAuth preserving a safe MCP OAuth return path
    const mcpNextPath = "/oauth/authorize?client_id=claude&state=xyz";
    const startAgent = request.agent(httpServer);
    const startRes = await startAgent
      .get(`/api/v1/auth/google?next=${encodeURIComponent(mcpNextPath)}`)
      .expect(302);

    const googleAuthUrl = new URL(startRes.headers.location as string);
    expect(googleAuthUrl.origin).toBe("https://accounts.google.com");
    expect(googleAuthUrl.searchParams.get("client_id")).toBe(
      "test-google-client-id.apps.googleusercontent.com",
    );
    expect(googleAuthUrl.searchParams.get("scope")).toBe(
      "openid email profile",
    );
    expect(googleAuthUrl.searchParams.get("code_challenge_method")).toBe(
      "S256",
    );
    expect(googleAuthUrl.searchParams.get("code_challenge")).toBeTruthy();
    const state = googleAuthUrl.searchParams.get("state");
    expect(state).toBeTruthy();
    expect(googleAuthUrl.searchParams.get("nonce")).toBeTruthy();

    // State mismatch is rejected cleanly without setting auth cookies
    const badStateRes = await startAgent
      .get(`/api/v1/auth/google/callback?code=abc&state=tampered-state`)
      .expect(302);
    expect(badStateRes.headers.location).toContain(
      "/login?error=google_state_invalid",
    );
    expect(
      extractCookieValue(badStateRes.headers["set-cookie"], "pg_access"),
    ).toBeNull();

    // 3. Re-start flow and complete callback for a brand-new Google user
    const newStartRes = await startAgent
      .get(`/api/v1/auth/google?next=${encodeURIComponent(mcpNextPath)}`)
      .expect(302);
    const newState = new URL(
      newStartRes.headers.location as string,
    ).searchParams.get("state")!;

    vi.spyOn(
      googleOAuthService,
      "exchangeCodeForProfile",
    ).mockResolvedValueOnce({
      sub: "google-sub-1001",
      email: "ada@gmail.com",
      emailVerified: true,
      name: "Ada Lovelace",
    });

    const callbackRes = await startAgent
      .get(`/api/v1/auth/google/callback?code=valid-code&state=${newState}`)
      .expect(302);

    expect(callbackRes.headers.location).toBe(mcpNextPath);
    expect(
      extractCookieValue(callbackRes.headers["set-cookie"], "pg_access"),
    ).toBeTruthy();
    expect(
      extractCookieValue(callbackRes.headers["set-cookie"], "pg_refresh"),
    ).toBeTruthy();

    // Session cookie works immediately on /api/v1/auth/me with default OWNER workspace
    const meRes = await startAgent.get("/api/v1/auth/me").expect(200);
    expect(meRes.body.user.email).toBe("ada@gmail.com");
    expect(meRes.body.user.name).toBe("Ada Lovelace");
    expect(meRes.body.workspaces).toHaveLength(1);
    expect(meRes.body.workspaces[0].role).toBe("OWNER");

    const createdUser = await ctx.prisma.client.user.findUniqueOrThrow({
      where: { email: "ada@gmail.com" },
    });
    expect(createdUser.passwordHash).toBeNull();
    expect(createdUser.googleSub).toBe("google-sub-1001");

    // 4. Google-only user cannot log in with password credentials
    const pwLoginRes = await request(httpServer)
      .post("/api/v1/auth/login")
      .send({ email: "ada@gmail.com", password: "any-password-123" })
      .expect(401);
    expect(pwLoginRes.body.message).toBe("Invalid email or password");

    // 5. Existing email/password user auto-links when signing in with verified Google email
    const regRes = await request(httpServer)
      .post("/api/v1/auth/register")
      .send({
        email: "existing@gmail.com",
        password: "StrongPassword123!",
        name: "Existing User",
        workspaceName: "Existing Lab",
      })
      .expect(201);
    const existingWorkspaceId = regRes.body.activeWorkspaceId as string;

    const linkAgent = request.agent(httpServer);
    const linkStartRes = await linkAgent
      .get("/api/v1/auth/google?next=https://evil.example/phish")
      .expect(302);
    const linkState = new URL(
      linkStartRes.headers.location as string,
    ).searchParams.get("state")!;

    vi.spyOn(
      googleOAuthService,
      "exchangeCodeForProfile",
    ).mockResolvedValueOnce({
      sub: "google-sub-2002",
      email: "existing@gmail.com",
      emailVerified: true,
      name: "Existing User (Google)",
    });

    const linkCbRes = await linkAgent
      .get(`/api/v1/auth/google/callback?code=link-code&state=${linkState}`)
      .expect(302);
    // Unsafe external next URL was sanitized back to "/"
    expect(linkCbRes.headers.location).toBe("/");

    const linkedMeRes = await linkAgent.get("/api/v1/auth/me").expect(200);
    expect(linkedMeRes.body.user.email).toBe("existing@gmail.com");
    expect(linkedMeRes.body.workspaces).toHaveLength(1);
    expect(linkedMeRes.body.workspaces[0].id).toBe(existingWorkspaceId);

    const linkedDbUser = await ctx.prisma.client.user.findUniqueOrThrow({
      where: { email: "existing@gmail.com" },
    });
    expect(linkedDbUser.googleSub).toBe("google-sub-2002");

    // 6. Unverified Google email is rejected
    const unverifiedAgent = request.agent(httpServer);
    const unvStartRes = await unverifiedAgent
      .get("/api/v1/auth/google")
      .expect(302);
    const unvState = new URL(
      unvStartRes.headers.location as string,
    ).searchParams.get("state")!;

    vi.spyOn(
      googleOAuthService,
      "exchangeCodeForProfile",
    ).mockResolvedValueOnce({
      sub: "google-sub-3003",
      email: "unverified@gmail.com",
      emailVerified: false,
      name: "Unverified",
    });

    const unvCbRes = await unverifiedAgent
      .get(`/api/v1/auth/google/callback?code=unv-code&state=${unvState}`)
      .expect(302);
    expect(unvCbRes.headers.location).toBe(
      "/login?error=google_unverified_email",
    );
  });
});
