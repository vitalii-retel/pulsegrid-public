import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, pulseGridApi } from "./api.js";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("pulseGridApi auth refresh handling", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("refreshes and retries getSession (/api/v1/auth/me) when access cookie has expired", async () => {
    let refreshed = false;
    let refreshCalls = 0;

    const sessionPayload = {
      user: {
        id: "usr_demo",
        email: "demo@pulsegrid.local",
        name: "Demo Operator",
        isDemo: true,
        createdAt: "2026-12-07T10:00:00.000Z",
      },
      workspaces: [
        {
          id: "ws_demo",
          slug: "demo-homelab",
          name: "Homelab Demo Fleet",
          isDemo: true,
          role: "OWNER",
          createdAt: "2026-12-07T10:00:00.000Z",
        },
      ],
      activeWorkspaceId: "ws_demo",
    };

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = init?.method ?? "GET";

      if (url === "/api/v1/auth/me") {
        if (!refreshed) {
          return jsonResponse({ message: "Unauthorized" }, 401);
        }
        return jsonResponse(sessionPayload, 200);
      }

      if (url === "/api/v1/auth/refresh" && method === "POST") {
        refreshCalls += 1;
        refreshed = true;
        return jsonResponse(sessionPayload, 200);
      }

      return new Response("Not Found", { status: 404 });
    });

    const session = await pulseGridApi.getSession();

    expect(session.user.email).toBe("demo@pulsegrid.local");
    expect(session.activeWorkspaceId).toBe("ws_demo");
    expect(refreshCalls).toBe(1);
  });

  it("deduplicates concurrent 401 refreshes into a single /api/v1/auth/refresh call", async () => {
    let refreshed = false;
    let refreshCalls = 0;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = init?.method ?? "GET";

      if (url === "/api/v1/auth/refresh" && method === "POST") {
        refreshCalls += 1;
        // Simulate realistic network latency so concurrent 401s overlap
        await new Promise((resolve) => setTimeout(resolve, 15));
        refreshed = true;
        return jsonResponse({ ok: true }, 200);
      }

      if (!refreshed) {
        return jsonResponse({ message: "Unauthorized" }, 401);
      }

      if (url === "/api/v1/workspaces/ws_1") {
        return jsonResponse({
          workspace: {
            id: "ws_1",
            slug: "ws-1",
            name: "WS 1",
            isDemo: false,
            role: "OWNER",
            createdAt: "2026-12-07T10:00:00.000Z",
          },
          counts: {
            devices: 1,
            onlineDevices: 1,
            alertRules: 0,
            openIncidents: 0,
            telemetryPoints: 10,
          },
        });
      }

      if (url === "/api/v1/workspaces/ws_1/devices") {
        return jsonResponse([]);
      }

      if (url === "/api/v1/workspaces/ws_1/incidents") {
        return jsonResponse([]);
      }

      return new Response("Not Found", { status: 404 });
    });

    const [overview, devices, incidents] = await Promise.all([
      pulseGridApi.getWorkspaceOverview("ws_1"),
      pulseGridApi.listDevices("ws_1"),
      pulseGridApi.listIncidents("ws_1"),
    ]);

    expect(refreshCalls).toBe(1);
    expect(overview.workspace.id).toBe("ws_1");
    expect(devices).toEqual([]);
    expect(incidents).toEqual([]);
  });

  it("surfaces 401 ApiError without looping when refresh fails", async () => {
    let refreshCalls = 0;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = init?.method ?? "GET";

      if (url === "/api/v1/auth/refresh" && method === "POST") {
        refreshCalls += 1;
        return jsonResponse({ message: "Invalid or expired session" }, 401);
      }

      return jsonResponse({ message: "Unauthorized" }, 401);
    });

    await expect(pulseGridApi.listDevices("ws_1")).rejects.toThrow(ApiError);
    expect(refreshCalls).toBe(1);
  });

  it("does not attempt refresh on invalid login 401", async () => {
    let refreshCalls = 0;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();

      if (url === "/api/v1/auth/refresh") {
        refreshCalls += 1;
        return jsonResponse({ ok: true }, 200);
      }

      if (url === "/api/v1/auth/login") {
        return jsonResponse({ message: "Invalid email or password" }, 401);
      }

      return new Response("Not Found", { status: 404 });
    });

    await expect(
      pulseGridApi.login({ email: "a@b.com", password: "wrong-password" }),
    ).rejects.toThrow("Invalid email or password");
    expect(refreshCalls).toBe(0);
  });

  it("refreshes and retries getMcpWidgetHtml on 401", async () => {
    let refreshed = false;
    let refreshCalls = 0;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = init?.method ?? "GET";

      if (url === "/api/v1/auth/refresh" && method === "POST") {
        refreshCalls += 1;
        refreshed = true;
        return jsonResponse({ ok: true }, 200);
      }

      if (url === "/api/v1/workspaces/ws_1/mcp/widgets/fleet-status/html") {
        if (!refreshed) {
          return jsonResponse({ message: "Unauthorized" }, 401);
        }
        return new Response("<html>ok</html>", {
          status: 200,
          headers: { "Content-Type": "text/html" },
        });
      }

      return new Response("Not Found", { status: 404 });
    });

    const html = await pulseGridApi.getMcpWidgetHtml("ws_1", "fleet-status");
    expect(html).toBe("<html>ok</html>");
    expect(refreshCalls).toBe(1);
  });
});
