import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ThemeProvider, ToastProvider } from "@pulsegrid/design-system";
import type { DeviceDetail, WorkspaceRole } from "@pulsegrid/shared";
import { AppRoutes } from "../App.js";
import { slugifyDeviceName } from "./DeviceRegistrationCard.js";

function LocationProbe() {
  const location = useLocation();
  return (
    <output data-testid="location-probe">
      {`${location.pathname}${location.search}`}
    </output>
  );
}

class MockEventSource {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 2;
  readyState = MockEventSource.OPEN;
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent<string>) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  close() {
    this.readyState = MockEventSource.CLOSED;
  }
}

function setupDeviceFlowMock(role: WorkspaceRole = "OWNER") {
  const nowIso = "2026-12-05T22:00:00.000Z";
  let devices: DeviceDetail[] = [
    {
      id: "dev_existing",
      workspaceId: "ws_1",
      slug: "proxmox-node-01",
      name: "proxmox-node-01",
      kind: "Proxmox Host",
      location: "Rack A",
      status: "ONLINE",
      lastSeenAt: nowIso,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const fetchMock = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = init?.method ?? "GET";
      const bodyText = typeof init?.body === "string" ? init.body : undefined;

      if (url === "/api/v1/auth/me") {
        return new Response(
          JSON.stringify({
            user: {
              id: "usr_1",
              email: "owner@homelab.local",
              name: "Homelab Owner",
              isDemo: false,
              createdAt: nowIso,
            },
            workspaces: [
              {
                id: "ws_1",
                slug: "homelab",
                name: "Main Homelab",
                isDemo: false,
                role,
                createdAt: nowIso,
              },
            ],
            activeWorkspaceId: "ws_1",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      if (url === "/api/v1/workspaces/ws_1") {
        return new Response(
          JSON.stringify({
            workspace: {
              id: "ws_1",
              slug: "homelab",
              name: "Main Homelab",
              isDemo: false,
              role,
              createdAt: nowIso,
            },
            counts: {
              devices: devices.length,
              onlineDevices: devices.filter((d) => d.status === "ONLINE").length,
              alertRules: 0,
              openIncidents: 0,
              telemetryPoints: 0,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      if (url === "/api/v1/workspaces/ws_1/devices" && method === "GET") {
        return new Response(JSON.stringify(devices), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }

      if (url === "/api/v1/workspaces/ws_1/devices" && method === "POST") {
        const parsed = JSON.parse(bodyText ?? "{}") as {
          name: string;
          slug: string;
          kind: string;
          location?: string;
        };
        const created: DeviceDetail = {
          id: "dev_real_1",
          workspaceId: "ws_1",
          slug: parsed.slug,
          name: parsed.name,
          kind: parsed.kind,
          location: parsed.location ?? null,
          status: "OFFLINE",
          lastSeenAt: null,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        devices = [...devices, created];
        return new Response(JSON.stringify(created), {
          status: 201,
          headers: { "Content-Type": "application/json" },
        });
      }

      if (
        url === "/api/v1/workspaces/ws_1/devices/dev_real_1/keys" &&
        method === "POST"
      ) {
        return new Response(
          JSON.stringify({
            key: {
              id: "key_1",
              workspaceId: "ws_1",
              deviceId: "dev_real_1",
              name: "Initial Ingest Key",
              keyPrefix: "pg_dev_abcd1234",
              lastUsedAt: null,
              expiresAt: null,
              revokedAt: null,
              createdAt: nowIso,
            },
            plaintextKey: "pg_dev_abcd1234_real_secret_token",
          }),
          { status: 201, headers: { "Content-Type": "application/json" } },
        );
      }

      if (
        url === "/api/v1/workspaces/ws_1/devices/dev_existing/context" &&
        method === "GET"
      ) {
        const dev = devices.find((d) => d.id === "dev_existing");
        if (!dev) return new Response("Not Found", { status: 404 });
        return new Response(
          JSON.stringify({
            device: dev,
            alertRules: [],
            incidents: [],
            latestMetrics: [],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      if (
        url === "/api/v1/workspaces/ws_1/devices/dev_existing" &&
        method === "PATCH"
      ) {
        const parsed = JSON.parse(bodyText ?? "{}") as Partial<DeviceDetail>;
        devices = devices.map((d) =>
          d.id === "dev_existing" ? { ...d, ...parsed } : d,
        );
        const updated = devices.find((d) => d.id === "dev_existing")!;
        return new Response(JSON.stringify(updated), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }

      if (
        url === "/api/v1/workspaces/ws_1/devices/dev_existing" &&
        method === "DELETE"
      ) {
        devices = devices.filter((d) => d.id !== "dev_existing");
        return new Response(null, { status: 204 });
      }

      if (url === "/api/v1/workspaces/ws_1/simulator/status") {
        return new Response(
          JSON.stringify({
            workspaceId: "ws_1",
            running: false,
            intervalMs: 2500,
            tickCount: 0,
            lastTickAt: null,
            activeScenarios: [],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      if (
        url.includes("/telemetry") ||
        url.includes("/incidents") ||
        url.includes("/commands") ||
        url.endsWith("/keys")
      ) {
        return new Response(
          url.includes("/telemetry")
            ? JSON.stringify({
                workspaceId: "ws_1",
                window: "6h",
                from: nowIso,
                to: nowIso,
                points: [],
                series: [],
                summary: [],
              })
            : JSON.stringify([]),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      return new Response("Not Found", { status: 404 });
    });

  return { fetchMock };
}

describe("Real Device Registration, Edit & Delete UI", () => {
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
    vi.stubGlobal("EventSource", MockEventSource);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("slugifies device names into valid slugs", () => {
    expect(slugifyDeviceName("Living Room ESP32 #2")).toBe(
      "living-room-esp32-2",
    );
    expect(slugifyDeviceName("  proxmox_node_01  ")).toBe("proxmox_node_01");
  });

  it("registers a new real device on Overview with instant pg_dev_* API key and HTTPS curl snippet", async () => {
    setupDeviceFlowMock("OWNER");
    const user = userEvent.setup();

    render(
      <ThemeProvider>
        <ToastProvider>
          <MemoryRouter initialEntries={["/"]}>
            <LocationProbe />
            <AppRoutes />
          </MemoryRouter>
        </ToastProvider>
      </ThemeProvider>,
    );

    expect(
      await screen.findByRole("heading", { name: "Main Homelab" }),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: /\+ Register Device/i }),
    );
    expect(screen.getByTestId("location-probe")).toHaveTextContent(
      "/?action=register",
    );

    // Inline field validation triggers on empty submit and clears when fixed
    await user.click(screen.getByRole("button", { name: /^Register Device$/i }));
    const nameInput = screen.getByLabelText("Device Name");
    expect(nameInput).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText("Device name is required.")).toBeInTheDocument();

    await user.type(nameInput, "Bench ESP32 Node");
    expect(nameInput).not.toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("Device Slug")).toHaveValue("bench-esp32-node");

    await user.type(
      screen.getByLabelText("Location / Zone (optional)"),
      "Workbench",
    );
    await user.click(screen.getByRole("button", { name: /^Register Device$/i }));

    // Instant API key banner + pre-filled curl snippet + device card added
    expect(
      await screen.findByText("Device Ready: Bench ESP32 Node"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("pg_dev_abcd1234_real_secret_token"),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Authorization: Bearer pg_dev_abcd1234_real_secret_token/),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Bench ESP32 Node" }),
    ).toBeInTheDocument();

    // Closing the registration card cleans the URL back to /
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.getByTestId("location-probe")).toHaveTextContent("/");
  });

  it("hydrates open Register Device form from /?action=register and Edit Device form from /devices/:id?action=edit", async () => {
    setupDeviceFlowMock("OWNER");
    const user = userEvent.setup();

    const { unmount } = render(
      <ThemeProvider>
        <ToastProvider>
          <MemoryRouter initialEntries={["/?action=register"]}>
            <LocationProbe />
            <AppRoutes />
          </MemoryRouter>
        </ToastProvider>
      </ThemeProvider>,
    );

    expect(
      await screen.findByRole("heading", { name: "Register Real Device" }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByTestId("location-probe")).toHaveTextContent("/");
    unmount();

    render(
      <ThemeProvider>
        <ToastProvider>
          <MemoryRouter initialEntries={["/devices/dev_existing?action=edit"]}>
            <LocationProbe />
            <AppRoutes />
          </MemoryRouter>
        </ToastProvider>
      </ThemeProvider>,
    );

    const editNameInput = await screen.findByLabelText("Device Name");
    expect(editNameInput).toHaveValue("proxmox-node-01");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByTestId("location-probe")).toHaveTextContent(
      "/devices/dev_existing",
    );
  });

  it("edits and deletes a device from DeviceDetailPage with inline confirmation", async () => {
    setupDeviceFlowMock("OWNER");
    const user = userEvent.setup();

    render(
      <ThemeProvider>
        <ToastProvider>
          <MemoryRouter initialEntries={["/devices/dev_existing"]}>
            <AppRoutes />
          </MemoryRouter>
        </ToastProvider>
      </ThemeProvider>,
    );

    expect(
      await screen.findByRole("heading", { name: "proxmox-node-01" }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Edit Device" }));
    const nameInput = screen.getByLabelText("Device Name");
    await user.clear(nameInput);
    await user.type(nameInput, "Proxmox Primary");
    await user.selectOptions(screen.getByLabelText("Status"), "MAINTENANCE");
    await user.click(screen.getByRole("button", { name: "Save Device" }));

    expect(
      await screen.findByRole("heading", { name: "Proxmox Primary" }),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(
        screen.queryByRole("button", { name: "Save Device" }),
      ).not.toBeInTheDocument();
    });
    expect(screen.getByText("MAINTENANCE")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Delete Device" }));
    expect(screen.getByText("Delete Proxmox Primary?")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Confirm Delete" }));

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "Main Homelab" }),
      ).toBeInTheDocument();
    });
  });

  it("hides device registration and mutation controls for read-only VIEWER role", async () => {
    setupDeviceFlowMock("VIEWER");

    render(
      <ThemeProvider>
        <ToastProvider>
          <MemoryRouter initialEntries={["/"]}>
            <AppRoutes />
          </MemoryRouter>
        </ToastProvider>
      </ThemeProvider>,
    );

    expect(
      await screen.findByRole("heading", { name: "Main Homelab" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /\+ Register Device/i }),
    ).not.toBeInTheDocument();
  });
});
