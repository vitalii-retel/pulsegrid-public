import { useState } from "react";
import { Badge, Button, StatusDot } from "@pulsegrid/design-system";
import {
  hasMinimumWorkspaceRole,
  type DeviceCardWidgetPayload,
  type DeviceStatus,
  type FleetStatusWidgetPayload,
} from "@pulsegrid/shared";
import {
  extractStructuredPayload,
  extractTextMessage,
  usePulseGridWidget,
  type WidgetToolInvoker,
} from "../lib/mcp-widget-host.js";
import { DeviceCardWidget } from "./DeviceCardWidget.js";

function statusDotTone(
  status: DeviceStatus,
): "ok" | "warn" | "error" | "offline" {
  switch (status) {
    case "ONLINE":
      return "ok";
    case "DEGRADED":
      return "warn";
    case "MAINTENANCE":
      return "error";
    case "OFFLINE":
      return "offline";
  }
}

export interface FleetStatusWidgetProps {
  initialPayload?: FleetStatusWidgetPayload | null;
  customInvoker?: WidgetToolInvoker;
}

export function FleetStatusWidget({
  initialPayload = null,
  customInvoker,
}: FleetStatusWidgetProps) {
  const { payload, setPayload, isLoading, error, callServerTool } =
    usePulseGridWidget<FleetStatusWidgetPayload>({
      appName: "PulseGrid Fleet Status Card",
      expectedKind: "fleet-status",
      initialPayload,
      customInvoker,
    });

  const [inspectedDevice, setInspectedDevice] =
    useState<DeviceCardWidgetPayload | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    tone: "info" | "error";
    text: string;
  } | null>(null);

  const canOperate = payload
    ? hasMinimumWorkspaceRole(payload.workspace.role, "OPERATOR")
    : false;

  const refreshFleet = async () => {
    setBusyAction("refresh");
    try {
      const res = await callServerTool("list_devices", {});
      if (res.isError) {
        setFeedback({
          tone: "error",
          text: extractTextMessage(res) || "Failed to refresh fleet status.",
        });
        return;
      }
      const next = extractStructuredPayload<FleetStatusWidgetPayload>(
        res,
        "fleet-status",
      );
      if (next) {
        setPayload(next);
      }
    } catch (err) {
      setFeedback({
        tone: "error",
        text: err instanceof Error ? err.message : "Failed to refresh fleet.",
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleSimulator = async () => {
    if (!payload) return;
    const nextAction = payload.simulator.running ? "stop" : "start";
    setBusyAction("sim");
    setFeedback(null);
    try {
      const res = await callServerTool("toggle_simulator", {
        action: nextAction,
      });
      if (res.isError) {
        setFeedback({
          tone: "error",
          text: extractTextMessage(res) || "Unable to control simulator.",
        });
        return;
      }
      setFeedback({
        tone: "info",
        text:
          nextAction === "start"
            ? "Telemetry simulator started (live SSE streaming)."
            : "Telemetry simulator stopped.",
      });
      await refreshFleet();
    } catch (err) {
      setFeedback({
        tone: "error",
        text: err instanceof Error ? err.message : "Failed to toggle simulator.",
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleInspectDevice = async (deviceId: string) => {
    setBusyAction(`inspect:${deviceId}`);
    setFeedback(null);
    try {
      const res = await callServerTool("get_device_telemetry", {
        deviceId,
        window: "6h",
      });
      if (res.isError) {
        setFeedback({
          tone: "error",
          text: extractTextMessage(res) || "Unable to inspect device telemetry.",
        });
        return;
      }
      const detail = extractStructuredPayload<DeviceCardWidgetPayload>(
        res,
        "device-card",
      );
      if (detail) {
        setInspectedDevice(detail);
      }
    } catch (err) {
      setFeedback({
        tone: "error",
        text: err instanceof Error ? err.message : "Failed to load device card.",
      });
    } finally {
      setBusyAction(null);
    }
  };

  if (inspectedDevice) {
    return (
      <DeviceCardWidget
        initialPayload={inspectedDevice}
        customInvoker={callServerTool}
        onBackToFleet={() => {
          setInspectedDevice(null);
          void refreshFleet();
        }}
      />
    );
  }

  if (error && !payload) {
    return (
      <div className="pg-widget-root">
        <div className="pg-widget-card">
          <div className="pg-widget-feedback pg-widget-feedback--error">
            {error}
          </div>
        </div>
      </div>
    );
  }

  if (!payload || isLoading) {
    return (
      <div className="pg-widget-root">
        <div className="pg-widget-card">
          <p className="pg-widget-subtitle">
            Waiting for fleet summary from PulseGrid MCP…
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="pg-widget-root">
      <section className="pg-widget-card" aria-label="Fleet Status Card">
        <header className="pg-widget-header">
          <div className="pg-widget-title-group">
            <div className="pg-widget-title-row">
              <h1 className="pg-widget-title">{payload.workspace.name}</h1>
              <Badge tone="accent" size="sm">
                {payload.workspace.role}
              </Badge>
              <Badge
                tone={payload.simulator.running ? "ok" : "neutral"}
                size="sm"
              >
                {payload.simulator.running ? "Simulator Live" : "Simulator Idle"}
              </Badge>
            </div>
            <p className="pg-widget-subtitle">
              Workspace <span className="pg-mono">{payload.workspace.slug}</span>{" "}
              · {payload.counts.alertRules} alert rules
            </p>
          </div>

          <div className="pg-widget-actions">
            {canOperate ? (
              <Button
                size="sm"
                variant={payload.simulator.running ? "secondary" : "primary"}
                disabled={busyAction !== null}
                onClick={() => void handleToggleSimulator()}
              >
                {busyAction === "sim"
                  ? "Updating…"
                  : payload.simulator.running
                    ? "Stop Simulator"
                    : "Start Simulator"}
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="secondary"
              disabled={busyAction !== null}
              onClick={() => void refreshFleet()}
            >
              {busyAction === "refresh" ? "Refreshing…" : "Refresh"}
            </Button>
          </div>
        </header>

        {feedback ? (
          <div
            role="status"
            className={`pg-widget-feedback${feedback.tone === "error" ? " pg-widget-feedback--error" : ""}`}
          >
            {feedback.text}
          </div>
        ) : null}

        <div className="pg-widget-kpis">
          <div className="pg-widget-kpi">
            <span className="pg-widget-kpi__label">Online</span>
            <span className="pg-widget-kpi__value pg-widget-kpi__value--ok">
              {payload.counts.online}
            </span>
          </div>
          <div className="pg-widget-kpi">
            <span className="pg-widget-kpi__label">Degraded</span>
            <span className="pg-widget-kpi__value pg-widget-kpi__value--warn">
              {payload.counts.degraded}
            </span>
          </div>
          <div className="pg-widget-kpi">
            <span className="pg-widget-kpi__label">Offline</span>
            <span className="pg-widget-kpi__value">
              {payload.counts.offline}
            </span>
          </div>
          <div className="pg-widget-kpi">
            <span className="pg-widget-kpi__label">Open Alerts</span>
            <span
              className={`pg-widget-kpi__value${payload.counts.openIncidents > 0 ? " pg-widget-kpi__value--error" : ""}`}
            >
              {payload.counts.openIncidents}
            </span>
          </div>
        </div>

        <div className="pg-widget-list" role="list" aria-label="Fleet devices">
          {payload.devices.length === 0 ? (
            <div className="pg-widget-empty">
              No devices match this filter in {payload.workspace.name}.
            </div>
          ) : (
            payload.devices.map((device) => (
              <div
                key={device.id}
                role="listitem"
                className="pg-widget-device-row"
              >
                <div className="pg-widget-device-main">
                  <div className="pg-widget-device-name">
                    <StatusDot status={statusDotTone(device.status)} />
                    <span>{device.name}</span>
                    {device.openIncidentsCount > 0 ? (
                      <Badge tone="error" size="sm">
                        {device.openIncidentsCount} alert
                        {device.openIncidentsCount > 1 ? "s" : ""}
                      </Badge>
                    ) : null}
                  </div>
                  <div className="pg-widget-device-meta">
                    <span className="pg-mono">{device.slug}</span>
                    <span>{device.kind}</span>
                    {device.location ? <span>{device.location}</span> : null}
                  </div>
                </div>

                <div className="pg-widget-actions">
                  {device.latestMetrics.slice(0, 2).map((m) => (
                    <Badge key={m.metric} tone="neutral" size="sm">
                      {m.metric}: {Number.isInteger(m.value) ? m.value : m.value.toFixed(1)}
                      {m.unit ?? ""}
                    </Badge>
                  ))}
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busyAction !== null}
                    onClick={() => void handleInspectDevice(device.id)}
                  >
                    {busyAction === `inspect:${device.id}`
                      ? "Loading…"
                      : "Inspect"}
                  </Button>
                </div>
              </div>
            ))
          )}
        </div>

        <footer className="pg-widget-footer">
          <span>
            {payload.counts.total} device{payload.counts.total === 1 ? "" : "s"}{" "}
            monitored
          </span>
          <span className="pg-mono">PulseGrid MCP App · ui://pulsegrid</span>
        </footer>
      </section>
    </div>
  );
}
