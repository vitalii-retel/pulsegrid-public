import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ThemeProvider, ToastProvider } from "@pulsegrid/design-system";
import type {
  DeviceDetail,
  McpAccessTokenMetadata,
  McpCatalogResponse,
  WorkspaceRole,
} from "@pulsegrid/shared";
import { AppRoutes } from "../App.js";

function setupMcpApiMocks(role: WorkspaceRole = "OWNER") {
  const nowIso = new Date().toISOString();
  const device: DeviceDetail = {
    id: "dev_lab",
    workspaceId: "ws_demo",
    slug: "esp32-lab-02",
    name: "esp32-lab-02",
    kind: "ESP32-S3 Sensor",
    location: "Bench Enclosure",
    status: "DEGRADED",
    lastSeenAt: nowIso,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  let tokens: McpAccessTokenMetadata[] = [
    {
      id: "tok_existing",
      workspaceId: "ws_demo",
      userId: "usr_demo",
      userName: "Demo Operator",
      userEmail: "demo@pulsegrid.local",
      name: "Existing Read-Only Agent",
      tokenPrefix: "pg_mcp_abc12345",
      roleScope: "VIEWER",
      effectiveRole: "VIEWER",
      lastUsedAt: null,
      expiresAt: new Date(Date.now() + 86_400_000 * 30).toISOString(),
      revokedAt: null,
      createdAt: nowIso,
    },
  ];

  const catalog: McpCatalogResponse = {
    endpointPath: "/mcp",
    protocol: "MCP Streamable HTTP (JSON-RPC 2.0 + MCP Apps SEP-1865)",
    authScheme: "Bearer pg_mcp_<token>",
    workspaceId: "ws_demo",
    workspaceName: "Homelab Demo Fleet",
    workspaceSlug: "demo-homelab",
    userRole: role,
    tools: [
      {
        name: "get_device_telemetry",
        title: "Get Device Telemetry",
        description: "Inspect time-range telemetry series and active incidents.",
        requiredRole: "VIEWER",
        mutating: false,
        uiResourceUri: "ui://pulsegrid/device-card.html",
      },
      {
        name: "send_device_command",
        title: "Send Device Command",
        description: "Queue a validated remote device command.",
        requiredRole: "OPERATOR",
        mutating: true,
        uiResourceUri: null,
      },
    ],
    resources: [
      {
        uri: "pulsegrid://workspace/overview",
        name: "Workspace Overview",
        description: "Read-only JSON overview.",
        mimeType: "application/json",
        requiredRole: "VIEWER",
      },
    ],
    prompts: [
      {
        name: "triage_active_alerts",
        title: "Triage Active Alerts",
        description: "Inspect active incidents and correlate telemetry.",
      },
    ],
    widgets: [
      {
        id: "fleet-status",
        uri: "ui://pulsegrid/fleet-status.html",
        name: "PulseGrid Fleet Status Card",
        description: "Interactive fleet overview card.",
        defaultTool: "list_devices",
        mimeType: "text/html;profile=mcp-app",
      },
      {
        id: "device-card",
        uri: "ui://pulsegrid/device-card.html",
        name: "PulseGrid Device Telemetry & Action Card",
        description: "Interactive device telemetry and command card.",
        defaultTool: "get_device_telemetry",
        mimeType: "text/html;profile=mcp-app",
      },
    ],
  };

  const fetchMock = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = (init?.method ?? "GET").toUpperCase();

      const jsonRes = (body: unknown, status = 200) =>
        new Response(JSON.stringify(body), {
          status,
          headers: { "Content-Type": "application/json" },
        });

      if (url === "/api/v1/auth/me") {
        return jsonRes({
          user: {
            id: "usr_demo",
            email: "demo@pulsegrid.local",
            name: "Demo Operator",
            isDemo: true,
            createdAt: nowIso,
          },
          workspaces: [
            {
              id: "ws_demo",
              slug: "demo-homelab",
              name: "Homelab Demo Fleet",
              isDemo: true,
              role,
              createdAt: nowIso,
            },
          ],
          activeWorkspaceId: "ws_demo",
        });
      }

      if (url === "/api/v1/workspaces/ws_demo/mcp/catalog") {
        return jsonRes(catalog);
      }

      if (url === "/api/v1/workspaces/ws_demo/devices") {
        return jsonRes([device]);
      }

      if (url === "/api/v1/workspaces/ws_demo/mcp/tokens" && method === "GET") {
        return jsonRes({ tokens });
      }

      if (url === "/api/v1/workspaces/ws_demo/mcp/tokens" && method === "POST") {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          name: string;
          roleScope: WorkspaceRole;
          expiresInDays: number;
        };
        const createdMeta: McpAccessTokenMetadata = {
          id: "tok_new_1",
          workspaceId: "ws_demo",
          userId: "usr_demo",
          name: body.name,
          tokenPrefix: "pg_mcp_fresh999",
          roleScope: body.roleScope,
          effectiveRole: body.roleScope,
          lastUsedAt: null,
          expiresAt: new Date(
            Date.now() + body.expiresInDays * 86_400_000,
          ).toISOString(),
          revokedAt: null,
          createdAt: nowIso,
        };
        tokens = [createdMeta, ...tokens];
        return jsonRes(
          {
            token: createdMeta,
            plaintextToken: "pg_mcp_fresh999secretvalue123456",
          },
          201,
        );
      }

      if (
        url === "/api/v1/workspaces/ws_demo/mcp/tokens/tok_existing" &&
        method === "DELETE"
      ) {
        const revoked: McpAccessTokenMetadata = {
          ...tokens.find((t) => t.id === "tok_existing")!,
          revokedAt: nowIso,
        };
        tokens = tokens.map((t) => (t.id === revoked.id ? revoked : t));
        return jsonRes({ token: revoked });
      }

      if (url.includes("/mcp/widgets/") && url.endsWith("/html")) {
        return new Response("<!doctype html><html><body>Widget</body></html>", {
          status: 200,
          headers: { "Content-Type": "text/html; charset=utf-8" },
        });
      }

      return jsonRes({ message: `Unhandled mock: ${method} ${url}` }, 404);
    },
  );

  vi.stubGlobal("fetch", fetchMock);
  return { fetchMock };
}

