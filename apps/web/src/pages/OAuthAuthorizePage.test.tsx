import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ThemeProvider, ToastProvider } from "@pulsegrid/design-system";
import { AppRoutes } from "../App.js";

beforeEach(() => {
  vi.restoreAllMocks();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("OAuthAuthorizePage (/oauth/authorize)", () => {
  it("validates OAuth context, lets signed-in users select role scope, and submits approval", async () => {
    const user = userEvent.setup();
    let approvedPayload: Record<string, unknown> | null = null;

    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();
        const method = (init?.method ?? "GET").toUpperCase();
        const jsonRes = (body: unknown, status = 200) =>
          new Response(JSON.stringify(body), {
            status,
            headers: { "Content-Type": "application/json" },
          });

        if (url === "/api/v1/auth/me" && method === "GET") {
          return jsonRes({
            user: {
              id: "usr_demo",
              email: "demo@pulsegrid.local",
              name: "Demo Operator",
              isDemo: true,
            },
            workspaces: [
              {
                id: "ws_demo",
                slug: "demo-homelab",
                name: "Homelab Demo Fleet",
                isDemo: true,
                role: "OWNER",
              },
            ],
            activeWorkspaceId: "ws_demo",
          });
        }

        if (url.startsWith("/api/v1/mcp/oauth/authorize-context")) {
          return jsonRes({
            clientId: "pg_oauth_client_chatgpt",
            clientName: "ChatGPT",
            redirectUri:
              "https://chatgpt.com/connector_platform_oauth_redirect",
            redirectHost: "chatgpt.com",
            scope: "mcp:operator",
            requestedRoleScope: "OPERATOR",
            state: "xyz123",
            resource: "https://pulsegrid.vitalii-retel.com/mcp",
            issuer: "https://pulsegrid.vitalii-retel.com",
          });
        }

        if (url === "/api/v1/mcp/oauth/approve" && method === "POST") {
          approvedPayload = JSON.parse(String(init?.body ?? "{}")) as Record<
            string,
            unknown
          >;
          return jsonRes({
            redirectUrl:
              "https://chatgpt.com/connector_platform_oauth_redirect?code=pg_oauth_code_abc&state=xyz123",
          });
        }

        return jsonRes({ message: `Unhandled: ${method} ${url}` }, 404);
      },
    );

    vi.stubGlobal("fetch", fetchMock);

    const challenge = "a".repeat(43);
    render(
      <ThemeProvider>
        <ToastProvider>
          <MemoryRouter
            initialEntries={[
              `/oauth/authorize?response_type=code&client_id=pg_oauth_client_chatgpt&redirect_uri=${encodeURIComponent(
                "https://chatgpt.com/connector_platform_oauth_redirect",
              )}&code_challenge=${challenge}&code_challenge_method=S256&state=xyz123`,
            ]}
          >
            <AppRoutes />
          </MemoryRouter>
        </ToastProvider>
      </ThemeProvider>,
    );

    expect(
      await screen.findByRole("heading", { name: /Authorize ChatGPT/i }),
    ).toBeInTheDocument();
    expect(screen.getByText("chatgpt.com")).toBeInTheDocument();

    await user.selectOptions(
      screen.getByLabelText(/Permission scope/i),
      "VIEWER",
    );
    await user.click(screen.getByRole("button", { name: /Approve Access/i }));

    await waitFor(() => {
      expect(approvedPayload).not.toBeNull();
    });
    const payload = approvedPayload as unknown as Record<string, unknown>;
    expect(payload.clientId).toBe("pg_oauth_client_chatgpt");
    expect(payload.workspaceId).toBe("ws_demo");
    expect(payload.roleScope).toBe("VIEWER");
    expect(payload.codeChallengeMethod).toBe("S256");
  });
});
