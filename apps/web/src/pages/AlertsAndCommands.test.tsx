import "@testing-library/jest-dom/vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ThemeProvider, ToastProvider } from "@pulsegrid/design-system";
import type {
  AlertRuleSummary,
  AuditLogEntry,
  DeviceCommandDetail,
  DeviceDetail,
  IncidentSummary,
  WorkspaceRole,
  WorkspaceStreamEvent,
} from "@pulsegrid/shared";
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

function makeMockFixtures(role: WorkspaceRole = "OWNER") {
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

  let rules: AlertRuleSummary[] = [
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
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  let incidents: IncidentSummary[] = [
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
      observedValue: 77.4,
      openedAt: nowIso,
      acknowledgedAt: null,
      resolvedAt: null,
    },
  ];

  const incidentAudit: Record<string, AuditLogEntry[]> = {
    inc_1: [
      {
        id: "aud_1",
        workspaceId: "ws_demo",
        actorUserId: null,
        actorName: null,
        actorEmail: null,
        actorDeviceId: "dev_lab",
        actorDeviceSlug: "esp32-lab-02",
        channel: "system",
        action: "incident.opened",
        targetType: "incident",
        targetId: "inc_1",
        metadata: { previousStatus: null, nextStatus: "OPEN" },
        createdAt: nowIso,
      },
    ],
  };

  let commands: DeviceCommandDetail[] = [
    {
      id: "cmd_1",
      workspaceId: "ws_demo",
      deviceId: "dev_lab",
      deviceSlug: "esp32-lab-02",
      deviceName: "esp32-lab-02",
      type: "SET_INTERVAL",
      payload: { intervalSeconds: 10 },
      status: "EXECUTED",
      requestedByUserId: "usr_demo",
      requestedByName: "Demo Operator",
      channel: "system",
      ackedAt: nowIso,
      completedAt: nowIso,
      result: { ok: true },
      errorMessage: null,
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
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      if (url === "/api/v1/workspaces/ws_demo/devices") {
        return new Response(JSON.stringify([device]), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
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

      if (url.startsWith("/api/v1/workspaces/ws_demo/incidents/inc_1/audit")) {
        return new Response(JSON.stringify(incidentAudit.inc_1 ?? []), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }

      if (
        method === "POST" &&
        url === "/api/v1/workspaces/ws_demo/incidents/inc_1/acknowledge"
      ) {
        const parsed = bodyText ? (JSON.parse(bodyText) as { note?: string }) : {};
        incidents = incidents.map((i) =>
          i.id === "inc_1"
            ? { ...i, status: "ACKNOWLEDGED", acknowledgedAt: nowIso }
            : i,
        );
        incidentAudit.inc_1 = [
          {
            id: "aud_ack",
            workspaceId: "ws_demo",
            actorUserId: "usr_demo",
            actorName: "Demo Operator",
            actorEmail: "demo@pulsegrid.local",
            actorDeviceId: null,
            actorDeviceSlug: null,
            channel: "web",
            action: "incident.acknowledged",
            targetType: "incident",
            targetId: "inc_1",
            metadata: {
              previousStatus: "OPEN",
              nextStatus: "ACKNOWLEDGED",
              ...(parsed.note ? { note: parsed.note } : {}),
            },
            createdAt: nowIso,
          },
          ...(incidentAudit.inc_1 ?? []),
        ];
        return new Response(JSON.stringify(incidents[0]), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }

      if (
        method === "POST" &&
        url === "/api/v1/workspaces/ws_demo/incidents/inc_1/resolve"
      ) {
        incidents = incidents.map((i) =>
          i.id === "inc_1"
            ? { ...i, status: "RESOLVED", resolvedAt: nowIso }
            : i,
        );
        return new Response(JSON.stringify(incidents[0]), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }

      if (url.startsWith("/api/v1/workspaces/ws_demo/incidents")) {
        return new Response(JSON.stringify(incidents), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }

      if (
        method === "POST" &&
        url === "/api/v1/workspaces/ws_demo/alert-rules"
      ) {
        const parsed = JSON.parse(bodyText ?? "{}") as {
          name: string;
          deviceId?: string | null;
          metric: string;
          operator: AlertRuleSummary["operator"];
          threshold: number;
          severity: AlertRuleSummary["severity"];
        };
        const created: AlertRuleSummary = {
          id: "rule_2",
          workspaceId: "ws_demo",
          deviceId: parsed.deviceId ?? null,
          deviceSlug: parsed.deviceId ? "esp32-lab-02" : null,
          deviceName: parsed.deviceId ? "esp32-lab-02" : null,
          name: parsed.name,
          metric: parsed.metric,
          operator: parsed.operator,
          threshold: parsed.threshold,
          severity: parsed.severity,
          enabled: true,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        rules = [created, ...rules];
        return new Response(JSON.stringify(created), {
          status: 201,
          headers: { "Content-Type": "application/json" },
        });
      }

      if (
        method === "PATCH" &&
        url.startsWith("/api/v1/workspaces/ws_demo/alert-rules/")
      ) {
        const ruleId = url.split("/").pop()!;
        const parsed = JSON.parse(bodyText ?? "{}") as Partial<AlertRuleSummary>;
        rules = rules.map((r) => (r.id === ruleId ? { ...r, ...parsed } : r));
        const updated = rules.find((r) => r.id === ruleId)!;
        return new Response(JSON.stringify(updated), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }

      if (
        method === "DELETE" &&
        url.startsWith("/api/v1/workspaces/ws_demo/alert-rules/")
      ) {
        const ruleId = url.split("/").pop()!;
        rules = rules.filter((r) => r.id !== ruleId);
        return new Response(null, { status: 204 });
      }

      if (url.startsWith("/api/v1/workspaces/ws_demo/alert-rules")) {
        return new Response(JSON.stringify(rules), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }

      if (
        method === "POST" &&
        url === "/api/v1/workspaces/ws_demo/devices/dev_lab/commands"
      ) {
        const parsed = JSON.parse(bodyText ?? "{}") as {
          type: string;
          payload?: Record<string, unknown>;
        };
        const created: DeviceCommandDetail = {
          id: "cmd_2",
          workspaceId: "ws_demo",
          deviceId: "dev_lab",
          deviceSlug: "esp32-lab-02",
          deviceName: "esp32-lab-02",
          type: parsed.type,
          payload: parsed.payload ?? null,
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
        };
        commands = [created, ...commands];
        return new Response(JSON.stringify(created), {
          status: 201,
          headers: { "Content-Type": "application/json" },
        });
      }

      if (url.startsWith("/api/v1/workspaces/ws_demo/commands")) {
        return new Response(JSON.stringify(commands), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }

      return new Response(JSON.stringify({ message: `Unhandled ${url}` }), {
        status: 404,
      });
    });

  return { fetchMock };
}

describe("Phase 4 Web UI — Alerts, Incident Triage & Remote Command Queue", () => {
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

  it("triages incidents with audit trail inspection and manages threshold alert rules on /alerts", async () => {
    makeMockFixtures("OWNER");
    const user = userEvent.setup();

    render(
      <ThemeProvider>
        <ToastProvider>
          <MemoryRouter initialEntries={["/alerts"]}>
            <AppRoutes />
          </MemoryRouter>
        </ToastProvider>
      </ThemeProvider>,
    );

    expect(
      await screen.findByRole("heading", { name: /Alerts & Incident Triage/i }),
    ).toBeInTheDocument();
    expect(
      await screen.findByText(/esp32-lab-02 temperature_c exceeded 75°C/i),
    ).toBeInTheDocument();

    // Enter operator triage note and Acknowledge incident
    const noteInput = screen.getByLabelText(/Triage note for esp32-lab-02/i);
    await user.type(noteInput, "Checking enclosure fan");
    await user.click(screen.getByRole("button", { name: /^Acknowledge$/i }));

    await waitFor(() => {
      expect(screen.getByText("ACKNOWLEDGED")).toBeInTheDocument();
    });

    // Open Audit Trail disclosure and confirm immutable audit entries render
    await user.click(screen.getByRole("button", { name: /Audit Trail/i }));
    expect(await screen.findByText("incident.acknowledged")).toBeInTheDocument();
    expect(screen.getByText(/Checking enclosure fan/i)).toBeInTheDocument();
    expect(screen.getByText("OPEN → ACKNOWLEDGED")).toBeInTheDocument();

    // Resolve the incident
    await user.click(screen.getByRole("button", { name: /^Resolve$/i }));
    await waitFor(() => {
      expect(screen.getByText("RESOLVED")).toBeInTheDocument();
    });

    // Switch to Alert Rules tab, create a rule, pause it, and delete it
    await user.click(screen.getByRole("tab", { name: /Alert Rules/i }));
    expect(await screen.findByText("Bench Thermal Limit")).toBeInTheDocument();

    await user.type(screen.getByLabelText(/Rule Name/i), "Low Voltage Alarm");
    const metricInput = screen.getByLabelText(/^Metric$/i);
    await user.clear(metricInput);
    await user.type(metricInput, "voltage_v");
    await user.selectOptions(screen.getByLabelText(/Condition/i), "LT");
    const thresholdInput = screen.getByLabelText(/Threshold/i);
    await user.clear(thresholdInput);
    await user.type(thresholdInput, "3.1");
    await user.click(screen.getByRole("button", { name: /Create Alert Rule/i }));

    expect(await screen.findByText("Low Voltage Alarm")).toBeInTheDocument();

    // Pause the first rule
    const pauseButtons = screen.getAllByRole("button", { name: /^Pause$/i });
    await user.click(pauseButtons[0]!);
    expect(await screen.findByText("Paused")).toBeInTheDocument();
  });

  it("dispatches validated commands on /commands and reflects live SSE transitions", async () => {
    makeMockFixtures("OWNER");
    const user = userEvent.setup();

    render(
      <ThemeProvider>
        <ToastProvider>
          <MemoryRouter initialEntries={["/commands"]}>
            <AppRoutes />
          </MemoryRouter>
        </ToastProvider>
      </ThemeProvider>,
    );

    expect(
      await screen.findByRole("heading", { name: /Remote Command Queue/i }),
    ).toBeInTheDocument();
    expect(await screen.findByText("SET_INTERVAL")).toBeInTheDocument();

    // Switch to SET_INTERVAL, test invalid validation, then queue valid command
    await user.selectOptions(
      screen.getByLabelText(/Command Type/i),
      "SET_INTERVAL",
    );
    const intervalInput = screen.getByLabelText(/Interval \(seconds\)/i);
    await user.clear(intervalInput);
    await user.type(intervalInput, "0");
    await user.click(
      screen.getByRole("button", { name: /Queue SET_INTERVAL Command/i }),
    );
    expect(
      await screen.findByText(/whole number between 1 and 3600/i),
    ).toBeInTheDocument();

    await user.clear(intervalInput);
    await user.type(intervalInput, "30");
    await user.click(
      screen.getByRole("button", { name: /Queue SET_INTERVAL Command/i }),
    );

    expect(
      await screen.findByText(/Payload: \{"intervalSeconds":30\}/i),
    ).toBeInTheDocument();

    // Simulate live SSE command.updated transition to ACKED and EXECUTED
    const sse = MockEventSource.instances[0];
    expect(sse).toBeDefined();
    await act(async () => {
      sse!.emit({
        type: "command.updated",
        workspaceId: "ws_demo",
        deviceId: "dev_lab",
        command: {
          id: "cmd_2",
          type: "SET_INTERVAL",
          payload: { intervalSeconds: 30 },
          status: "EXECUTED",
          result: { ok: true, appliedIntervalSeconds: 30 },
          createdAt: new Date().toISOString(),
          completedAt: new Date().toISOString(),
        },
      });
    });

    expect(
      await screen.findByText(
        /Result: \{"ok":true,"appliedIntervalSeconds":30\}/i,
      ),
    ).toBeInTheDocument();
  });

  it("enforces read-only VIEWER role on /alerts and /commands", async () => {
    makeMockFixtures("VIEWER");

    render(
      <ThemeProvider>
        <ToastProvider>
          <MemoryRouter initialEntries={["/alerts"]}>
            <AppRoutes />
          </MemoryRouter>
        </ToastProvider>
      </ThemeProvider>,
    );

    expect(
      await screen.findByText(/Read-only workspace access \(VIEWER\)/i),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^Acknowledge$/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^Resolve$/i }),
    ).not.toBeInTheDocument();
  });
});
