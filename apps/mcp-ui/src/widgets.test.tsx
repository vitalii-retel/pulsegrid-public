import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  DeviceCardWidgetPayload,
  FleetStatusWidgetPayload,
} from "@pulsegrid/shared";
import { DeviceCardWidget } from "./components/DeviceCardWidget.js";
import { FleetStatusWidget } from "./components/FleetStatusWidget.js";
import { applyPulseGridHostTheme } from "./lib/mcp-widget-host.js";

afterEach(() => {
  cleanup();
  document.documentElement.removeAttribute("data-theme");
});

const sampleDevicePayload: DeviceCardWidgetPayload = {
  kind: "device-card",
  workspace: {
    id: "ws_demo",
    name: "Homelab Demo Fleet",
    role: "OPERATOR",
  },
  device: {
    id: "dev_lab",
    workspaceId: "ws_demo",
    slug: "esp32-lab-02",
    name: "esp32-lab-02",
    kind: "ESP32-S3 Sensor",
    location: "Bench Enclosure",
    status: "DEGRADED",
    lastSeenAt: "2026-12-06T00:00:00.000Z",
    createdAt: "2026-12-05T12:00:00.000Z",
    updatedAt: "2026-12-06T00:00:00.000Z",
  },
  window: "6h",
  latestMetrics: [
    {
      id: "pt_1",
      workspaceId: "ws_demo",
      deviceId: "dev_lab",
      deviceSlug: "esp32-lab-02",
      deviceName: "esp32-lab-02",
      location: "Bench Enclosure",
      metric: "temperature_c",
      value: 78.2,
      unit: "°C",
      recordedAt: "2026-12-06T00:00:00.000Z",
    },
    {
      id: "pt_2",
      workspaceId: "ws_demo",
      deviceId: "dev_lab",
      deviceSlug: "esp32-lab-02",
      deviceName: "esp32-lab-02",
      location: "Bench Enclosure",
      metric: "voltage_v",
      value: 3.28,
      unit: "V",
      recordedAt: "2026-12-06T00:00:00.000Z",
    },
  ],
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
        count: 3,
        min: 66,
        max: 78.2,
        avg: 72.1,
        latest: 78.2,
        latestAt: "2026-12-06T00:00:00.000Z",
      },
      points: [
        {
          id: "p1",
          workspaceId: "ws_demo",
          deviceId: "dev_lab",
          deviceSlug: "esp32-lab-02",
          deviceName: "esp32-lab-02",
          location: "Bench Enclosure",
          metric: "temperature_c",
          value: 66,
          unit: "°C",
          recordedAt: "2026-12-05T20:00:00.000Z",
        },
        {
          id: "p2",
          workspaceId: "ws_demo",
          deviceId: "dev_lab",
          deviceSlug: "esp32-lab-02",
          deviceName: "esp32-lab-02",
          location: "Bench Enclosure",
          metric: "temperature_c",
          value: 72.1,
          unit: "°C",
          recordedAt: "2026-12-05T22:00:00.000Z",
        },
        {
          id: "p3",
          workspaceId: "ws_demo",
          deviceId: "dev_lab",
          deviceSlug: "esp32-lab-02",
          deviceName: "esp32-lab-02",
          location: "Bench Enclosure",
          metric: "temperature_c",
          value: 78.2,
          unit: "°C",
          recordedAt: "2026-12-06T00:00:00.000Z",
        },
      ],
    },
  ],
  alertRules: [
    {
      id: "rule_1",
      workspaceId: "ws_demo",
      deviceId: "dev_lab",
      name: "Bench Thermal Limit",
      metric: "temperature_c",
      operator: "GT",
      threshold: 75,
      severity: "CRITICAL",
      enabled: true,
    },
  ],
  activeIncidents: [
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
      openedAt: "2026-12-05T23:45:00.000Z",
      acknowledgedAt: null,
      resolvedAt: null,
    },
  ],
  recentCommands: [],
  updatedAt: "2026-12-06T00:00:00.000Z",
};

