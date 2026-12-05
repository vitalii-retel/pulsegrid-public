import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ThemeProvider, ToastProvider } from "@pulsegrid/design-system";
import { AppRoutes } from "../App.js";
import {
  parseEnumParam,
  parseStringParam,
  parseZoomRangeParams,
} from "./url-state.js";

function LocationProbe() {
  const location = useLocation();
  return (
    <output data-testid="location-probe">
      {`${location.pathname}${location.search}${location.hash}`}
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

function stubMatchMedia() {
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
}

function setupAuthenticatedFetchMock() {
  const nowIso = "2026-12-05T20:00:00.000Z";
  const earlierIso = "2026-12-05T18:00:00.000Z";
  const requestedUrls: string[] = [];

  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = typeof input === "string" ? input : input.toString();
    requestedUrls.push(url);

    if (url === "/api/v1/auth/me") {
      return new Response(
        JSON.stringify({
          user: {
            id: "usr_demo",
            email: "demo@pulsegrid.local",
            name: "Demo Operator",
            isDemo: true,
            createdAt: earlierIso,
          },
          workspaces: [
            {
              id: "ws_demo",
              slug: "demo-homelab",
              name: "Homelab Demo Fleet",
              isDemo: true,
              role: "OWNER",
              createdAt: earlierIso,
            },
          ],
          activeWorkspaceId: "ws_demo",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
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
            createdAt: earlierIso,
          },
          counts: {
            devices: 2,
            onlineDevices: 1,
            alertRules: 1,
            openIncidents: 1,
            telemetryPoints: 4,
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }

    if (url === "/api/v1/workspaces/ws_demo/devices") {
      return new Response(
        JSON.stringify([
          {
            id: "dev_lab",
            workspaceId: "ws_demo",
            slug: "esp32-lab-02",
            name: "esp32-lab-02",
            kind: "ESP32-S3 Sensor",
            location: "Bench Enclosure",
            status: "DEGRADED",
            lastSeenAt: nowIso,
            createdAt: earlierIso,
            updatedAt: nowIso,
          },
          {
            id: "dev_pve",
            workspaceId: "ws_demo",
            slug: "proxmox-node-01",
            name: "proxmox-node-01",
            kind: "Proxmox Host",
            location: "Homelab Rack A",
            status: "ONLINE",
            lastSeenAt: nowIso,
            createdAt: earlierIso,
            updatedAt: nowIso,
          },
        ]),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }

    if (url === "/api/v1/workspaces/ws_demo/simulator/status") {
      return new Response(
        JSON.stringify({
          workspaceId: "ws_demo",
          running: false,
          intervalMs: 2500,
          tickCount: 0,
          lastTickAt: null,
          activeScenarios: [],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }

    if (url.startsWith("/api/v1/workspaces/ws_demo/incidents")) {
      return new Response(
        JSON.stringify([
          {
            id: "inc_1",
            workspaceId: "ws_demo",
            deviceId: "dev_lab",
            deviceSlug: "esp32-lab-02",
            deviceName: "esp32-lab-02",
            alertRuleId: "rule_1",
            status: "OPEN",
            severity: "CRITICAL",
            title: "esp32-lab-02 temperature_c exceeded 75°C",
            observedValue: 78.2,
            openedAt: nowIso,
            acknowledgedAt: null,
            resolvedAt: null,
          },
          {
            id: "inc_2",
            workspaceId: "ws_demo",
            deviceId: "dev_pve",
            deviceSlug: "proxmox-node-01",
            deviceName: "proxmox-node-01",
            alertRuleId: "rule_2",
            status: "RESOLVED",
            severity: "WARNING",
            title: "proxmox-node-01 cpu_temp_c warning",
            observedValue: 69.5,
            openedAt: earlierIso,
            acknowledgedAt: earlierIso,
            resolvedAt: nowIso,
          },
        ]),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }

    if (url.startsWith("/api/v1/workspaces/ws_demo/alert-rules")) {
      return new Response(
        JSON.stringify([
          {
            id: "rule_1",
            workspaceId: "ws_demo",
            deviceId: "dev_lab",
            deviceSlug: "esp32-lab-02",
            deviceName: "esp32-lab-02",
            name: "Bench Thermal Limit",
            metric: "temperature_c",
            operator: "GT",
            threshold: 75,
            severity: "CRITICAL",
            enabled: true,
            createdAt: earlierIso,
            updatedAt: nowIso,
          },
        ]),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }

    if (url.startsWith("/api/v1/workspaces/ws_demo/commands")) {
      return new Response(
        JSON.stringify([
          {
            id: "cmd_1",
            workspaceId: "ws_demo",
            deviceId: "dev_lab",
            deviceSlug: "esp32-lab-02",
            deviceName: "esp32-lab-02",
            type: "PING",
            payload: null,
            status: "EXECUTED",
            requestedByUserId: "usr_demo",
            requestedByName: "Demo Operator",
            channel: "web",
            ackedAt: nowIso,
            completedAt: nowIso,
            result: { ok: true },
            errorMessage: null,
            createdAt: earlierIso,
            updatedAt: nowIso,
          },
          {
            id: "cmd_2",
            workspaceId: "ws_demo",
            deviceId: "dev_pve",
            deviceSlug: "proxmox-node-01",
            deviceName: "proxmox-node-01",
            type: "REBOOT",
            payload: null,
            status: "QUEUED",
            requestedByUserId: "usr_demo",
            requestedByName: "Demo Operator",
            channel: "web",
            ackedAt: null,
            completedAt: null,
            result: null,
            errorMessage: null,
            createdAt: nowIso,
            updatedAt: nowIso,
          },
        ]),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }

    if (url === "/api/v1/workspaces/ws_demo/devices/dev_lab/context") {
      return new Response(
        JSON.stringify({
          device: {
            id: "dev_lab",
            workspaceId: "ws_demo",
            slug: "esp32-lab-02",
            name: "esp32-lab-02",
            kind: "ESP32-S3 Sensor",
            location: "Bench Enclosure",
            status: "DEGRADED",
            lastSeenAt: nowIso,
            createdAt: earlierIso,
            updatedAt: nowIso,
          },
          alertRules: [],
          incidents: [],
          latestMetrics: [
            {
              id: "pt_1",
              workspaceId: "ws_demo",
              deviceId: "dev_lab",
              deviceSlug: "esp32-lab-02",
              deviceName: "esp32-lab-02",
              location: "Bench Enclosure",
              metric: "temperature_c",
              value: 72.1,
              unit: "°C",
              recordedAt: nowIso,
            },
            {
              id: "pt_2",
              workspaceId: "ws_demo",
              deviceId: "dev_lab",
              deviceSlug: "esp32-lab-02",
              deviceName: "esp32-lab-02",
              location: "Bench Enclosure",
              metric: "voltage_v",
              value: 3.3,
              unit: "V",
              recordedAt: nowIso,
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }

    if (
      url.startsWith("/api/v1/workspaces/ws_demo/telemetry") ||
      url.startsWith("/api/v1/workspaces/ws_demo/devices/dev_lab/telemetry")
    ) {
      return new Response(
        JSON.stringify({
          workspaceId: "ws_demo",
          window: "6h",
          from: earlierIso,
          to: nowIso,
          points: [],
          series: [
            {
              deviceId: "dev_lab",
              deviceSlug: "esp32-lab-02",
              deviceName: "esp32-lab-02",
              location: "Bench Enclosure",
              metric: "temperature_c",
              unit: "°C",
              stats: {
                metric: "temperature_c",
                unit: "°C",
                count: 2,
                min: 68.5,
                max: 72.1,
                avg: 70.3,
                latest: 72.1,
                latestAt: nowIso,
              },
              points: [
                {
                  id: "pt_1",
                  workspaceId: "ws_demo",
                  deviceId: "dev_lab",
                  deviceSlug: "esp32-lab-02",
                  deviceName: "esp32-lab-02",
                  location: "Bench Enclosure",
                  metric: "temperature_c",
                  value: 68.5,
                  unit: "°C",
                  recordedAt: earlierIso,
                },
                {
                  id: "pt_2",
                  workspaceId: "ws_demo",
                  deviceId: "dev_lab",
                  deviceSlug: "esp32-lab-02",
                  deviceName: "esp32-lab-02",
                  location: "Bench Enclosure",
                  metric: "temperature_c",
                  value: 72.1,
                  unit: "°C",
                  recordedAt: nowIso,
                },
              ],
            },
          ],
          summary: [],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }

    if (url.endsWith("/keys") || url.includes("/devices/dev_lab/commands")) {
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    return new Response("Not Found", { status: 404 });
  });

  return { requestedUrls };
}

describe("URL search-param state helpers", () => {
  it("parses and validates enum, string, and zoom range parameters", () => {
    const allowed = ["incidents", "rules"] as const;
    expect(parseEnumParam("rules", allowed, "incidents")).toBe("rules");
    expect(parseEnumParam("unknown", allowed, "incidents")).toBe("incidents");
    expect(parseEnumParam(null, allowed, "incidents")).toBe("incidents");

    expect(parseStringParam("dev_1", "__all__")).toBe("dev_1");
    expect(parseStringParam("   ", "__all__")).toBe("__all__");
    expect(parseStringParam(null, "__all__")).toBe("__all__");

    const from = "2026-12-05T18:00:00.000Z";
    const to = "2026-12-05T20:00:00.000Z";
    expect(parseZoomRangeParams(from, to)).toEqual({ from, to });
    expect(parseZoomRangeParams(to, from)).toBeNull();
    expect(parseZoomRangeParams(from, from)).toBeNull();
    expect(parseZoomRangeParams("not-a-date", to)).toBeNull();
    expect(parseZoomRangeParams(from, null)).toBeNull();
  });
});

describe("URL-persisted tabs and filters across pages", () => {
  beforeEach(() => {
    window.localStorage.clear();
    stubMatchMedia();
    vi.stubGlobal("EventSource", MockEventSource);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("hydrates and syncs AlertsPage tabs and filters in URL while omitting defaults", async () => {
    setupAuthenticatedFetchMock();
    const user = userEvent.setup();

    render(
      <ThemeProvider>
        <ToastProvider>
          <MemoryRouter initialEntries={["/alerts?tab=rules"]}>
            <LocationProbe />
            <AppRoutes />
          </MemoryRouter>
        </ToastProvider>
      </ThemeProvider>,
    );

    // Reloading on /alerts?tab=rules opens directly on the Alert Rules tab
    const rulesTab = await screen.findByRole("tab", { name: /Alert Rules/i });
    expect(rulesTab).toHaveAttribute("aria-selected", "true");
    expect(await screen.findByText("Bench Thermal Limit")).toBeInTheDocument();

    // Switching back to Incidents removes default tab param
    const incidentsTab = screen.getByRole("tab", { name: /Incidents/i });
    await user.click(incidentsTab);
    expect(incidentsTab).toHaveAttribute("aria-selected", "true");
    expect(screen.getByTestId("location-probe")).toHaveTextContent("/alerts");

    // Applying incident filters updates query string cleanly
    await user.click(screen.getByRole("button", { name: /^Open$/i }));
    await user.selectOptions(screen.getByLabelText("Severity"), "CRITICAL");
    await user.selectOptions(screen.getByLabelText("Device"), "dev_lab");
    expect(screen.getByTestId("location-probe")).toHaveTextContent(
      "/alerts?status=OPEN&severity=CRITICAL&device=dev_lab",
    );
    expect(
      screen.getByText(/esp32-lab-02 temperature_c exceeded 75°C/i),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/proxmox-node-01 cpu_temp_c warning/i),
    ).not.toBeInTheDocument();

    // Resetting back to All omits default params again
    await user.click(screen.getByRole("button", { name: /^All$/i }));
    await user.selectOptions(screen.getByLabelText("Severity"), "ALL");
    await user.selectOptions(screen.getByLabelText("Device"), "__all__");
    expect(screen.getByTestId("location-probe")).toHaveTextContent("/alerts");
  });

  it("falls back cleanly when AlertsPage receives invalid URL query parameters", async () => {
    setupAuthenticatedFetchMock();

    render(
      <ThemeProvider>
        <ToastProvider>
          <MemoryRouter
            initialEntries={["/alerts?tab=invalid&status=BOGUS&severity=NONE"]}
          >
            <AppRoutes />
          </MemoryRouter>
        </ToastProvider>
      </ThemeProvider>,
    );

    const incidentsTab = await screen.findByRole("tab", {
      name: /Incidents/i,
    });
    expect(incidentsTab).toHaveAttribute("aria-selected", "true");
    expect(
      await screen.findByText(/esp32-lab-02 temperature_c exceeded 75°C/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/proxmox-node-01 cpu_temp_c warning/i),
    ).toBeInTheDocument();
  });

  it("hydrates and syncs CommandsPage filters in the URL", async () => {
    setupAuthenticatedFetchMock();
    const user = userEvent.setup();

    render(
      <ThemeProvider>
        <ToastProvider>
          <MemoryRouter
            initialEntries={["/commands?status=QUEUED&device=dev_pve"]}
          >
            <LocationProbe />
            <AppRoutes />
          </MemoryRouter>
        </ToastProvider>
      </ThemeProvider>,
    );

    expect(
      await screen.findByRole("heading", { name: /Remote Command Queue/i }),
    ).toBeInTheDocument();
    expect(await screen.findByText("REBOOT")).toBeInTheDocument();
    expect(screen.queryByText("PING")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^All$/i }));
    await user.selectOptions(screen.getByLabelText("Device"), "__all__");
    expect(screen.getByTestId("location-probe")).toHaveTextContent("/commands");
    expect(screen.getByText("PING")).toBeInTheDocument();
  });

  it("hydrates OverviewPage window, zone, and metric filters directly from the URL", async () => {
    const { requestedUrls } = setupAuthenticatedFetchMock();
    const user = userEvent.setup();

    render(
      <ThemeProvider>
        <ToastProvider>
          <MemoryRouter
            initialEntries={[
              "/?window=24h&zone=Bench+Enclosure&metric=temperature_c",
            ]}
          >
            <LocationProbe />
            <AppRoutes />
          </MemoryRouter>
        </ToastProvider>
      </ThemeProvider>,
    );

    expect(
      await screen.findByRole("heading", { name: "Homelab Demo Fleet" }),
    ).toBeInTheDocument();

    await waitFor(() => {
      expect(
        requestedUrls.some(
          (u) =>
            u.includes("/api/v1/workspaces/ws_demo/telemetry") &&
            u.includes("window=24h") &&
            u.includes("location=Bench+Enclosure") &&
            u.includes("metric=temperature_c"),
        ),
      ).toBe(true);
    });

    // Resetting window to default 6h omits window param while keeping zone/metric
    await user.click(screen.getByRole("button", { name: "6h" }));
    expect(screen.getByTestId("location-probe")).toHaveTextContent(
      "/?zone=Bench+Enclosure&metric=temperature_c",
    );
  });

  it("hydrates DeviceDetailPage custom zoom range and clears zoom params on window switch", async () => {
    const { requestedUrls } = setupAuthenticatedFetchMock();
    const user = userEvent.setup();
    const from = "2026-12-05T18:30:00.000Z";
    const to = "2026-12-05T19:30:00.000Z";

    render(
      <ThemeProvider>
        <ToastProvider>
          <MemoryRouter
            initialEntries={[
              `/devices/dev_lab?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&metric=voltage_v`,
            ]}
          >
            <LocationProbe />
            <AppRoutes />
          </MemoryRouter>
        </ToastProvider>
      </ThemeProvider>,
    );

    expect(
      await screen.findByRole("button", { name: "Reset Zoom" }),
    ).toBeInTheDocument();

    await waitFor(() => {
      expect(
        requestedUrls.some(
          (u) =>
            u.includes("/devices/dev_lab/telemetry") &&
            u.includes("from=") &&
            u.includes("to=") &&
            u.includes("metric=voltage_v"),
        ),
      ).toBe(true);
    });

    // Selecting a preset window clears from/to zoom params atomically
    await user.click(screen.getByRole("button", { name: "1h" }));
    expect(screen.getByTestId("location-probe")).toHaveTextContent(
      "/devices/dev_lab?metric=voltage_v&window=1h",
    );
  });

  it("hydrates LoginPage register tab and preserves hash on DesignSystemPage tab switches", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ message: "Unauthorized" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const user = userEvent.setup();

    const { unmount } = render(
      <ThemeProvider>
        <ToastProvider>
          <MemoryRouter initialEntries={["/login?tab=register"]}>
            <LocationProbe />
            <AppRoutes />
          </MemoryRouter>
        </ToastProvider>
      </ThemeProvider>,
    );

    const registerTab = screen.getByRole("tab", { name: "Create Account" });
    expect(registerTab).toHaveAttribute("aria-selected", "true");
    await user.click(screen.getByRole("tab", { name: "Sign In" }));
    expect(screen.getByTestId("location-probe")).toHaveTextContent("/login");

    unmount();

    render(
      <ThemeProvider>
        <ToastProvider>
          <MemoryRouter initialEntries={["/design-system?tab=mcp#primitives"]}>
            <LocationProbe />
            <AppRoutes />
          </MemoryRouter>
        </ToastProvider>
      </ThemeProvider>,
    );

    expect(
      screen.getByRole("tab", { name: "MCP Widget Parity" }),
    ).toHaveAttribute("aria-selected", "true");

    await user.click(screen.getByRole("tab", { name: "Accessibility" }));
    expect(screen.getByTestId("location-probe")).toHaveTextContent(
      "/design-system?tab=a11y#primitives",
    );
  });
});
