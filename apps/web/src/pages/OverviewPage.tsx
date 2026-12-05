import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  Input,
  Select,
  Sparkline,
  StatusDot,
  useToast,
} from "@pulsegrid/design-system";
import {
  hasMinimumWorkspaceRole,
  type DeviceApiKeyCreated,
  type DeviceApiKeyMetadata,
  type DeviceDetail,
  type DeviceStatus,
  type IncidentSummary,
  type SimulatorStatus,
  type TelemetryQueryResponse,
  type TelemetryWindow,
  type WorkspaceOverview,
  type WorkspaceStreamEvent,
  type WorkspaceSummary,
} from "@pulsegrid/shared";
import { useAuth } from "../auth/AuthContext.js";
import { DeviceRegistrationCard } from "../components/DeviceRegistrationCard.js";
import { SecretKeyBanner } from "../components/SecretKeyBanner.js";
import { SimulatorPanel } from "../components/SimulatorPanel.js";
import {
  TIME_WINDOWS,
  TelemetryChart,
  type ZoomRange,
} from "../components/TelemetryChart.js";
import { useWorkspaceStream } from "../hooks/useWorkspaceStream.js";
import { ApiError, pulseGridApi } from "../lib/api.js";
import {
  deviceBadgeTone,
  deviceDotTone,
  formatRelativeTime,
  mergeTelemetryPoints,
} from "../lib/telemetry-utils.js";
import {
  parseEnumParam,
  parseStringParam,
  parseZoomRangeParams,
  useUrlState,
} from "../lib/url-state.js";

interface PreviewNode {
  id: string;
  name: string;
  kind: string;
  status: DeviceStatus;
  metric: string;
  value: string;
  unit: string;
  tone: "ok" | "warn" | "accent";
  threshold?: number;
  series: readonly number[];
}

function formatTrendDelta(series: readonly number[], unit: string): string {
  const first = series[0] ?? 0;
  const last = series[series.length - 1] ?? 0;
  const delta = last - first;
  const arrow = delta > 0 ? "↑" : delta < 0 ? "↓" : "→";
  const sign = delta > 0 ? "+" : "";
  return `${arrow} ${sign}${delta.toFixed(1)}${unit}`;
}

const PREVIEW_NODES: readonly PreviewNode[] = [
  {
    id: "pve-01",
    name: "proxmox-node-01",
    kind: "Proxmox Host",
    status: "ONLINE",
    metric: "CPU Package",
    value: "58.4",
    unit: "°C",
    tone: "ok",
    series: [52, 54, 53, 55, 57, 56, 59, 58.4],
  },
  {
    id: "esp-rack",
    name: "esp32-rack-env",
    kind: "ESP32-S3 Sensor",
    status: "DEGRADED",
    metric: "Intake Temp",
    value: "34.2",
    unit: "°C",
    tone: "warn",
    threshold: 35,
    series: [26, 27, 28, 29, 31, 32.5, 33.8, 34.2],
  },
  {
    id: "gw-eu1",
    name: "edge-gw-eu1",
    kind: "Cloudflare Tunnel",
    status: "ONLINE",
    metric: "Ingress RTT",
    value: "11.4",
    unit: "ms",
    tone: "accent",
    series: [12.1, 11.8, 13.0, 11.2, 10.9, 11.6, 11.1, 11.4],
  },
];

