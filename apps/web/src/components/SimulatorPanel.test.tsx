import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@pulsegrid/design-system";
import type { DeviceDetail, SimulatorStatus } from "@pulsegrid/shared";
import { SimulatorPanel } from "./SimulatorPanel.js";

const DEVICES: DeviceDetail[] = [
  {
    id: "dev_1",
    workspaceId: "ws_1",
    name: "Edge Gateway",
    slug: "edge-gw-01",
    kind: "GATEWAY",
    status: "ONLINE",
    location: "EU Edge Ingress",
    lastSeenAt: "2026-06-01T12:00:00.000Z",
    createdAt: "2026-06-01T00:00:00.000Z",
    updatedAt: "2026-06-01T12:00:00.000Z",
  },
  {
    id: "dev_2",
    workspaceId: "ws_1",
    name: "Lab ESP32",
    slug: "esp32-lab-02",
    kind: "SENSOR",
    status: "ONLINE",
    location: "Bench Enclosure",
    lastSeenAt: "2026-06-01T12:00:00.000Z",
    createdAt: "2026-06-01T00:00:00.000Z",
    updatedAt: "2026-06-01T12:00:00.000Z",
  },
];

const STOPPED_SIM: SimulatorStatus = {
  workspaceId: "ws_1",
  running: false,
  intervalMs: 2500,
  tickCount: 0,
  lastTickAt: null,
  activeScenarios: [],
};

describe("SimulatorPanel", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("groups the scenario target dropdown with the fault buttons and sends the chosen device", async () => {
    const scenarioRequests: Array<{ scenario: string; deviceId?: string }> = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/simulator/scenario")) {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          scenario: string;
          deviceId?: string;
        };
        scenarioRequests.push(body);
        return new Response(
          JSON.stringify({
            status: {
              ...STOPPED_SIM,
              activeScenarios: [
                {
                  deviceId: body.deviceId ?? "dev_1",
                  deviceSlug: "edge-gw-01",
                  scenario: body.scenario,
                  remainingTicks: 6,
                },
              ],
            },
            ingestResults: [],
          }),
          { status: 201, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response("Not Found", { status: 404 });
    });

    const onSimulatorChange = vi.fn();
    const user = userEvent.setup();

    render(
      <ToastProvider>
        <SimulatorPanel
          workspaceId="ws_1"
          role="OWNER"
          devices={DEVICES}
          simulator={STOPPED_SIM}
          onSimulatorChange={onSimulatorChange}
        />
      </ToastProvider>,
    );

    // Scenario target selector and all 5 fault scenario buttons live in the same group
    const scenarioGroup = screen.getByRole("group", {
      name: /Fault scenario injection/i,
    });
    const targetSelect = within(scenarioGroup).getByLabelText(
      "Scenario Target Device",
    );
    const thermalBtn = within(scenarioGroup).getByRole("button", {
      name: "Thermal Spike",
    });

    // Change target device and trigger scenario
    await user.selectOptions(targetSelect, "dev_1");
    await user.click(thermalBtn);

    expect(scenarioRequests).toEqual([
      { scenario: "thermal_spike", deviceId: "dev_1" },
    ]);
    expect(onSimulatorChange).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/auto-stops after 10 min/i)).toBeInTheDocument();
  });
});
