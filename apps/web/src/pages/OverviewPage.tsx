import { useEffect, useState, type FormEvent } from "react";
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
import type {
  DeviceApiKeyCreated,
  DeviceApiKeyMetadata,
  DeviceDetail,
  DeviceStatus,
  WorkspaceOverview,
  WorkspaceSummary,
} from "@pulsegrid/shared";
import { useAuth } from "../auth/AuthContext.js";
import { ApiError, pulseGridApi } from "../lib/api.js";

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

function deviceBadgeTone(
  status: DeviceStatus,
): "ok" | "warn" | "error" | "neutral" {
  switch (status) {
    case "ONLINE":
      return "ok";
    case "DEGRADED":
      return "warn";
    case "OFFLINE":
      return "error";
    case "MAINTENANCE":
      return "neutral";
  }
}

function deviceDotTone(
  status: DeviceStatus,
): "ok" | "warn" | "error" | "offline" {
  switch (status) {
    case "ONLINE":
      return "ok";
    case "DEGRADED":
      return "warn";
    case "OFFLINE":
      return "error";
    case "MAINTENANCE":
      return "offline";
  }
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
            <div className="secret-banner">
              <Alert
                tone="warn"
                title="Copy this device API key now — it will never be shown again"
                description={newlyCreatedKey.plaintextKey}
              />
            </div>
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
  const [overview, setOverview] = useState<WorkspaceOverview | null>(null);
  const [devices, setDevices] = useState<DeviceDetail[]>([]);
  const [loadingWorkspace, setLoadingWorkspace] = useState(true);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    Promise.all([
      pulseGridApi.getWorkspaceOverview(activeWorkspace.id),
      pulseGridApi.listDevices(activeWorkspace.id),
    ])
      .then(([wsOverview, wsDevices]) => {
        if (cancelled) return;
        setOverview(wsOverview);
        setDevices(wsDevices);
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

  return (
    <div className="page-stack">
      <Card variant="elevated">
        <CardContent>
          <div className="hero-card">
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
              </div>
              <h1 className="hero-title">{activeWorkspace.name}</h1>
              <p className="hero-subtitle">
                Workspace slug{" "}
                <code className="pg-mono">{activeWorkspace.slug}</code>.
                Protected by HttpOnly cookie auth, rotating refresh tokens,
                workspace RBAC, and hashed <code>pg_dev_*</code> device keys.
              </p>
            </div>

            {workspaces.length > 1 ? (
              <div className="workspace-switcher">
                <Select
                  label="Active Workspace"
                  value={activeWorkspace.id}
                  onChange={(e) => onSelectWorkspace(e.target.value)}
                  options={workspaces.map((ws) => ({
                    value: ws.id,
                    label: `${ws.name} (${ws.role})`,
                  }))}
                />
              </div>
            ) : null}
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
                <div className="stat-sub">Historical readings</div>
              </CardContent>
            </Card>
          </div>
        </section>
      ) : null}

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
                : `${devices.length} device${devices.length === 1 ? "" : "s"} registered in ${activeWorkspace.name}.`}
            </p>
          </div>
        </div>

        {devices.length === 0 && !loadingWorkspace ? (
          <Card>
            <CardContent>
              <p className="section-desc">
                No devices registered in this workspace yet. Launch Demo
                Workspace or register devices via the API.
              </p>
            </CardContent>
          </Card>
        ) : (
          <div className="grid-3">
            {devices.map((device) => (
              <Card key={device.id}>
                <CardHeader
                  action={
                    <Badge tone={deviceBadgeTone(device.status)} size="sm">
                      {device.status}
                    </Badge>
                  }
                >
                  <CardTitle>{device.name}</CardTitle>
                  <CardDescription>{device.kind}</CardDescription>
                </CardHeader>
                <CardContent>
                  <StatusDot
                    status={deviceDotTone(device.status)}
                    label={device.location ?? "No location assigned"}
                    pulse={device.status === "ONLINE"}
                  />
                </CardContent>
                <CardFooter>
                  <span className="telemetry-meta pg-mono">{device.slug}</span>
                  <span className="telemetry-meta">
                    {device.lastSeenAt ? "Seen recently" : "Never seen"}
                  </span>
                </CardFooter>
              </Card>
            ))}
          </div>
        )}
      </section>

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
                  Phase 2 Auth &amp; Demo Ready
                </Badge>
                <Badge tone="neutral">Public Preview</Badge>
              </div>
              <h1 className="hero-title">
                IoT, Edge &amp; Homelab Telemetry Console
              </h1>
              <p className="hero-subtitle">
                Explore the pre-seeded Homelab Demo Fleet in one click, sign in
                with HttpOnly rotating session cookies, or inspect the public{" "}
                <code>/design-system</code> token showcase.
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
              <Link
                to="/design-system"
                className="pg-btn pg-btn--ghost pg-btn--md"
              >
                Open /design-system Showcase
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
