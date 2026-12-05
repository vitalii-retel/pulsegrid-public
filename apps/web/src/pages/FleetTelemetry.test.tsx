import "@testing-library/jest-dom/vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ThemeProvider, ToastProvider } from "@pulsegrid/design-system";
import type { WorkspaceStreamEvent } from "@pulsegrid/shared";
import { AppRoutes } from "../App.js";

class MockEventSource {
  static instances: MockEventSource[] = [];
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 2;

  readonly url: string;
  readonly withCredentials: boolean;
  readyState = MockEventSource.OPEN;
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent<string>) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;

  constructor(url: string, init?: EventSourceInit) {
    this.url = url;
    this.withCredentials = Boolean(init?.withCredentials);
    MockEventSource.instances.push(this);
  }

  emit(payload: WorkspaceStreamEvent) {
    this.onmessage?.(
      new MessageEvent("message", { data: JSON.stringify(payload) }),
    );
  }

  close() {
    this.readyState = MockEventSource.CLOSED;
  }
}

describe("Fleet Overview, Simulator, SSE Live Updates & Device Detail Charts", () => {
  beforeEach(() => {
    MockEventSource.instances = [];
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

  it("streams live SSE telemetry, controls simulator scenarios, switches time windows, and navigates to zoomable Device Detail charts", async () => {
    const requestedUrls: string[] = [];

    const now = Date.now();
    const t1 = new Date(now - 3 * 60 * 60 * 1000).toISOString();
    const t2 = new Date(now - 10 * 60 * 1000).toISOString();

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = init?.method ?? "GET";
      requestedUrls.push(`${method} ${url}`);

      if (url === "/api/v1/auth/me") {
        return new Response(
          JSON.stringify({
            user: {
              id: "usr_demo",
              email: "demo@pulsegrid.local",
              name: "Demo Operator",
              isDemo: true,
              createdAt: t1,
            },
            workspaces: [
              {
                id: "ws_demo",
                slug: "demo-homelab",
                name: "Homelab Demo Fleet",
                isDemo: true,
                role: "OWNER",
                createdAt: t1,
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
              createdAt: t1,
            },
            counts: {
              devices: 2,
              onlineDevices: 1,
              alertRules: 1,
              openIncidents: 1,
              telemetryPoints: 10,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      if (url === "/api/v1/workspaces/ws_demo/devices") {
        return new Response(
          JSON.stringify([
            {
              id: "dev_esp",
              workspaceId: "ws_demo",
              slug: "esp32-lab-02",
              name: "esp32-lab-02",
              kind: "ESP32-S3 Sensor",
              location: "Bench Enclosure",
              status: "DEGRADED",
              lastSeenAt: t2,
              createdAt: t1,
              updatedAt: t2,
            },
            {
              id: "dev_pve",
              workspaceId: "ws_demo",
              slug: "proxmox-node-01",
              name: "proxmox-node-01",
              kind: "Proxmox Host",
              location: "Homelab Rack A",
              status: "ONLINE",
              lastSeenAt: t2,
              createdAt: t1,
              updatedAt: t2,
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

      if (
        url === "/api/v1/workspaces/ws_demo/simulator/start" &&
        method === "POST"
      ) {
        return new Response(
          JSON.stringify({
            workspaceId: "ws_demo",
            running: true,
            intervalMs: 2500,
            tickCount: 1,
            lastTickAt: t2,
            activeScenarios: [],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      if (
        url === "/api/v1/workspaces/ws_demo/simulator/scenario" &&
        method === "POST"
      ) {
        return new Response(
          JSON.stringify({
            status: {
              workspaceId: "ws_demo",
              running: true,
              intervalMs: 2500,
              tickCount: 2,
              lastTickAt: t2,
              activeScenarios: [
                {
                  scenario: "thermal_spike",
                  deviceId: "dev_esp",
                  deviceSlug: "esp32-lab-02",
                  remainingTicks: 4,
                  startedAt: t2,
                },
              ],
            },
            ingestResults: [
              {
                deviceId: "dev_esp",
                workspaceId: "ws_demo",
                accepted: 1,
                deviceStatus: "DEGRADED",
                lastSeenAt: t2,
                triggeredIncidents: [],
                pendingCommands: [],
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      if (url === "/api/v1/workspaces/ws_demo/incidents") {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }

      if (url.startsWith("/api/v1/workspaces/ws_demo/telemetry")) {
        return new Response(
          JSON.stringify({
            workspaceId: "ws_demo",
            window: "6h",
            from: t1,
            to: t2,
            points: [
              {
                id: "pt_1",
                workspaceId: "ws_demo",
                deviceId: "dev_esp",
                deviceSlug: "esp32-lab-02",
                deviceName: "esp32-lab-02",
                location: "Bench Enclosure",
                metric: "temperature_c",
                value: 68.5,
                unit: "°C",
                recordedAt: t1,
              },
              {
                id: "pt_2",
                workspaceId: "ws_demo",
                deviceId: "dev_esp",
                deviceSlug: "esp32-lab-02",
                deviceName: "esp32-lab-02",
                location: "Bench Enclosure",
                metric: "temperature_c",
                value: 72.1,
                unit: "°C",
                recordedAt: t2,
              },
            ],
            series: [
              {
                deviceId: "dev_esp",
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
                  latestAt: t2,
                },
                points: [
                  {
                    id: "pt_1",
                    workspaceId: "ws_demo",
                    deviceId: "dev_esp",
                    deviceSlug: "esp32-lab-02",
                    deviceName: "esp32-lab-02",
                    location: "Bench Enclosure",
                    metric: "temperature_c",
                    value: 68.5,
                    unit: "°C",
                    recordedAt: t1,
                  },
                  {
                    id: "pt_2",
                    workspaceId: "ws_demo",
                    deviceId: "dev_esp",
                    deviceSlug: "esp32-lab-02",
                    deviceName: "esp32-lab-02",
                    location: "Bench Enclosure",
                    metric: "temperature_c",
                    value: 72.1,
                    unit: "°C",
                    recordedAt: t2,
                  },
                ],
              },
            ],
            summary: [],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      if (url === "/api/v1/workspaces/ws_demo/devices/dev_esp/context") {
        return new Response(
          JSON.stringify({
            device: {
              id: "dev_esp",
              workspaceId: "ws_demo",
              slug: "esp32-lab-02",
              name: "esp32-lab-02",
              kind: "ESP32-S3 Sensor",
              location: "Bench Enclosure",
              status: "DEGRADED",
              lastSeenAt: t2,
              createdAt: t1,
              updatedAt: t2,
            },
            alertRules: [
              {
                id: "rule_1",
                workspaceId: "ws_demo",
                deviceId: "dev_esp",
                name: "Bench Thermal Limit",
                metric: "temperature_c",
                operator: "GT",
                threshold: 75,
                severity: "CRITICAL",
                enabled: true,
              },
            ],
            incidents: [],
            latestMetrics: [
              {
                id: "pt_2",
                workspaceId: "ws_demo",
                deviceId: "dev_esp",
                deviceSlug: "esp32-lab-02",
                deviceName: "esp32-lab-02",
                location: "Bench Enclosure",
                metric: "temperature_c",
                value: 72.1,
                unit: "°C",
                recordedAt: t2,
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      if (
        url.startsWith("/api/v1/workspaces/ws_demo/devices/dev_esp/telemetry")
      ) {
        return new Response(
          JSON.stringify({
            workspaceId: "ws_demo",
            window: url.includes("from=") ? null : "6h",
            from: t1,
            to: t2,
            points: [],
            series: [
              {
                deviceId: "dev_esp",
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
                  latestAt: t2,
                },
                points: [
                  {
                    id: "pt_1",
                    workspaceId: "ws_demo",
                    deviceId: "dev_esp",
                    deviceSlug: "esp32-lab-02",
                    deviceName: "esp32-lab-02",
                    location: "Bench Enclosure",
                    metric: "temperature_c",
                    value: 68.5,
                    unit: "°C",
                    recordedAt: t1,
                  },
                  {
                    id: "pt_2",
                    workspaceId: "ws_demo",
                    deviceId: "dev_esp",
                    deviceSlug: "esp32-lab-02",
                    deviceName: "esp32-lab-02",
                    location: "Bench Enclosure",
                    metric: "temperature_c",
                    value: 72.1,
                    unit: "°C",
                    recordedAt: t2,
                  },
                ],
              },
            ],
            summary: [],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      if (url.endsWith("/keys")) {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }

      return new Response("Not Found", { status: 404 });
    });

    const user = userEvent.setup();

    render(
      <ThemeProvider>
        <ToastProvider>
          <MemoryRouter initialEntries={["/"]}>
            <AppRoutes />
          </MemoryRouter>
        </ToastProvider>
      </ThemeProvider>,
    );

    // Wait for Fleet Overview & SSE EventSource connection
    expect(
      await screen.findByRole("heading", { name: "Homelab Demo Fleet" }),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(MockEventSource.instances.length).toBeGreaterThanOrEqual(1);
    });
    expect(MockEventSource.instances[0]!.url).toBe(
      "/api/v1/stream?workspaceId=ws_demo",
    );

    // Simulate live SSE telemetry.ingested event -> updates dashboard count & chart live
    act(() => {
      MockEventSource.instances[0]!.emit({
        type: "telemetry.ingested",
        workspaceId: "ws_demo",
        deviceId: "dev_esp",
        deviceSlug: "esp32-lab-02",
        deviceName: "esp32-lab-02",
        deviceStatus: "DEGRADED",
        lastSeenAt: new Date().toISOString(),
        source: "simulator",
        points: [
          {
            id: "pt_live_3",
            workspaceId: "ws_demo",
            deviceId: "dev_esp",
            deviceSlug: "esp32-lab-02",
            deviceName: "esp32-lab-02",
            location: "Bench Enclosure",
            metric: "temperature_c",
            value: 86.4,
            unit: "°C",
            recordedAt: new Date().toISOString(),
          },
        ],
      });
    });

    expect(await screen.findByText("3 pts")).toBeInTheDocument();

    // Start simulator & trigger Thermal Spike from UI
    await user.click(screen.getByRole("button", { name: "Start Simulator" }));
    expect(
      await screen.findByRole("button", { name: "Stop Simulator" }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Thermal Spike" }));
    expect(
      await screen.findByText(/esp32-lab-02 · thermal_spike/i),
    ).toBeInTheDocument();

    // Switch time window to 1h
    await user.click(screen.getByRole("button", { name: "1h" }));
    await waitFor(() => {
      expect(
        requestedUrls.some((u) =>
          u.includes("/api/v1/workspaces/ws_demo/telemetry?window=1h"),
        ),
      ).toBe(true);
    });

    // Navigate to Device Detail page
    await user.click(screen.getByRole("link", { name: "esp32-lab-02" }));
    expect(
      await screen.findByRole("heading", { name: "Live Telemetry History" }),
    ).toBeInTheDocument();
    expect(
      screen.getAllByText(/Bench Thermal Limit/).length,
    ).toBeGreaterThanOrEqual(2);

    // Click Zoom In -> triggers custom from/to query and shows Reset Zoom button
    await user.click(
      screen.getByRole("button", { name: "Zoom in time range" }),
    );
    expect(
      await screen.findByRole("button", { name: "Reset Zoom" }),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(
        requestedUrls.some((u) =>
          u.includes("/devices/dev_esp/telemetry?from="),
        ),
      ).toBe(true);
    });
  });
});