function DeviceKeysSection({
  workspaceId,
  devices,
}: {
  workspaceId: string;
  devices: DeviceDetail[];
}) {
  const { notify } = useToast();
  const [selectedDeviceId, setSelectedDeviceId] = useState(
    () => devices[0]?.id ?? "",
  );
  const effectiveDeviceId = devices.some((d) => d.id === selectedDeviceId)
    ? selectedDeviceId
    : (devices[0]?.id ?? "");

  const [keys, setKeys] = useState<DeviceApiKeyMetadata[]>([]);
  const [keyName, setKeyName] = useState("");
  const [keyBusy, setKeyBusy] = useState(false);
  const [newlyCreatedKey, setNewlyCreatedKey] =
    useState<DeviceApiKeyCreated | null>(null);

  useEffect(() => {
    if (!effectiveDeviceId) {
      return;
    }

    let cancelled = false;
    pulseGridApi
      .listDeviceKeys(workspaceId, effectiveDeviceId)
      .then((list) => {
        if (!cancelled) setKeys(list);
      })
      .catch(() => {
        if (!cancelled) setKeys([]);
      });

    return () => {
      cancelled = true;
    };
  }, [workspaceId, effectiveDeviceId]);

  const handleCreateKey = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!effectiveDeviceId || !keyName.trim()) return;
    setKeyBusy(true);
    try {
      const created = await pulseGridApi.createDeviceKey(
        workspaceId,
        effectiveDeviceId,
        { name: keyName.trim() },
      );
      setNewlyCreatedKey(created);
      setKeys((prev) => [created.key, ...prev]);
      setKeyName("");
      notify({
        tone: "ok",
        title: "Device API key created",
        description: "Copy the secret now — it will not be displayed again.",
      });
    } catch (err) {
      notify({
        tone: "error",
        title: "Failed to create key",
        description:
          err instanceof ApiError ? err.message : "Unexpected error.",
      });
    } finally {
      setKeyBusy(false);
    }
  };

  const handleRevokeKey = async (keyId: string) => {
    if (!effectiveDeviceId) return;
    setKeyBusy(true);
    try {
      const updated = await pulseGridApi.revokeDeviceKey(
        workspaceId,
        effectiveDeviceId,
        keyId,
      );
      setKeys((prev) => prev.map((k) => (k.id === keyId ? updated : k)));
      notify({
        tone: "warn",
        title: "Device API key revoked",
        description: `Prefix ${updated.keyPrefix} will be rejected immediately.`,
      });
    } catch (err) {
      notify({
        tone: "error",
        title: "Failed to revoke key",
        description:
          err instanceof ApiError ? err.message : "Unexpected error.",
      });
    } finally {
      setKeyBusy(false);
    }
  };

  return (
    <section className="section-block" aria-labelledby="device-keys-heading">
      <div className="section-header">
        <div>
          <h2 id="device-keys-heading" className="section-title">
            Device API Keys (OWNER)
          </h2>
          <p className="section-desc">
            Generate scoped <code>pg_dev_*</code> Bearer tokens. Plaintext
            secrets are shown once and stored strictly as SHA-256 hashes.
          </p>
        </div>
      </div>

      <Card>
        <CardContent>
          <div className="key-controls">
            <Select
              label="Target Device"
              value={effectiveDeviceId}
              onChange={(e) => {
                setSelectedDeviceId(e.target.value);
                setNewlyCreatedKey(null);
                setKeys([]);
              }}
              options={devices.map((d) => ({
                value: d.id,
                label: `${d.name} (${d.slug})`,
              }))}
            />

            <form className="key-create-form" onSubmit={handleCreateKey}>
              <Input
                label="New Key Label"
                placeholder="e.g. ESP32 Firmware Ingest"
                value={keyName}
                onChange={(e) => setKeyName(e.target.value)}
                required
              />
              <Button
                type="submit"
                variant="primary"
                disabled={keyBusy || !keyName.trim()}
              >
                Generate Device Key
              </Button>
            </form>
          </div>

          {newlyCreatedKey ? (
            <SecretKeyBanner plaintextKey={newlyCreatedKey.plaintextKey} />
          ) : null}

          <div className="key-list">
            {keys.length === 0 ? (
              <p className="section-desc">
                No API keys created for this device yet.
              </p>
            ) : (
              keys.map((key) => (
                <div key={key.id} className="key-row">
                  <div>
                    <div className="key-row__title">{key.name}</div>
                    <div className="key-row__meta pg-mono">
                      {key.keyPrefix}••••••••
                      {key.revokedAt ? " · REVOKED" : " · ACTIVE"}
                    </div>
                  </div>
                  <div className="key-row__actions">
                    <Badge tone={key.revokedAt ? "error" : "ok"} size="sm">
                      {key.revokedAt ? "Revoked" : "Active"}
                    </Badge>
                    {!key.revokedAt ? (
                      <Button
                        variant="danger"
                        size="sm"
                        disabled={keyBusy}
                        onClick={() => handleRevokeKey(key.id)}
                      >
                        Revoke
                      </Button>
                    ) : null}
                  </div>
                </div>
              ))
            )}
          </div>
        </CardContent>
      </Card>
    </section>
  );
}