const sampleFleetPayload: FleetStatusWidgetPayload = {
  kind: "fleet-status",
  workspace: {
    id: "ws_demo",
    name: "Homelab Demo Fleet",
    slug: "demo-homelab",
    role: "OPERATOR",
  },
  counts: {
    total: 2,
    online: 1,
    degraded: 1,
    offline: 0,
    maintenance: 0,
    openIncidents: 1,
    alertRules: 2,
  },
  simulator: {
    running: false,
    intervalMs: 2500,
    tickCount: 4,
  },
  devices: [
    {
      id: "dev_lab",
      slug: "esp32-lab-02",
      name: "esp32-lab-02",
      kind: "ESP32-S3 Sensor",
      location: "Bench Enclosure",
      status: "DEGRADED",
      lastSeenAt: "2026-12-06T00:00:00.000Z",
      openIncidentsCount: 1,
      latestMetrics: [{ metric: "temperature_c", value: 78.2, unit: "°C" }],
    },
  ],
  updatedAt: "2026-12-06T00:00:00.000Z",
};

describe("PulseGrid MCP App widgets", () => {
  it("syncs data-theme with MCP host light and dark context", () => {
    expect(applyPulseGridHostTheme({ theme: "dark" })).toBe("dark");
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");

    expect(applyPulseGridHostTheme({ theme: "light" })).toBe("light");
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
  });

  it("renders DeviceCardWidget with threshold chart and triggers Acknowledge Alert and Send Reboot Command", async () => {
    const user = userEvent.setup();
    const invoker = vi.fn(async (name: string) => {
      if (name === "get_device_telemetry") {
        return {
          content: [{ type: "text" as const, text: "refreshed" }],
          structuredContent: {
            ...sampleDevicePayload,
            activeIncidents: [
              {
                ...sampleDevicePayload.activeIncidents[0]!,
                status: "ACKNOWLEDGED" as const,
              },
            ],
          },
        };
      }
      return {
        content: [{ type: "text" as const, text: `Executed ${name}` }],
      };
    });

    render(
      <DeviceCardWidget
        initialPayload={sampleDevicePayload}
        customInvoker={invoker}
      />,
    );

    expect(
      screen.getByRole("heading", { name: "esp32-lab-02" }),
    ).toBeInTheDocument();
    expect(screen.getByTestId("widget-threshold-chart")).toBeInTheDocument();
    expect(screen.getByText(/Bench Thermal Limit \(75°C\)/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Acknowledge Alert" }));
    await waitFor(() => {
      expect(invoker).toHaveBeenCalledWith("acknowledge_incident", {
        incidentId: "inc_1",
        note: "Triggered from PulseGrid MCP App widget",
      });
    });

    await user.click(
      screen.getByRole("button", { name: "Send Reboot Command" }),
    );
    await waitFor(() => {
      expect(invoker).toHaveBeenCalledWith("send_device_command", {
        deviceId: "dev_lab",
        type: "REBOOT",
      });
    });
  });

  it("disables mutating controls on DeviceCardWidget for VIEWER-scoped tokens", () => {
    const invoker = vi.fn(async () => ({
      content: [{ type: "text" as const, text: "ok" }],
    }));

    render(
      <DeviceCardWidget
        initialPayload={{
          ...sampleDevicePayload,
          workspace: { ...sampleDevicePayload.workspace, role: "VIEWER" },
        }}
        customInvoker={invoker}
      />,
    );

    expect(
      screen.getByRole("button", { name: "Acknowledge Alert" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Send Reboot Command" }),
    ).toBeDisabled();
    expect(screen.getByText(/Read-only \(VIEWER token\)/)).toBeInTheDocument();
  });

  it("renders FleetStatusWidget and drills into DeviceCardWidget on Inspect", async () => {
    const user = userEvent.setup();
    const invoker = vi.fn(async (name: string) => {
      if (name === "get_device_telemetry") {
        return {
          content: [{ type: "text" as const, text: "device loaded" }],
          structuredContent: sampleDevicePayload,
        };
      }
      return {
        content: [{ type: "text" as const, text: "fleet loaded" }],
        structuredContent: sampleFleetPayload,
      };
    });

    render(
      <FleetStatusWidget
        initialPayload={sampleFleetPayload}
        customInvoker={invoker}
      />,
    );

    expect(
      screen.getByRole("heading", { name: "Homelab Demo Fleet" }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Inspect" }));

    await waitFor(() => {
      expect(invoker).toHaveBeenCalledWith("get_device_telemetry", {
        deviceId: "dev_lab",
        window: "6h",
      });
    });

    expect(
      await screen.findByRole("button", { name: "← Fleet" }),
    ).toBeInTheDocument();
  });
});
