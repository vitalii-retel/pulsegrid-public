import { useState } from "react";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Select,
  StatusDot,
  useToast,
} from "@pulsegrid/design-system";
import {
  hasMinimumWorkspaceRole,
  type DeviceDetail,
  type SimulatorScenario,
  type SimulatorStatus,
  type WorkspaceRole,
} from "@pulsegrid/shared";
import { ApiError, pulseGridApi } from "../lib/api.js";

const SCENARIO_BUTTONS: ReadonlyArray<{
  scenario: SimulatorScenario;
  label: string;
  variant: "danger" | "secondary" | "ghost";
}> = [
  { scenario: "thermal_spike", label: "Thermal Spike", variant: "danger" },
  { scenario: "signal_drop", label: "Signal Drop", variant: "secondary" },
  { scenario: "voltage_sag", label: "Voltage Sag", variant: "secondary" },
  { scenario: "latency_spike", label: "Latency Spike", variant: "secondary" },
  { scenario: "recovery", label: "Recover Nominal", variant: "ghost" },
];

export interface SimulatorPanelProps {
  workspaceId: string;
  role: WorkspaceRole;
  devices: readonly DeviceDetail[];
  fixedDeviceId?: string;
  simulator: SimulatorStatus | null;
  onSimulatorChange: (status: SimulatorStatus) => void;
}

