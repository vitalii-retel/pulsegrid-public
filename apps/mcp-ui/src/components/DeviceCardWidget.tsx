import { useMemo, useState } from "react";
import { Badge, Button, StatusDot } from "@pulsegrid/design-system";
import {
  hasMinimumWorkspaceRole,
  type DeviceCardWidgetPayload,
  type DeviceStatus,
  type TelemetryWindow,
} from "@pulsegrid/shared";
import {
  extractStructuredPayload,
  extractTextMessage,
  usePulseGridWidget,
  type WidgetToolInvoker,
} from "../lib/mcp-widget-host.js";
import { ThresholdSparkChart } from "./ThresholdSparkChart.js";

const WINDOWS: readonly TelemetryWindow[] = ["15m", "1h", "6h", "24h"];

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

export interface DeviceCardWidgetProps {
  initialPayload?: DeviceCardWidgetPayload | null;
  customInvoker?: WidgetToolInvoker;
  onBackToFleet?: () => void;
}

export function DeviceCardWidget({
  initialPayload = null,
  customInvoker,
  onBackToFleet,
}: DeviceCardWidgetProps) {
  const { payload, setPayload, isLoading, error, callServerTool } =
    usePulseGridWidget<DeviceCardWidgetPayload>({
      appName: "PulseGrid Device Telemetry Card",
      expectedKind: "device-card",
      initialPayload,
      customInvoker,
    });

  const [selectedMetric, setSelectedMetric] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    tone: "info" | "error";
    text: string;
  } | null>(null);

  const canOperate = payload
    ? hasMinimumWorkspaceRole(payload.workspace.role, "OPERATOR")
    : false;

  const activeSeries = useMemo(() => {
    if (!payload || payload.series.length === 0) return null;
    if (selectedMetric) {
      const match = payload.series.find((s) => s.metric === selectedMetric);
      if (match) return match;
    }
    return payload.series[0] ?? null;
  }, [payload, selectedMetric]);

  const refreshDevice = async (nextWindow?: TelemetryWindow) => {
    if (!payload) return;
    setBusyAction("refresh");
    try {
      const res = await callServerTool("get_device_telemetry", {
        deviceId: payload.device.id,
        window: nextWindow ?? payload.window,
      });
      if (res.isError) {
        setFeedback({
          tone: "error",
          text: extractTextMessage(res) || "Failed to refresh telemetry.",
        });
        return;
      }
      const next = extractStructuredPayload<DeviceCardWidgetPayload>(
        res,
        "device-card",
      );
      if (next) {
        setPayload(next);
      }
    } catch (err) {
      setFeedback({
        tone: "error",
        text: err instanceof Error ? err.message : "Failed to refresh device.",
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleIncidentAction = async (
    incidentId: string,
    action: "acknowledge" | "resolve",
  ) => {
    setBusyAction(`${action}:${incidentId}`);
    setFeedback(null);
    try {
      const toolName =
        action === "acknowledge" ? "acknowledge_incident" : "resolve_incident";
      const res = await callServerTool(toolName, {
        incidentId,
        note: `Triggered from PulseGrid MCP App widget`,
      });
      if (res.isError) {
        setFeedback({
          tone: "error",
          text:
            extractTextMessage(res) ||
            `Unable to ${action} incident (check token role).`,
        });
        return;
      }
      setFeedback({
        tone: "info",
        text:
          action === "acknowledge"
            ? "Incident acknowledged and synced to live console."
            : "Incident resolved and synced to live console.",
      });
      await refreshDevice();
    } catch (err) {
      setFeedback({
        tone: "error",
        text: err instanceof Error ? err.message : `Failed to ${action} incident.`,
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSendCommand = async (type: "REBOOT" | "PING") => {
    if (!payload) return;
    setBusyAction(`cmd:${type}`);
    setFeedback(null);
    try {
      const res = await callServerTool("send_device_command", {
        deviceId: payload.device.id,
        type,
      });
      if (res.isError) {
        setFeedback({
          tone: "error",
          text:
            extractTextMessage(res) ||
            `Unable to queue ${type} command (check token role).`,
        });
        return;
      }
      setFeedback({
        tone: "info",
        text: `Queued ${type} command for ${payload.device.slug} (channel=mcp).`,
      });
      await refreshDevice();
    } catch (err) {
      setFeedback({
        tone: "error",
        text: err instanceof Error ? err.message : "Failed to queue command.",
      });
    } finally {
      setBusyAction(null);
    }
  };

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
            Waiting for device telemetry from PulseGrid MCP…
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="pg-widget-root">
      <section className="pg-widget-card" aria-label="Device Telemetry Card">
        <header className="pg-widget-header">
          <div className="pg-widget-title-group">
            <div className="pg-widget-title-row">
              {onBackToFleet ? (
                <Button variant="ghost" size="sm" onClick={onBackToFleet}>
                  ← Fleet
                </Button>
              ) : null}
              <StatusDot status={statusDotTone(payload.device.status)} />
              <h1 className="pg-widget-title">{payload.device.name}</h1>
              <Badge
                tone={
                  payload.device.status === "ONLINE"
                    ? "ok"
                    : payload.device.status === "DEGRADED"
                      ? "warn"
                      : "neutral"
                }
                size="sm"
              >
                {payload.device.status}
              </Badge>
              <Badge tone="accent" size="sm">
                {payload.workspace.role}
              </Badge>
            </div>
            <p className="pg-widget-subtitle">
              <span className="pg-mono">{payload.device.slug}</span> ·{" "}
              {payload.device.kind}
              {payload.device.location ? ` · ${payload.device.location}` : ""}
            </p>
          </div>

          <div className="pg-widget-actions">
            <div
              className="pg-widget-window-group"
              role="group"
              aria-label="Time window"
            >
              {WINDOWS.map((win) => (
                <Button
                  key={win}
                  size="sm"
                  variant={payload.window === win ? "primary" : "ghost"}
                  disabled={busyAction !== null}
                  onClick={() => void refreshDevice(win)}
                >
                  {win}
                </Button>
              ))}
            </div>
            <Button
              size="sm"
              variant="secondary"
              disabled={busyAction !== null}
              onClick={() => void refreshDevice()}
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

        {payload.latestMetrics.length > 0 ? (
          <div className="pg-widget-metrics-strip" role="list" aria-label="Live metrics">
            {payload.latestMetrics.map((m) => {
              const isSelected = activeSeries?.metric === m.metric;
              return (
                <button
                  key={m.metric}
                  type="button"
                  role="listitem"
                  className={`pg-widget-metric-pill${isSelected ? " pg-widget-metric-pill--active" : ""}`}
                  onClick={() => setSelectedMetric(m.metric)}
                  aria-pressed={isSelected}
                >
                  <span className="pg-widget-metric-pill__name">{m.metric}</span>
                  <span className="pg-widget-metric-pill__val">
                    {Number.isInteger(m.value) ? m.value : m.value.toFixed(1)}
                    {m.unit ?? ""}
                  </span>
                </button>
              );
            })}
          </div>
        ) : null}

        {activeSeries ? (
          <ThresholdSparkChart
            series={activeSeries}
            rules={payload.alertRules}
          />
        ) : (
          <div className="pg-widget-empty">
            No telemetry series recorded in the {payload.window} window yet.
          </div>
        )}

        <div className="pg-widget-list">
          <h2 className="pg-widget-section-title">
            Active Incidents ({payload.activeIncidents.length})
          </h2>
          {payload.activeIncidents.length === 0 ? (
            <p className="pg-widget-subtitle">
              No open or acknowledged incidents on this device.
            </p>
          ) : (
            payload.activeIncidents.map((inc) => (
              <div
                key={inc.id}
                className={`pg-widget-incident${inc.severity === "WARNING" ? " pg-widget-incident--warn" : ""}`}
              >
                <div className="pg-widget-incident__text">
                  <div className="pg-widget-incident__title">{inc.title}</div>
                  <div className="pg-widget-incident__meta">
                    <span className="pg-mono">{inc.severity}</span> ·{" "}
                    <span className="pg-mono">{inc.status}</span> · observed{" "}
                    <span className="pg-mono">{inc.observedValue}</span>
                  </div>
                </div>
                <div className="pg-widget-actions">
                  {inc.status === "OPEN" ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={!canOperate || busyAction !== null}
                      onClick={() =>
                        void handleIncidentAction(inc.id, "acknowledge")
                      }
                    >
                      {busyAction === `acknowledge:${inc.id}`
                        ? "Acknowledging…"
                        : "Acknowledge Alert"}
                    </Button>
                  ) : null}
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={!canOperate || busyAction !== null}
                    onClick={() => void handleIncidentAction(inc.id, "resolve")}
                  >
                    {busyAction === `resolve:${inc.id}`
                      ? "Resolving…"
                      : "Resolve"}
                  </Button>
                </div>
              </div>
            ))
          )}
        </div>

        <footer className="pg-widget-footer">
          <div className="pg-widget-actions">
            <Button
              size="sm"
              variant="danger"
              disabled={!canOperate || busyAction !== null}
              onClick={() => void handleSendCommand("REBOOT")}
            >
              {busyAction === "cmd:REBOOT"
                ? "Queuing Reboot…"
                : "Send Reboot Command"}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={!canOperate || busyAction !== null}
              onClick={() => void handleSendCommand("PING")}
            >
              {busyAction === "cmd:PING" ? "Queuing Ping…" : "Ping Device"}
            </Button>
            {!canOperate ? (
              <span className="pg-widget-subtitle">
                Read-only ({payload.workspace.role} token)
              </span>
            ) : null}
          </div>
          <span className="pg-mono">
            {payload.recentCommands.length > 0
              ? `Last cmd: ${payload.recentCommands[0]!.type} (${payload.recentCommands[0]!.status})`
              : "No recent commands"}
          </span>
        </footer>
      </section>
    </div>
  );
}