function renderAtMcp() {
  return render(
    <ThemeProvider>
      <ToastProvider>
        <MemoryRouter initialEntries={["/mcp-setup"]}>
          <AppRoutes />
        </MemoryRouter>
      </ToastProvider>
    </ThemeProvider>,
  );
}

beforeEach(() => {
  vi.restoreAllMocks();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("McpSetupPage (/mcp-setup)", () => {
  it("creates and revokes scoped MCP tokens, shows copy-once plaintext secret, and renders live capability catalog & widget preview", async () => {
    const user = userEvent.setup();
    setupMcpApiMocks("OWNER");
    renderAtMcp();

    expect(
      await screen.findByRole("heading", { name: /MCP Server & AI Agents/i }),
    ).toBeInTheDocument();

    // Live capability catalog loaded
    expect(await screen.findByText("get_device_telemetry")).toBeInTheDocument();
    expect(screen.getByText("send_device_command")).toBeInTheDocument();

    // Existing token rendered
    expect(screen.getByText("Existing Read-Only Agent")).toBeInTheDocument();

    // Create a new scoped OPERATOR token
    await user.type(
      screen.getByLabelText(/Token name/i),
      "Antigravity Local Agent",
    );
    await user.selectOptions(
      screen.getByLabelText(/Role scope/i),
      "OPERATOR",
    );
    await user.click(
      screen.getByRole("button", { name: /Generate MCP Token/i }),
    );

    // Copy-once secret banner displays the plaintext token and updates connection snippet
    expect(
      await screen.findByText(/Copy this MCP token now/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText("pg_mcp_fresh999secretvalue123456"),
    ).toBeInTheDocument();

    // Switch connection snippet tabs
    await user.click(screen.getByRole("tab", { name: "Claude Code" }));
    expect(
      screen.getByText(/claude mcp add --transport http pulsegrid/i),
    ).toBeInTheDocument();

    // Revoke existing token
    const revokeButtons = screen.getAllByRole("button", { name: "Revoke" });
    await user.click(revokeButtons[revokeButtons.length - 1]!);

    await waitFor(() => {
      expect(screen.getByText("Revoked")).toBeInTheDocument();
    });

    // Widget sandbox stage renders iframe with sandbox="allow-scripts"
    const stage = screen.getByTestId("mcp-widget-preview-stage");
    const iframe = await waitFor(() => {
      const el = stage.querySelector("iframe");
      expect(el).not.toBeNull();
      return el!;
    });
    expect(iframe).toHaveAttribute("sandbox", "allow-scripts");
  });

  it("caps available token role scope options for VIEWER users", async () => {
    setupMcpApiMocks("VIEWER");
    renderAtMcp();

    const select = (await screen.findByLabelText(
      /Role scope/i,
    )) as HTMLSelectElement;
    const optionValues = Array.from(select.options).map((o) => o.value);
    expect(optionValues).toEqual(["VIEWER"]);
  });
});
