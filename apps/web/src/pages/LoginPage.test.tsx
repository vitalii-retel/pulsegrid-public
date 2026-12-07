import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ThemeProvider, ToastProvider } from "@pulsegrid/design-system";
import { AppRoutes } from "../App.js";

describe("Web Auth & One-Click Demo Workspace flow", () => {
  beforeEach(() => {
    window.localStorage.clear();
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: vi.fn(() => ({
        matches: false,
        media: "(prefers-color-scheme: dark)",
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
      })),
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("shows generic auth errors on invalid login and launches the populated Demo Workspace in one click", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(
      async (input, init) => {
        const url = typeof input === "string" ? input : input.toString();
        const method = init?.method ?? "GET";

        if (url === "/api/v1/auth/me") {
          return new Response(JSON.stringify({ message: "Unauthorized" }), {
            status: 401,
            headers: { "Content-Type": "application/json" },
          });
        }

        if (url === "/api/v1/auth/login" && method === "POST") {
          return new Response(
            JSON.stringify({ message: "Invalid email or password" }),
            {
              status: 401,
              headers: { "Content-Type": "application/json" },
            },
          );
        }

        if (url === "/api/v1/auth/demo" && method === "POST") {
          return new Response(
            JSON.stringify({
              user: {
                id: "usr_demo",
                email: "demo@pulsegrid.local",
                name: "Demo Operator",
                isDemo: true,
                createdAt: "2026-12-05T15:00:00.000Z",
              },
              workspaces: [
                {
                  id: "ws_demo",
                  slug: "demo-homelab",
                  name: "Homelab Demo Fleet",
                  isDemo: true,
                  role: "OWNER",
                  createdAt: "2026-12-05T15:00:00.000Z",
                },
              ],
              activeWorkspaceId: "ws_demo",
            }),
            {
              status: 200,
              headers: { "Content-Type": "application/json" },
            },
          );
        }

        if (url === "/api/v1/workspaces/ws_demo") {
          return new Response(
            JSON.stringify({
              workspace: {
                id: "ws_demo",
                slug: "demo-homelab",
                name: "Homelab Demo Fleet",
                isDemo: true,
                role: "OWNER",
                createdAt: "2026-12-05T15:00:00.000Z",
              },
              counts: {
                devices: 4,
                onlineDevices: 2,
                alertRules: 2,
                openIncidents: 2,
                telemetryPoints: 56,
              },
            }),
            {
              status: 200,
              headers: { "Content-Type": "application/json" },
            },
          );
        }

        if (url === "/api/v1/workspaces/ws_demo/devices") {
          return new Response(
            JSON.stringify([
              {
                id: "dev_1",
                workspaceId: "ws_demo",
                slug: "esp32-lab-02",
                name: "esp32-lab-02",
                kind: "ESP32-S3 Sensor",
                location: "Bench Enclosure",
                status: "DEGRADED",
                lastSeenAt: "2026-12-05T15:00:00.000Z",
                createdAt: "2026-12-05T15:00:00.000Z",
                updatedAt: "2026-12-05T15:00:00.000Z",
              },
            ]),
            {
              status: 200,
              headers: { "Content-Type": "application/json" },
            },
          );
        }

        if (url === "/api/v1/workspaces/ws_demo/devices/dev_1/keys") {
          return new Response(JSON.stringify([]), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }

        return new Response("Not Found", { status: 404 });
      },
    );

    const user = userEvent.setup();

    render(
      <ThemeProvider>
        <ToastProvider>
          <MemoryRouter initialEntries={["/login"]}>
            <AppRoutes />
          </MemoryRouter>
        </ToastProvider>
      </ThemeProvider>,
    );

    // Invalid sign-in shows generic auth error
    await user.type(screen.getByLabelText("Email"), "nobody@pulsegrid.dev");
    await user.type(screen.getByLabelText("Password"), "bad-pass");
    await user.click(screen.getByRole("button", { name: "Sign In" }));

    expect(
      await screen.findByText("Invalid email or password"),
    ).toBeInTheDocument();

    // One-click Demo Workspace launches directly into populated Fleet Overview
    await user.click(
      screen.getByRole("button", { name: "Launch Demo Workspace" }),
    );

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "Homelab Demo Fleet" }),
      ).toBeInTheDocument();
    });

    expect(
      await screen.findByRole("heading", { name: "esp32-lab-02" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Device API Keys (OWNER)" }),
    ).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/auth/demo",
      expect.objectContaining({ method: "POST", credentials: "include" }),
    );
  });

  it("renders Continue with Google preserving next path and shows OAuth error messages", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();

      if (url === "/api/v1/auth/me") {
        return new Response(JSON.stringify({ message: "Unauthorized" }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        });
      }

      if (url === "/api/v1/auth/providers") {
        return new Response(JSON.stringify({ google: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }

      return new Response("Not Found", { status: 404 });
    });

    render(
      <ThemeProvider>
        <ToastProvider>
          <MemoryRouter
            initialEntries={[
              "/login?error=google_cancelled&next=%2Foauth%2Fauthorize%3Fclient_id%3Dabc",
            ]}
          >
            <AppRoutes />
          </MemoryRouter>
        </ToastProvider>
      </ThemeProvider>,
    );

    expect(
      await screen.findByText("Google sign-in was cancelled."),
    ).toBeInTheDocument();

    const googleLink = await screen.findByRole("link", {
      name: "Continue with Google",
    });
    expect(googleLink).toHaveAttribute(
      "href",
      "/api/v1/auth/google?next=%2Foauth%2Fauthorize%3Fclient_id%3Dabc",
    );
  });
});