function AuthenticatedWorkspaceView({
  activeWorkspace,
  workspaces,
  onSelectWorkspace,
}: {
  activeWorkspace: WorkspaceSummary;
  workspaces: WorkspaceSummary[];
  onSelectWorkspace: (workspaceId: string) => void;
}) {
  const { notify } = useToast();
  const canOperate = hasMinimumWorkspaceRole(activeWorkspace.role, "OPERATOR");
  const [overview, setOverview] = useState<WorkspaceOverview | null>(null);
  const [devices, setDevices] = useState<DeviceDetail[]>([]);
  const [incidents, setIncidents] = useState<IncidentSummary[]>([]);
  const [busyIncidentId, setBusyIncidentId] = useState<string | null>(null);
  const [simulator, setSimulator] = useState<SimulatorStatus | null>(null);
  const [telemetry, setTelemetry] = useState<TelemetryQueryResponse | null>(
    null,
  );
  const { searchParams, updateParams } = useUrlState();
  const windowRange = parseEnumParam(
    searchParams.get("window"),
    TIME_WINDOWS,
    "6h",
  );
  const fromParam = searchParams.get("from");
  const toParam = searchParams.get("to");
  const zoomRange = useMemo(
    () => parseZoomRangeParams(fromParam, toParam),
    [fromParam, toParam],
  );
  const selectedZone = parseStringParam(searchParams.get("zone"), "__all__");
  const selectedMetric = parseStringParam(
    searchParams.get("metric"),
    "__all__",
  );

  const setWindowRange = (next: TelemetryWindow) => {
    updateParams(
      {
        window: next === "6h" ? null : next,
        from: null,
        to: null,
      },
      { replace: true },
    );
  };
  const setZoomRange = (next: ZoomRange | null) => {
    updateParams(
      next
        ? { from: next.from, to: next.to }
        : { from: null, to: null },
      { replace: true },
    );
  };
  const setSelectedZone = (next: string) => {
    updateParams(
      { zone: next === "__all__" ? null : next },
      { replace: true },
    );
  };
  const setSelectedMetric = (next: string) => {
    updateParams(
      { metric: next === "__all__" ? null : next },
      { replace: true },
    );
  };
  const [loadedTelemetryKey, setLoadedTelemetryKey] = useState<string | null>(
    null,
  );
  const [loadingWorkspace, setLoadingWorkspace] = useState(true);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const showRegisterDevice = searchParams.get("action") === "register";
  const setShowRegisterDevice = (open: boolean) => {
    updateParams({ action: open ? "register" : null }, { replace: false });
  };

  const telemetryKey = `${activeWorkspace.id}:${windowRange}:${zoomRange?.from ?? ""}:${zoomRange?.to ?? ""}:${selectedZone}:${selectedMetric}`;
  const telemetryLoading = loadedTelemetryKey !== telemetryKey;

  useEffect(() => {
    let cancelled = false;

    Promise.all([
      pulseGridApi.getWorkspaceOverview(activeWorkspace.id),
      pulseGridApi.listDevices(activeWorkspace.id),
      pulseGridApi.getSimulatorStatus(activeWorkspace.id).catch(() => null),
      pulseGridApi.listIncidents(activeWorkspace.id).catch(() => []),
    ])
      .then(([wsOverview, wsDevices, simStatus, wsIncidents]) => {
        if (cancelled) return;
        setOverview(wsOverview);
        setDevices(wsDevices);
        if (simStatus) setSimulator(simStatus);
        setIncidents(wsIncidents);
        setWorkspaceError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setWorkspaceError(
          err instanceof ApiError
            ? err.message
            : "Failed to load workspace overview.",
        );
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingWorkspace(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activeWorkspace.id]);

  useEffect(() => {
    let cancelled = false;

    pulseGridApi
      .queryTelemetry(activeWorkspace.id, {
        ...(zoomRange
          ? { from: zoomRange.from, to: zoomRange.to }
          : { window: windowRange }),
        ...(selectedZone !== "__all__" ? { location: selectedZone } : {}),
        ...(selectedMetric !== "__all__" ? { metric: selectedMetric } : {}),
      })
      .then((res) => {
        if (!cancelled) setTelemetry(res);
      })
      .catch(() => {
        // Degrade gracefully when telemetry query is unavailable
      })
      .finally(() => {
        if (!cancelled) setLoadedTelemetryKey(telemetryKey);
      });

    return () => {
      cancelled = true;
    };
  }, [
    activeWorkspace.id,
    windowRange,
    zoomRange,
    selectedZone,
    selectedMetric,
    telemetryKey,
  ]);

  const handleStreamEvent = useCallback(
    (event: WorkspaceStreamEvent) => {
      if (event.type === "simulator.updated") {
        setSimulator(event.simulator);
        return;
      }

      if (event.type === "telemetry.ingested") {
        setDevices((prev) =>
          prev.map((d) =>
            d.id === event.deviceId
              ? {
                  ...d,
                  status: event.deviceStatus,
                  lastSeenAt: event.lastSeenAt,
                }
              : d,
          ),
        );

        setOverview((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            counts: {
              ...prev.counts,
              telemetryPoints:
                prev.counts.telemetryPoints + event.points.length,
            },
          };
        });

        if (!zoomRange) {
          setTelemetry((prev) =>
            mergeTelemetryPoints(prev, event.points, {
              location: selectedZone !== "__all__" ? selectedZone : undefined,
              metric: selectedMetric !== "__all__" ? selectedMetric : undefined,
            }),
          );
        }
        return;
      }

      if (event.type === "incident.updated") {
        setIncidents((prev) => {
          const exists = prev.some((inc) => inc.id === event.incident.id);
          const next = exists
            ? prev.map((inc) =>
                inc.id === event.incident.id ? event.incident : inc,
              )
            : [event.incident, ...prev].slice(0, 30);

          const openCount = next.filter(
            (i) => i.status === "OPEN" || i.status === "ACKNOWLEDGED",
          ).length;
          setOverview((ov) =>
            ov
              ? {
                  ...ov,
                  counts: {
                    ...ov.counts,
                    openIncidents: openCount,
                  },
                }
              : ov,
          );
          return next;
        });
        return;
      }

      if (event.type === "alert_rule.updated") {
        setOverview((ov) => {
          if (!ov) return ov;
          const delta =
            event.action === "created"
              ? 1
              : event.action === "deleted"
                ? -1
                : 0;
          if (delta === 0) return ov;
          return {
            ...ov,
            counts: {
              ...ov.counts,
              alertRules: Math.max(0, ov.counts.alertRules + delta),
            },
          };
        });
        return;
      }

      if (event.type === "device.updated") {
        setDevices((prev) => {
          const next = prev.map((d) =>
            d.id === event.device.id ? event.device : d,
          );
          const onlineCount = next.filter((d) => d.status === "ONLINE").length;
          setOverview((ov) =>
            ov
              ? {
                  ...ov,
                  counts: {
                    ...ov.counts,
                    onlineDevices: onlineCount,
                  },
                }
              : ov,
          );
          return next;
        });
      }
    },
    [zoomRange, selectedZone, selectedMetric],
  );

  const { connectionState } = useWorkspaceStream(
    activeWorkspace.id,
    handleStreamEvent,
  );

  const zones = useMemo(() => {
    const unique = new Set<string>();
    for (const d of devices) {
      if (d.location) unique.add(d.location);
    }
    if (selectedZone !== "__all__") {
      unique.add(selectedZone);
    }
    return Array.from(unique).sort();
  }, [devices, selectedZone]);

  const metrics = useMemo(() => {
    const unique = new Set<string>();
    for (const s of telemetry?.series ?? []) {
      unique.add(s.metric);
    }
    if (selectedMetric !== "__all__") {
      unique.add(selectedMetric);
    }
    return Array.from(unique).sort();
  }, [telemetry, selectedMetric]);

  // Primary series per device for sparklines on fleet cards
  const primarySeriesByDevice = useMemo(() => {
    const map = new Map<
      string,
      { metric: string; unit: string; values: number[]; latest: number }
    >();
    for (const s of telemetry?.series ?? []) {
      if (!map.has(s.deviceId)) {
        map.set(s.deviceId, {
          metric: s.metric,
          unit: s.unit ?? "",
          values: s.points.map((p) => p.value),
          latest: s.stats.latest,
        });
      }
    }
    return map;
  }, [telemetry]);

  const activeIncidents = useMemo(
    () =>
      incidents.filter(
        (inc) => inc.status === "OPEN" || inc.status === "ACKNOWLEDGED",
      ),
    [incidents],
  );

  const handleQuickIncidentAction = async (
    incident: IncidentSummary,
    action: "acknowledge" | "resolve",
  ) => {
    setBusyIncidentId(incident.id);
    try {
      const updated =
        action === "acknowledge"
          ? await pulseGridApi.acknowledgeIncident(
              activeWorkspace.id,
              incident.id,
            )
          : await pulseGridApi.resolveIncident(
              activeWorkspace.id,
              incident.id,
            );
      setIncidents((prev) => {
        const next = prev.map((inc) =>
          inc.id === updated.id ? updated : inc,
        );
        const openCount = next.filter(
          (i) => i.status === "OPEN" || i.status === "ACKNOWLEDGED",
        ).length;
        setOverview((ov) =>
          ov
            ? {
                ...ov,
                counts: {
                  ...ov.counts,
                  openIncidents: openCount,
                },
              }
            : ov,
        );
        return next;
      });
      notify({
        tone: action === "resolve" ? "ok" : "warn",
        title:
          action === "acknowledge"
            ? "Incident acknowledged"
            : "Incident resolved",
        description: updated.title,
      });
    } catch (err) {
      notify({
        tone: "error",
        title: `Could not ${action} incident`,
        description:
          err instanceof ApiError ? err.message : "Unexpected error.",
      });
    } finally {
      setBusyIncidentId(null);
    }
  };

  return (
    <div className="page-stack">
      <Card variant="elevated">
        <CardContent>
          <div className="hero-card">
            <div className="hero-card__top">
              <div>
                <div className="hero-eyebrow">
                  {activeWorkspace.isDemo ? (
                    <Badge tone="accent" dot>
                      Seeded Demo Workspace
                    </Badge>
                  ) : (
                    <Badge tone="ok" dot>
                      Authenticated Workspace
                    </Badge>
                  )}
                  <Badge tone="neutral">{activeWorkspace.role}</Badge>
                  <StatusDot
                    status={
                      connectionState === "live"
                        ? "ok"
                        : connectionState === "reconnecting"
                          ? "warn"
                          : "offline"
                    }
                    label={
                      connectionState === "live"
                        ? "SSE Live Stream"
                        : connectionState === "reconnecting"
                          ? "Reconnecting Stream"
                          : "Stream Idle"
                    }
                    pulse={connectionState === "live"}
                  />
                </div>
                <h1 className="hero-title">{activeWorkspace.name}</h1>
                <p className="hero-subtitle">
                  Workspace slug{" "}
                  <code className="pg-mono">{activeWorkspace.slug}</code>. Live
                  telemetry ingestion, built-in fault simulator, and real-time
                  SSE updates scoped strictly to this workspace.
                </p>
              </div>

              {workspaces.length > 1 ? (
                <div className="workspace-switcher">
                  <Select
                    label="Active Workspace"
                    value={activeWorkspace.id}
                    onChange={(e) => {
                      updateParams(
                        {
                          zone: null,
                          metric: null,
                          from: null,
                          to: null,
                          action: null,
                        },
                        { replace: true },
                      );
                      onSelectWorkspace(e.target.value);
                    }}
                    options={workspaces.map((ws) => ({
                      value: ws.id,
                      label: `${ws.name} (${ws.role})`,
                    }))}
                  />
                </div>
              ) : null}
            </div>
          </div>
        </CardContent>
      </Card>

      {workspaceError ? (
        <Alert
          tone="error"
          title="Could not load workspace"
          description={workspaceError}
        />
      ) : null}

      {overview ? (
        <section className="section-block" aria-labelledby="ws-stats-heading">
          <h2 id="ws-stats-heading" className="section-title">
            Fleet Summary
          </h2>
          <div className="workspace-stats">
            <Card>
              <CardContent>
                <div className="stat-label">Registered Devices</div>
                <div className="stat-value pg-mono">
                  {overview.counts.devices}
                </div>
                <div className="stat-sub">
                  {overview.counts.onlineDevices} online
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent>
                <div className="stat-label">Active Incidents</div>
                <div className="stat-value pg-mono">
                  {overview.counts.openIncidents}
                </div>
                <div className="stat-sub">Open or acknowledged</div>
              </CardContent>
            </Card>
            <Card>
              <CardContent>
                <div className="stat-label">Alert Rules</div>
                <div className="stat-value pg-mono">
                  {overview.counts.alertRules}
                </div>
                <div className="stat-sub">Threshold policies</div>
              </CardContent>
            </Card>
            <Card>
              <CardContent>
                <div className="stat-label">Telemetry Points</div>
                <div className="stat-value pg-mono">
                  {overview.counts.telemetryPoints}
                </div>
                <div className="stat-sub">Persisted readings</div>
              </CardContent>
            </Card>
          </div>
        </section>
      ) : null}

      {/* Built-In Telemetry Simulator Controls */}
      <section className="section-block" aria-labelledby="simulator-heading">
        <h2 id="simulator-heading" className="section-title">
          Live Telemetry Simulator
        </h2>
        <SimulatorPanel
          workspaceId={activeWorkspace.id}
          role={activeWorkspace.role}
          devices={devices}
          simulator={simulator}
          onSimulatorChange={setSimulator}
        />
      </section>

      {/* Interactive Fleet Time-Range Chart */}
      <section className="section-block" aria-labelledby="fleet-chart-heading">
        <div className="section-header">
          <div>
            <h2 id="fleet-chart-heading" className="section-title">
              Fleet Telemetry Explorer
            </h2>
            <p className="section-desc">
              Query historical time windows across devices or zones and stream
              live incoming points without page reloads.
            </p>
          </div>

          <div className="fleet-chart-filters">
            {zones.length > 0 ? (
              <Select
                label="Zone / Location"
                value={selectedZone}
                onChange={(e) => setSelectedZone(e.target.value)}
                options={[
                  { value: "__all__", label: "All Zones" },
                  ...zones.map((z) => ({ value: z, label: z })),
                ]}
              />
            ) : null}
            {metrics.length > 0 ? (
              <Select
                label="Metric"
                value={selectedMetric}
                onChange={(e) => setSelectedMetric(e.target.value)}
                options={[
                  { value: "__all__", label: "All Metrics" },
                  ...metrics.map((m) => ({ value: m, label: m })),
                ]}
              />
            ) : null}
          </div>
        </div>

        <Card>
          <CardContent>
            <TelemetryChart
              title={
                selectedZone === "__all__"
                  ? "Workspace Fleet Telemetry"
                  : `Zone: ${selectedZone}`
              }
              subtitle={
                selectedMetric === "__all__"
                  ? "All active metric streams"
                  : `Filtered metric: ${selectedMetric}`
              }
              series={telemetry?.series ?? []}
              window={windowRange}
              onWindowChange={setWindowRange}
              zoomRange={zoomRange}
              onZoomRangeChange={setZoomRange}
              fromIso={telemetry?.from ?? null}
              toIso={telemetry?.to ?? null}
              loading={telemetryLoading}
            />
          </CardContent>
        </Card>
      </section>

      {/* Fleet Devices Grid */}
      <section
        className="section-block"
        aria-labelledby="fleet-devices-heading"
      >
        <div className="section-header">
          <div>
            <h2 id="fleet-devices-heading" className="section-title">
              Fleet Devices
            </h2>
            <p className="section-desc">
              {loadingWorkspace
                ? "Loading workspace devices..."
                : `${devices.length} device${devices.length === 1 ? "" : "s"} registered in ${activeWorkspace.name}. Select any device for detailed zoomable charts.`}
            </p>
          </div>
          {canOperate ? (
            <Button
              type="button"
              variant={showRegisterDevice ? "secondary" : "primary"}
              size="sm"
              onClick={() => setShowRegisterDevice(!showRegisterDevice)}
            >
              {showRegisterDevice ? "Hide Registration Form" : "+ Register Device"}
            </Button>
          ) : null}
        </div>

        {canOperate &&
        (showRegisterDevice || (!loadingWorkspace && devices.length === 0)) ? (
          <DeviceRegistrationCard
            workspaceId={activeWorkspace.id}
            role={activeWorkspace.role}
            onCreated={(created) => {
              setDevices((prev) =>
                prev.some((d) => d.id === created.id)
                  ? prev
                  : [...prev, created],
              );
              setOverview((ov) =>
                ov
                  ? {
                      ...ov,
                      counts: {
                        ...ov.counts,
                        devices: ov.counts.devices + 1,
                        onlineDevices:
                          ov.counts.onlineDevices +
                          (created.status === "ONLINE" ? 1 : 0),
                      },
                    }
                  : ov,
              );
            }}
            onClose={
              showRegisterDevice ? () => setShowRegisterDevice(false) : undefined
            }
          />
        ) : null}

        {devices.length === 0 && !loadingWorkspace ? (
          !canOperate ? (
            <Card>
              <CardContent>
                <p className="section-desc">
                  No devices registered in this workspace yet. An OPERATOR or
                  OWNER can register real devices here.
                </p>
              </CardContent>
            </Card>
          ) : null
        ) : (
          <div className="grid-3">
            {devices.map((device) => {
              const primary = primarySeriesByDevice.get(device.id);
              const sparkTone =
                device.status === "ONLINE"
                  ? "ok"
                  : device.status === "DEGRADED"
                    ? "warn"
                    : "error";
              return (
                <Card key={device.id}>
                  <CardHeader
                    action={
                      <Badge tone={deviceBadgeTone(device.status)} size="sm">
                        {device.status}
                      </Badge>
                    }
                  >
                    <CardTitle>
                      <Link
                        to={`/devices/${device.id}`}
                        className="device-card-link"
                      >
                        {device.name}
                      </Link>
                    </CardTitle>
                    <CardDescription>{device.kind}</CardDescription>
                  </CardHeader>
                  <CardContent>
                    {primary ? (
                      <>
                        <div className="telemetry-metric">
                          <span className="telemetry-value">
                            {primary.latest.toFixed(1)}
                            <span className="telemetry-unit">
                              {primary.unit}
                            </span>
                          </span>
                          <StatusDot
                            status={deviceDotTone(device.status)}
                            label={primary.metric}
                            pulse={device.status === "ONLINE"}
                          />
                        </div>
                        <Sparkline
                          data={primary.values}
                          tone={sparkTone}
                          ariaLabel={`${device.name} ${primary.metric} trend`}
                        />
                      </>
                    ) : (
                      <StatusDot
                        status={deviceDotTone(device.status)}
                        label={device.location ?? "No location assigned"}
                        pulse={device.status === "ONLINE"}
                      />
                    )}
                  </CardContent>
                  <CardFooter>
                    <span className="telemetry-meta pg-mono">
                      {device.location ?? device.slug} ·{" "}
                      {formatRelativeTime(device.lastSeenAt)}
                    </span>
                    <Link
                      to={`/devices/${device.id}`}
                      className="device-inspect-link"
                    >
                      Inspect →
                    </Link>
                  </CardFooter>
                </Card>
              );
            })}
          </div>
        )}
      </section>

      {/* Active Incidents Feed */}
      {activeIncidents.length > 0 ? (
        <section
          className="section-block"
          aria-labelledby="fleet-incidents-heading"
        >
          <div className="section-header">
            <div>
              <h2 id="fleet-incidents-heading" className="section-title">
                Active Alerts &amp; Incidents
              </h2>
              <p className="section-desc">
                Automatically evaluated on incoming device and simulator
                telemetry and broadcast live via SSE.
              </p>
            </div>
            <Link to="/alerts" className="pg-btn pg-btn--secondary pg-btn--sm">
              Manage Rules &amp; Audit Trail →
            </Link>
          </div>
          <Card>
            <CardContent>
              <div className="key-list" style={{ marginTop: 0 }}>
                {activeIncidents.map((inc) => (
                  <div key={inc.id} className="key-row">
                    <div>
                      <div className="key-row__title">{inc.title}</div>
                      <div className="key-row__meta pg-mono">
                        {inc.deviceName ?? inc.deviceId} · Observed{" "}
                        {inc.observedValue} · {formatRelativeTime(inc.openedAt)}
                      </div>
                    </div>
                    <div className="key-row__actions">
                      <Badge
                        tone={inc.severity === "CRITICAL" ? "error" : "warn"}
                        size="sm"
                      >
                        {inc.severity}
                      </Badge>
                      <Badge
                        tone={inc.status === "OPEN" ? "error" : "warn"}
                        size="sm"
                      >
                        {inc.status}
                      </Badge>
                      {canOperate && inc.status === "OPEN" ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={busyIncidentId === inc.id}
                          onClick={() =>
                            void handleQuickIncidentAction(inc, "acknowledge")
                          }
                        >
                          Acknowledge
                        </Button>
                      ) : null}
                      {canOperate ? (
                        <Button
                          variant="primary"
                          size="sm"
                          disabled={busyIncidentId === inc.id}
                          onClick={() =>
                            void handleQuickIncidentAction(inc, "resolve")
                          }
                        >
                          Resolve
                        </Button>
                      ) : null}
                      <Link
                        to={`/devices/${inc.deviceId}`}
                        className="pg-btn pg-btn--ghost pg-btn--sm"
                      >
                        View Device
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </section>
      ) : null}

      {activeWorkspace.role === "OWNER" && devices.length > 0 ? (
        <DeviceKeysSection
          workspaceId={activeWorkspace.id}
          devices={devices}
        />
      ) : null}
    </div>
  );
}

export function OverviewPage() {
  const { notify } = useToast();
  const {
    status,
    workspaces,
    activeWorkspace,
    setActiveWorkspaceId,
    launchDemo,
  } = useAuth();

  const [demoLoading, setDemoLoading] = useState(false);
  const [demoError, setDemoError] = useState<string | null>(null);

  const handleLaunchDemo = async () => {
    setDemoError(null);
    setDemoLoading(true);
    try {
      await launchDemo();
      notify({
        tone: "ok",
        title: "Demo Workspace active",
        description: "Populated Homelab Demo Fleet loaded.",
      });
    } catch (err) {
      setDemoError(
        err instanceof ApiError
          ? err.message
          : "Unable to connect to the PulseGrid API.",
      );
    } finally {
      setDemoLoading(false);
    }
  };

  if (status === "authenticated" && activeWorkspace) {
    return (
      <AuthenticatedWorkspaceView
        key={activeWorkspace.id}
        activeWorkspace={activeWorkspace}
        workspaces={workspaces}
        onSelectWorkspace={setActiveWorkspaceId}
      />
    );
  }

  return (
    <div className="page-stack">
      <Card variant="elevated">
        <CardContent>
          <div className="hero-card">
            <div>
              <div className="hero-eyebrow">
                <Badge tone="accent" dot>
                  Live Telemetry &amp; Simulator Ready
                </Badge>
                <Badge tone="neutral">Public Preview</Badge>
              </div>
              <h1 className="hero-title">
                IoT, Edge &amp; Homelab Telemetry Console
              </h1>
              <p className="hero-subtitle">
                Explore the pre-seeded Homelab Demo Fleet in one click with a
                live server-side telemetry simulator, real-time SSE streams, and
                zoomable time-range charts.
              </p>
            </div>

            <div className="hero-actions">
              <Button
                variant="primary"
                size="md"
                onClick={handleLaunchDemo}
                disabled={demoLoading}
              >
                {demoLoading ? "Launching Demo..." : "Launch Demo Workspace"}
              </Button>
              <Link to="/login" className="pg-btn pg-btn--secondary pg-btn--md">
                Sign In / Register
              </Link>
            </div>
          </div>

          {demoError ? (
            <div className="auth-alert">
              <Alert
                tone="error"
                title="Demo Workspace unavailable"
                description={demoError}
              />
            </div>
          ) : null}
        </CardContent>
      </Card>

      <section className="section-block" aria-labelledby="preview-nodes-heading">
        <div className="section-header">
          <div>
            <h2 id="preview-nodes-heading" className="section-title">
              Telemetry Card Preview
            </h2>
            <p className="section-desc">
              Sample node telemetry rendered with{" "}
              <code>@pulsegrid/design-system</code> primitives and{" "}
              <code>@pulsegrid/shared</code> domain status contracts.
            </p>
          </div>
        </div>

        <div className="grid-3">
          {PREVIEW_NODES.map((node) => (
            <Card key={node.id}>
              <CardHeader
                action={
                  <Badge
                    tone={node.status === "ONLINE" ? "ok" : "warn"}
                    size="sm"
                  >
                    {node.status}
                  </Badge>
                }
              >
                <CardTitle>{node.name}</CardTitle>
                <CardDescription>{node.kind}</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="telemetry-metric">
                  <span className="telemetry-value">
                    {node.value}
                    <span className="telemetry-unit">{node.unit}</span>
                  </span>
                  <StatusDot
                    status={node.status === "ONLINE" ? "ok" : "warn"}
                    label={node.metric}
                    pulse={node.status === "ONLINE"}
                  />
                </div>
                <Sparkline
                  data={node.series}
                  tone={node.tone}
                  threshold={node.threshold}
                  ariaLabel={`${node.name} ${node.metric} trend`}
                />
              </CardContent>
              <CardFooter>
                <span className="telemetry-meta pg-mono">
                  {formatTrendDelta(node.series, node.unit)}
                  {node.threshold !== undefined
                    ? ` · warn ${node.threshold}${node.unit}`
                    : ""}
                </span>
                <span className="telemetry-meta">Sample data</span>
              </CardFooter>
            </Card>
          ))}
        </div>
      </section>
    </div>
  );
}