export function SimulatorPanel({
  workspaceId,
  role,
  devices,
  fixedDeviceId,
  simulator,
  onSimulatorChange,
}: SimulatorPanelProps) {
  const { notify } = useToast();
  const canOperate = hasMinimumWorkspaceRole(role, "OPERATOR");
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>("");
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const effectiveDeviceId =
    fixedDeviceId ??
    (devices.some((d) => d.id === selectedDeviceId)
      ? selectedDeviceId
      : (devices.find((d) => d.slug === "esp32-lab-02")?.id ??
        devices[0]?.id ??
        ""));

  const handleToggleRunning = async () => {
    if (!canOperate) return;
    const isRunning = simulator?.running ?? false;
    setBusyAction(isRunning ? "stop" : "start");
    try {
      const updated = isRunning
        ? await pulseGridApi.stopSimulator(workspaceId)
        : await pulseGridApi.startSimulator(workspaceId, { intervalMs: 2500 });
      onSimulatorChange(updated);
      notify({
        tone: isRunning ? "info" : "ok",
        title: isRunning ? "Simulator stopped" : "Telemetry simulator started",
        description: isRunning
          ? "Periodic telemetry generation paused."
          : `Streaming live readings every ${(updated.intervalMs / 1000).toFixed(1)}s via TelemetryIngestionService (auto-stops after 10 min).`,
      });
    } catch (err) {
      notify({
        tone: "error",
        title: "Simulator command failed",
        description:
          err instanceof ApiError ? err.message : "Unexpected simulator error.",
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleScenario = async (scenario: SimulatorScenario) => {
    if (!canOperate) return;
    setBusyAction(scenario);
    try {
      const result = await pulseGridApi.triggerSimulatorScenario(workspaceId, {
        scenario,
        ...(effectiveDeviceId ? { deviceId: effectiveDeviceId } : {}),
      });
      onSimulatorChange(result.status);
      const incidentsTriggered = result.ingestResults.reduce(
        (sum, r) => sum + r.triggeredIncidents.length,
        0,
      );
      notify({
        tone: scenario === "recovery" ? "ok" : "warn",
        title:
          scenario === "recovery"
            ? "Nominal readings restored"
            : `Scenario triggered: ${scenario.replace("_", " ")}`,
        description:
          incidentsTriggered > 0
            ? `Ingested fault telemetry and evaluated ${incidentsTriggered} alert incident${incidentsTriggered === 1 ? "" : "s"}.`
            : "Simulated fault readings ingested and broadcast live via SSE.",
      });
    } catch (err) {
      notify({
        tone: "error",
        title: "Failed to trigger scenario",
        description:
          err instanceof ApiError ? err.message : "Unexpected simulator error.",
      });
    } finally {
      setBusyAction(null);
    }
  };

  const effectiveDevice =
    devices.find((d) => d.id === effectiveDeviceId) ?? null;

  const isRunning = simulator?.running ?? false;
  const intervalSeconds = ((simulator?.intervalMs ?? 2500) / 1000).toFixed(1);
  const autoStopLabel = (() => {
    if (!simulator?.autoStopAt) return "auto-stops after 10 min";
    const date = new Date(simulator.autoStopAt);
    if (Number.isNaN(date.getTime())) return "auto-stops after 10 min";
    return `auto-stops at ${date.toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    })}`;
  })();

  return (
    <Card>
      <CardHeader
        action={
          <div className="simulator-header-badges">
            <StatusDot
              status={isRunning ? "ok" : "offline"}
              label={isRunning ? "Running" : "Stopped"}
              pulse={isRunning}
            />
            {simulator ? (
              <Badge tone="neutral" size="sm">
                {simulator.tickCount} ticks
              </Badge>
            ) : null}
          </div>
        }
      >
        <CardTitle>Telemetry Simulator</CardTitle>
        <CardDescription>
          Feeds the exact same <code>TelemetryIngestionService</code> pipeline
          as external HTTPS devices, triggering live SSE updates and alert
          evaluation.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="simulator-controls">
          <div className="simulator-stream-row">
            {canOperate ? (
              <>
                <Button
                  type="button"
                  variant={isRunning ? "secondary" : "primary"}
                  size="md"
                  disabled={busyAction !== null || devices.length === 0}
                  onClick={handleToggleRunning}
                >
                  {busyAction === "start"
                    ? "Starting..."
                    : busyAction === "stop"
                      ? "Stopping..."
                      : isRunning
                        ? "Stop Simulator"
                        : "Start Simulator"}
                </Button>
                <span className="simulator-stream-hint">
                  {isRunning
                    ? `Streaming periodic readings for all workspace devices every ${intervalSeconds}s (${autoStopLabel}).`
                    : `Generates periodic readings for all workspace devices every ${intervalSeconds}s (auto-stops after 10 min).`}
                </span>
              </>
            ) : (
              <Badge tone="neutral" size="sm">
                Read-only ({role}) — OPERATOR role required to control simulator
              </Badge>
            )}
          </div>

          {canOperate ? (
            <div
              className="simulator-scenario-box"
              role="group"
              aria-label="Fault scenario injection"
            >
              <div className="simulator-scenario-box__header">
                <div className="simulator-scenario-box__meta">
                  <span className="simulator-scenario-box__title">
                    Fault Scenario Injection
                  </span>
                  <span className="simulator-scenario-box__desc">
                    Trigger a one-click fault or recovery targeting the selected
                    device.
                  </span>
                </div>

                {!fixedDeviceId && devices.length > 0 ? (
                  <div className="simulator-target-select">
                    <Select
                      label="Scenario Target Device"
                      value={effectiveDeviceId}
                      onChange={(e) => setSelectedDeviceId(e.target.value)}
                      options={devices.map((d) => ({
                        value: d.id,
                        label: `${d.name} (${d.slug})`,
                      }))}
                    />
                  </div>
                ) : effectiveDevice ? (
                  <Badge tone="accent" size="sm">
                    Target: {effectiveDevice.name}
                    {effectiveDevice.name !== effectiveDevice.slug
                      ? ` (${effectiveDevice.slug})`
                      : ""}
                  </Badge>
                ) : null}
              </div>

              <div
                className="simulator-scenarios"
                role="group"
                aria-label="Fault scenarios"
              >
                {SCENARIO_BUTTONS.map((btn) => (
                  <Button
                    key={btn.scenario}
                    type="button"
                    variant={btn.variant}
                    size="sm"
                    disabled={busyAction !== null || devices.length === 0}
                    onClick={() => handleScenario(btn.scenario)}
                  >
                    {busyAction === btn.scenario ? "Triggering..." : btn.label}
                  </Button>
                ))}
              </div>
            </div>
          ) : null}

          {simulator && simulator.activeScenarios.length > 0 ? (
            <div className="simulator-active-list">
              <span className="simulator-active-label">Active Faults:</span>
              {simulator.activeScenarios.map((active) => (
                <Badge
                  key={`${active.deviceId}:${active.scenario}`}
                  tone="warn"
                  size="sm"
                >
                  {active.deviceSlug} · {active.scenario} (
                  {active.remainingTicks} ticks left)
                </Badge>
              ))}
            </div>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}
