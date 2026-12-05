import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Select,
  StatusDot,
  useToast,
} from "@pulsegrid/design-system";
import {
  hasMinimumWorkspaceRole,
  type AlertRuleSummary,
  type DeviceApiKeyCreated,
  type DeviceApiKeyMetadata,
  type DeviceCommandDetail,
  type DeviceContextResponse,
  type DeviceStatus,
  type IncidentSummary,
  type SimulatorStatus,
  type TelemetryQueryResponse,
  type TelemetryWindow,
  type WorkspaceStreamEvent,
} from "@pulsegrid/shared";
import { useAuth } from "../auth/AuthContext.js";
import { CommandDispatchForm } from "../components/CommandDispatchForm.js";
import { buildIngestCurlSnippet } from "../components/DeviceRegistrationCard.js";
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
  commandStatusTone,
  deviceBadgeTone,
  formatRelativeTime,
  incidentStatusTone,
  mergeTelemetryPoints,
  operatorSymbol,
  severityBadgeTone,
} from "../lib/telemetry-utils.js";
import {
  parseEnumParam,
  parseStringParam,
  parseZoomRangeParams,
  useUrlState,
} from "../lib/url-state.js";

const DEVICE_STATUS_OPTIONS: Array<{ value: DeviceStatus; label: string }> = [
  { value: "ONLINE", label: "ONLINE" },
  { value: "DEGRADED", label: "DEGRADED" },
  { value: "OFFLINE", label: "OFFLINE" },
  { value: "MAINTENANCE", label: "MAINTENANCE" },
];

export function DeviceDetailPage() {
  const { deviceId } = useParams<{ deviceId: string }>();
  const navigate = useNavigate();
  const { notify } = useToast();
  const { status: authStatus, activeWorkspace } = useAuth();

  const workspaceId = activeWorkspace?.id ?? null;
  const canOperate = activeWorkspace
    ? hasMinimumWorkspaceRole(activeWorkspace.role, "OPERATOR")
    : false;

  const [context, setContext] = useState<DeviceContextResponse | null>(null);
  const [commands, setCommands] = useState<DeviceCommandDetail[]>([]);
  const [busyIncidentId, setBusyIncidentId] = useState<string | null>(null);
  const [busyRuleId, setBusyRuleId] = useState<string | null>(null);
  const [telemetry, setTelemetry] = useState<TelemetryQueryResponse | null>(
    null,
  );
  const [simulator, setSimulator] = useState<SimulatorStatus | null>(null);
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
  const setSelectedMetric = (next: string) => {
    updateParams(
      { metric: next === "__all__" ? null : next },
      { replace: true },
    );
  };
  const [loadedContextKey, setLoadedContextKey] = useState<string | null>(null);
  const [loadedTelemetryKey, setLoadedTelemetryKey] = useState<string | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);

  const contextKey =
    workspaceId && deviceId ? `${workspaceId}:${deviceId}` : null;
  const telemetryKey =
    workspaceId && deviceId
      ? `${workspaceId}:${deviceId}:${windowRange}:${zoomRange?.from ?? ""}:${zoomRange?.to ?? ""}:${selectedMetric}`
      : null;
  const loading = contextKey !== null && loadedContextKey !== contextKey;
  const telemetryLoading =
    telemetryKey !== null && loadedTelemetryKey !== telemetryKey;

  // OWNER device API key state
  const [keys, setKeys] = useState<DeviceApiKeyMetadata[]>([]);
  const [keyName, setKeyName] = useState("");
  const [keyBusy, setKeyBusy] = useState(false);
  const [newlyCreatedKey, setNewlyCreatedKey] =
    useState<DeviceApiKeyCreated | null>(null);

  // OPERATOR/OWNER edit & delete device state (edit mode synced to URL ?action=edit)
  const editingDevice = canOperate && searchParams.get("action") === "edit";
  const [editDraft, setEditDraft] = useState<{
    deviceId: string;
    name: string;
    kind: string;
    location: string;
    status: DeviceStatus;
  } | null>(null);
  const [editBusy, setEditBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const setEditingDevice = (open: boolean) => {
    if (!open) {
      setEditDraft(null);
    }
    updateParams({ action: open ? "edit" : null }, { replace: false });
  };

  useEffect(() => {
    if (!workspaceId || !deviceId || !contextKey) return;
    let cancelled = false;

    Promise.all([
      pulseGridApi.getDeviceContext(workspaceId, deviceId),
      pulseGridApi.getSimulatorStatus(workspaceId).catch(() => null),
      pulseGridApi.listDeviceCommands(workspaceId, deviceId, { limit: 25 }).catch(() => []),
    ])
      .then(([ctxData, simStatus, deviceCommands]) => {
        if (cancelled) return;
        setContext(ctxData);
        if (simStatus) setSimulator(simStatus);
        setCommands(deviceCommands);
        setError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(
          err instanceof ApiError
            ? err.message
            : "Failed to load device details.",
        );
      })
      .finally(() => {
        if (!cancelled) setLoadedContextKey(contextKey);
      });

    return () => {
      cancelled = true;
    };
  }, [workspaceId, deviceId, contextKey]);

  useEffect(() => {
    if (!workspaceId || !deviceId || !telemetryKey) return;
    let cancelled = false;

    pulseGridApi
      .queryDeviceTelemetry(workspaceId, deviceId, {
        ...(zoomRange
          ? { from: zoomRange.from, to: zoomRange.to }
          : { window: windowRange }),
        ...(selectedMetric !== "__all__" ? { metric: selectedMetric } : {}),
      })
      .then((res) => {
        if (!cancelled) setTelemetry(res);
      })
      .catch(() => {
        // Retain prior chart on transient failure
      })
      .finally(() => {
        if (!cancelled) setLoadedTelemetryKey(telemetryKey);
      });

    return () => {
      cancelled = true;
    };
  }, [
    workspaceId,
    deviceId,
    windowRange,
    zoomRange,
    selectedMetric,
    telemetryKey,
  ]);

  useEffect(() => {
    if (
      !workspaceId ||
      !deviceId ||
      activeWorkspace?.role !== "OWNER"
    ) {
      return;
    }
    let cancelled = false;
    pulseGridApi
      .listDeviceKeys(workspaceId, deviceId)
      .then((list) => {
        if (!cancelled) setKeys(list);
      })
      .catch(() => {
        if (!cancelled) setKeys([]);
      });
    return () => {
      cancelled = true;
    };
  }, [workspaceId, deviceId, activeWorkspace?.role]);

  const handleStreamEvent = useCallback(
    (event: WorkspaceStreamEvent) => {
      if (!deviceId) return;

      if (event.type === "simulator.updated") {
        setSimulator(event.simulator);
        return;
      }

      if (
        event.type === "telemetry.ingested" &&
        event.deviceId === deviceId
      ) {
        setContext((prev) => {
          if (!prev) return prev;
          const byMetric = new Map(
            prev.latestMetrics.map((m) => [m.metric, m]),
          );
          for (const pt of event.points) {
            byMetric.set(pt.metric, pt);
          }
          return {
            ...prev,
            device: {
              ...prev.device,
              status: event.deviceStatus,
              lastSeenAt: event.lastSeenAt,
            },
            latestMetrics: Array.from(byMetric.values()),
          };
        });

        if (!zoomRange) {
          setTelemetry((prev) =>
            mergeTelemetryPoints(prev, event.points, {
              deviceId,
              metric: selectedMetric !== "__all__" ? selectedMetric : undefined,
            }),
          );
        }
        return;
      }

      if (
        event.type === "incident.updated" &&
        event.incident.deviceId === deviceId
      ) {
        setContext((prev) => {
          if (!prev) return prev;
          const exists = prev.incidents.some(
            (inc) => inc.id === event.incident.id,
          );
          const nextIncidents = exists
            ? prev.incidents.map((inc) =>
                inc.id === event.incident.id ? event.incident : inc,
              )
            : [event.incident, ...prev.incidents];
          return {
            ...prev,
            incidents: nextIncidents,
          };
        });
        return;
      }

      if (event.type === "alert_rule.updated") {
        setContext((prev) => {
          if (!prev) return prev;
          if (event.action === "deleted") {
            return {
              ...prev,
              alertRules: prev.alertRules.filter((r) => r.id !== event.ruleId),
            };
          }
          if (!event.rule) return prev;
          const appliesToDevice =
            event.rule.deviceId === null || event.rule.deviceId === deviceId;
          const exists = prev.alertRules.some((r) => r.id === event.rule!.id);
          if (!appliesToDevice) {
            return {
              ...prev,
              alertRules: prev.alertRules.filter(
                (r) => r.id !== event.rule!.id,
              ),
            };
          }
          return {
            ...prev,
            alertRules: exists
              ? prev.alertRules.map((r) =>
                  r.id === event.rule!.id ? event.rule! : r,
                )
              : [event.rule, ...prev.alertRules],
          };
        });
        return;
      }

      if (event.type === "command.updated" && event.deviceId === deviceId) {
        const incoming = event.command;
        setCommands((prev) => {
          const exists = prev.some((c) => c.id === incoming.id);
          if (exists) {
            return prev.map((c) =>
              c.id === incoming.id
                ? {
                    ...c,
                    status: incoming.status,
                    payload: incoming.payload,
                    ackedAt: incoming.ackedAt ?? c.ackedAt,
                    completedAt: incoming.completedAt ?? c.completedAt,
                    result: incoming.result ?? c.result,
                    errorMessage:
                      incoming.errorMessage !== undefined
                        ? incoming.errorMessage
                        : c.errorMessage,
                    updatedAt: incoming.updatedAt ?? c.updatedAt,
                  }
                : c,
            );
          }
          const synthesized: DeviceCommandDetail = {
            id: incoming.id,
            workspaceId: event.workspaceId,
            deviceId: event.deviceId,
            deviceSlug: incoming.deviceSlug,
            deviceName: incoming.deviceName,
            type: incoming.type,
            payload: incoming.payload,
            status: incoming.status,
            requestedByUserId: null,
            requestedByName: null,
            channel: incoming.channel ?? "web",
            ackedAt: incoming.ackedAt ?? null,
            completedAt: incoming.completedAt ?? null,
            result: incoming.result ?? null,
            errorMessage: incoming.errorMessage ?? null,
            createdAt: incoming.createdAt,
            updatedAt: incoming.updatedAt ?? incoming.createdAt,
          };
          return [synthesized, ...prev];
        });
        return;
      }

      if (event.type === "device.updated" && event.device.id === deviceId) {
        setContext((prev) => (prev ? { ...prev, device: event.device } : prev));
      }
    },
    [deviceId, zoomRange, selectedMetric],
  );

  const { connectionState } = useWorkspaceStream(workspaceId, handleStreamEvent);

  const availableMetrics = useMemo(() => {
    const set = new Set<string>();
    for (const m of context?.latestMetrics ?? []) set.add(m.metric);
    for (const s of telemetry?.series ?? []) set.add(s.metric);
    if (selectedMetric !== "__all__") set.add(selectedMetric);
    return Array.from(set).sort();
  }, [context, telemetry, selectedMetric]);

  const matchingAlertRules = useMemo(() => {
    if (!context) return [];
    if (selectedMetric === "__all__") {
      if ((telemetry?.series.length ?? 0) === 1) {
        const onlyMetric = telemetry!.series[0]!.metric;
        return context.alertRules.filter((r) => r.metric === onlyMetric);
      }
      return context.alertRules;
    }
    return context.alertRules.filter((r) => r.metric === selectedMetric);
  }, [context, selectedMetric, telemetry]);

  const handleIncidentAction = async (
    incident: IncidentSummary,
    action: "acknowledge" | "resolve",
  ) => {
    if (!workspaceId) return;
    setBusyIncidentId(incident.id);
    try {
      const updated =
        action === "acknowledge"
          ? await pulseGridApi.acknowledgeIncident(workspaceId, incident.id)
          : await pulseGridApi.resolveIncident(workspaceId, incident.id);
      setContext((prev) =>
        prev
          ? {
              ...prev,
              incidents: prev.incidents.map((i) =>
                i.id === updated.id ? updated : i,
              ),
            }
          : prev,
      );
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

  const handleToggleRule = async (rule: AlertRuleSummary) => {
    if (!workspaceId) return;
    setBusyRuleId(rule.id);
    try {
      const updated = await pulseGridApi.updateAlertRule(workspaceId, rule.id, {
        enabled: !rule.enabled,
      });
      setContext((prev) =>
        prev
          ? {
              ...prev,
              alertRules: prev.alertRules.map((r) =>
                r.id === updated.id ? updated : r,
              ),
            }
          : prev,
      );
      notify({
        tone: "info",
        title: updated.enabled ? "Alert rule enabled" : "Alert rule paused",
        description: updated.name,
      });
    } catch (err) {
      notify({
        tone: "error",
        title: "Failed to toggle alert rule",
        description:
          err instanceof ApiError ? err.message : "Unexpected error.",
      });
    } finally {
      setBusyRuleId(null);
    }
  };

  const startEditingDevice = () => {
    if (!context) return;
    setEditDraft({
      deviceId: context.device.id,
      name: context.device.name,
      kind: context.device.kind,
      location: context.device.location ?? "",
      status: context.device.status,
    });
    setConfirmDelete(false);
    setEditingDevice(true);
  };

  const updateEditDraft = (
    patch: Partial<{
      name: string;
      kind: string;
      location: string;
      status: DeviceStatus;
    }>,
  ) => {
    if (!context) return;
    setEditDraft((prev) => {
      const base =
        prev && prev.deviceId === context.device.id
          ? prev
          : {
              deviceId: context.device.id,
              name: context.device.name,
              kind: context.device.kind,
              location: context.device.location ?? "",
              status: context.device.status,
            };
      return { ...base, ...patch };
    });
  };

  const handleSaveDeviceEdit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!workspaceId || !deviceId || !context) return;
    const currentDraft =
      editDraft && editDraft.deviceId === context.device.id
        ? editDraft
        : {
            deviceId: context.device.id,
            name: context.device.name,
            kind: context.device.kind,
            location: context.device.location ?? "",
            status: context.device.status,
          };
    const trimmedName = currentDraft.name.trim();
    const trimmedKind = currentDraft.kind.trim();
    const trimmedLocation = currentDraft.location.trim();
    if (!trimmedName || !trimmedKind) {
      notify({
        tone: "error",
        title: "Invalid device details",
        description: "Device name and kind are required.",
      });
      return;
    }

    setEditBusy(true);
    try {
      const updated = await pulseGridApi.updateDevice(workspaceId, deviceId, {
        name: trimmedName,
        kind: trimmedKind,
        location: trimmedLocation || null,
        status: currentDraft.status,
      });
      setContext((prev) => (prev ? { ...prev, device: updated } : prev));
      setEditingDevice(false);
      notify({
        tone: "ok",
        title: "Device updated",
        description: `${updated.name} settings saved.`,
      });
    } catch (err) {
      notify({
        tone: "error",
        title: "Failed to update device",
        description:
          err instanceof ApiError ? err.message : "Unexpected error.",
      });
    } finally {
      setEditBusy(false);
    }
  };

  const handleDeleteDevice = async () => {
    if (!workspaceId || !deviceId || !context) return;
    setDeleteBusy(true);
    try {
      const deletedName = context.device.name;
      await pulseGridApi.deleteDevice(workspaceId, deviceId);
      notify({
        tone: "warn",
        title: "Device deleted",
        description: `${deletedName} and its credentials were removed.`,
      });
      navigate("/");
    } catch (err) {
      notify({
        tone: "error",
        title: "Failed to delete device",
        description:
          err instanceof ApiError ? err.message : "Unexpected error.",
      });
      setDeleteBusy(false);
    }
  };

  const handleCreateKey = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!workspaceId || !deviceId || !keyName.trim()) return;
    setKeyBusy(true);
    try {
      const created = await pulseGridApi.createDeviceKey(
        workspaceId,
        deviceId,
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
    if (!workspaceId || !deviceId) return;
    setKeyBusy(true);
    try {
      const updated = await pulseGridApi.revokeDeviceKey(
        workspaceId,
        deviceId,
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

  if (authStatus === "loading") {
    return (
      <div className="page-stack">
        <Card>
          <CardContent>
            <p className="section-desc">Loading session...</p>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (authStatus !== "authenticated" || !activeWorkspace) {
    return (
      <div className="page-stack">
        <Card>
          <CardContent>
            <Alert
              tone="info"
              title="Sign in required"
              description="Sign in or launch the Demo Workspace to inspect live device telemetry."
            />
            <div className="hero-actions" style={{ marginTop: "var(--pg-space-4)" }}>
              <Link to="/" className="pg-btn pg-btn--primary pg-btn--md">
                Back to Fleet Overview
              </Link>
              <Link to="/login" className="pg-btn pg-btn--secondary pg-btn--md">
                Sign In
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (loading && !context) {
    return (
      <div className="page-stack">
        <Card>
          <CardContent>
            <p className="section-desc">Loading device telemetry...</p>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (error || !context) {
    return (
      <div className="page-stack">
        <Alert
          tone="error"
          title="Could not load device"
          description={error ?? "Device not found."}
        />
        <div>
          <Link to="/" className="pg-btn pg-btn--secondary pg-btn--md">
            ← Back to Fleet Overview
          </Link>
        </div>
      </div>
    );
  }

  const { device } = context;

  return (
    <div className="page-stack">
      <div className="breadcrumb-row">
        <Link to="/" className="breadcrumb-link">
          ← Fleet Overview
        </Link>
        <span className="breadcrumb-sep">/</span>
        <span className="pg-mono breadcrumb-current">{device.slug}</span>
      </div>

      <Card variant="elevated">
        <CardContent>
          <div className="hero-card">
            <div className="hero-card__top">
              <div>
                <div className="hero-eyebrow">
                  <Badge tone={deviceBadgeTone(device.status)} dot>
                    {device.status}
                  </Badge>
                  <Badge tone="neutral">{device.kind}</Badge>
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
                        ? "SSE Live"
                        : connectionState === "reconnecting"
                          ? "Reconnecting"
                          : "Stream Offline"
                    }
                    pulse={connectionState === "live"}
                  />
                </div>
                <h1 className="hero-title">{device.name}</h1>
                <p className="hero-subtitle">
                  Slug <code className="pg-mono">{device.slug}</code> · Location{" "}
                  <strong>{device.location ?? "Unassigned"}</strong> · Last seen{" "}
                  <span className="pg-mono">
                    {formatRelativeTime(device.lastSeenAt)}
                  </span>
                </p>
              </div>

              {canOperate ? (
                <div className="hero-actions">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      editingDevice
                        ? setEditingDevice(false)
                        : startEditingDevice()
                    }
                  >
                    {editingDevice ? "Cancel Edit" : "Edit Device"}
                  </Button>
                  <Button
                    type="button"
                    variant="danger"
                    size="sm"
                    disabled={deleteBusy}
                    onClick={() => {
                      setEditingDevice(false);
                      setConfirmDelete((prev) => !prev);
                    }}
                  >
                    Delete Device
                  </Button>
                </div>
              ) : null}
            </div>

            {editingDevice ? (
              <form
                className="rule-create-form"
                onSubmit={handleSaveDeviceEdit}
                noValidate
              >
                <div className="device-form-grid">
                  <Input
                    label="Device Name"
                    value={
                      editDraft?.deviceId === device.id
                        ? editDraft.name
                        : device.name
                    }
                    onChange={(e) => updateEditDraft({ name: e.target.value })}
                    required
                  />
                  <Input
                    label="Hardware / Kind"
                    value={
                      editDraft?.deviceId === device.id
                        ? editDraft.kind
                        : device.kind
                    }
                    onChange={(e) => updateEditDraft({ kind: e.target.value })}
                    required
                  />
                  <Input
                    label="Location / Zone"
                    placeholder="Unassigned"
                    value={
                      editDraft?.deviceId === device.id
                        ? editDraft.location
                        : (device.location ?? "")
                    }
                    onChange={(e) =>
                      updateEditDraft({ location: e.target.value })
                    }
                  />
                  <Select
                    label="Status"
                    value={
                      editDraft?.deviceId === device.id
                        ? editDraft.status
                        : device.status
                    }
                    onChange={(e) =>
                      updateEditDraft({
                        status: e.target.value as DeviceStatus,
                      })
                    }
                    options={DEVICE_STATUS_OPTIONS}
                  />
                </div>
                <div className="device-form-footer">
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    loading={editBusy}
                  >
                    {editBusy ? "Saving..." : "Save Device"}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setEditingDevice(false)}
                  >
                    Cancel
                  </Button>
                </div>
              </form>
            ) : null}

            {confirmDelete ? (
              <Alert
                tone="error"
                title={`Delete ${device.name}?`}
                description="This permanently removes the device, its API keys, telemetry history, and queued commands."
                action={
                  <div className="triage-buttons">
                    <Button
                      type="button"
                      variant="danger"
                      size="sm"
                      disabled={deleteBusy}
                      onClick={() => void handleDeleteDevice()}
                    >
                      {deleteBusy ? "Deleting..." : "Confirm Delete"}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={deleteBusy}
                      onClick={() => setConfirmDelete(false)}
                    >
                      Cancel
                    </Button>
                  </div>
                }
              />
            ) : null}

            {context.latestMetrics.length > 0 ? (
              <div className="workspace-stats">
                {context.latestMetrics.map((m) => (
                  <Card key={m.metric}>
                    <CardContent>
                      <div className="stat-label">{m.metric}</div>
                      <div className="stat-value pg-mono">
                        {m.value}
                        {m.unit ? (
                          <span className="telemetry-unit">{m.unit}</span>
                        ) : null}
                      </div>
                      <div className="stat-sub">
                        Updated {formatRelativeTime(m.recordedAt)}
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            ) : null}
          </div>
        </CardContent>
      </Card>

      {/* Interactive Zoomable Device Telemetry Chart */}
      <section className="section-block" aria-labelledby="device-chart-heading">
        <div className="section-header">
          <div>
            <h2 id="device-chart-heading" className="section-title">
              Live Telemetry History
            </h2>
            <p className="section-desc">
              Select a time window or drag across the plot to zoom into an exact
              interval. New readings append live via SSE.
            </p>
          </div>

          {availableMetrics.length > 1 ? (
            <div className="metric-filter-pills" role="group" aria-label="Filter metric">
              <button
                type="button"
                className={`window-btn${selectedMetric === "__all__" ? " window-btn--active" : ""}`}
                aria-pressed={selectedMetric === "__all__"}
                onClick={() => setSelectedMetric("__all__")}
              >
                All Metrics
              </button>
              {availableMetrics.map((metric) => (
                <button
                  key={metric}
                  type="button"
                  className={`window-btn${selectedMetric === metric ? " window-btn--active" : ""}`}
                  aria-pressed={selectedMetric === metric}
                  onClick={() => setSelectedMetric(metric)}
                >
                  {metric}
                </button>
              ))}
            </div>
          ) : null}
        </div>

        <Card>
          <CardContent>
            <TelemetryChart
              title={
                selectedMetric === "__all__"
                  ? `${device.name} — All Metrics`
                  : `${device.name} — ${selectedMetric}`
              }
              subtitle="Threshold lines reflect enabled alert rules for this device."
              series={telemetry?.series ?? []}
              window={windowRange}
              onWindowChange={setWindowRange}
              zoomRange={zoomRange}
              onZoomRangeChange={setZoomRange}
              fromIso={telemetry?.from ?? null}
              toIso={telemetry?.to ?? null}
              alertRules={matchingAlertRules}
              loading={telemetryLoading}
            />
          </CardContent>
        </Card>
      </section>

      {/* Per-Device Simulator Controls */}
      <section className="section-block" aria-labelledby="device-sim-heading">
        <h2 id="device-sim-heading" className="section-title">
          Fault Injection &amp; Simulator
        </h2>
        <SimulatorPanel
          workspaceId={activeWorkspace.id}
          role={activeWorkspace.role}
          devices={[device]}
          fixedDeviceId={device.id}
          simulator={simulator}
          onSimulatorChange={setSimulator}
        />
      </section>

      {/* Alert Rules & Incidents */}
      <section className="section-block" aria-labelledby="device-alerts-heading">
        <div className="section-header">
          <h2 id="device-alerts-heading" className="section-title">
            Alert Rules &amp; Incidents
          </h2>
          <Link to="/alerts" className="pg-btn pg-btn--secondary pg-btn--sm">
            Manage All Alerts →
          </Link>
        </div>
        <div className="grid-2">
          <Card>
            <CardHeader>
              <CardTitle>Alert Rules ({context.alertRules.length})</CardTitle>
              <CardDescription>
                Threshold rules evaluated automatically on every ingested reading.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {context.alertRules.length === 0 ? (
                <p className="section-desc">
                  No alert rules configured for this device yet.
                </p>
              ) : (
                <div className="key-list" style={{ marginTop: 0 }}>
                  {context.alertRules.map((rule) => (
                    <div key={rule.id} className="key-row">
                      <div>
                        <div className="key-row__title">{rule.name}</div>
                        <div className="key-row__meta pg-mono">
                          {rule.metric} {operatorSymbol(rule.operator)}{" "}
                          {rule.threshold}
                        </div>
                      </div>
                      <div className="key-row__actions">
                        <Badge
                          tone={severityBadgeTone(rule.severity)}
                          size="sm"
                        >
                          {rule.severity}
                        </Badge>
                        <Badge
                          tone={rule.enabled ? "ok" : "neutral"}
                          size="sm"
                        >
                          {rule.enabled ? "Enabled" : "Paused"}
                        </Badge>
                        {canOperate ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={busyRuleId === rule.id}
                            onClick={() => void handleToggleRule(rule)}
                          >
                            {rule.enabled ? "Pause" : "Enable"}
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Incidents ({context.incidents.length})</CardTitle>
              <CardDescription>
                Live incidents triggered by telemetry threshold breaches.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {context.incidents.length === 0 ? (
                <p className="section-desc">
                  No incidents recorded for this device.
                </p>
              ) : (
                <div className="key-list" style={{ marginTop: 0 }}>
                  {context.incidents.map((inc) => (
                    <div key={inc.id} className="key-row">
                      <div>
                        <div className="key-row__title">{inc.title}</div>
                        <div className="key-row__meta pg-mono">
                          Observed {inc.observedValue} ·{" "}
                          {formatRelativeTime(inc.openedAt)}
                        </div>
                      </div>
                      <div className="key-row__actions">
                        <Badge tone={severityBadgeTone(inc.severity)} size="sm">
                          {inc.severity}
                        </Badge>
                        <Badge tone={incidentStatusTone(inc.status)} size="sm">
                          {inc.status}
                        </Badge>
                        {canOperate && inc.status === "OPEN" ? (
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={busyIncidentId === inc.id}
                            onClick={() =>
                              void handleIncidentAction(inc, "acknowledge")
                            }
                          >
                            Acknowledge
                          </Button>
                        ) : null}
                        {canOperate && inc.status !== "RESOLVED" ? (
                          <Button
                            variant="primary"
                            size="sm"
                            disabled={busyIncidentId === inc.id}
                            onClick={() =>
                              void handleIncidentAction(inc, "resolve")
                            }
                          >
                            Resolve
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </section>

      {/* Device Remote Command Queue */}
      <section className="section-block" aria-labelledby="device-commands-heading">
        <div className="section-header">
          <div>
            <h2 id="device-commands-heading" className="section-title">
              Remote Command Queue
            </h2>
            <p className="section-desc">
              Dispatch validated commands to {device.name}. Delivered on next
              telemetry POST or device poll and synced live via SSE.
            </p>
          </div>
          <Link to="/commands" className="pg-btn pg-btn--secondary pg-btn--sm">
            Full Command Queue →
          </Link>
        </div>
        <Card>
          <CardContent>
            <CommandDispatchForm
              workspaceId={activeWorkspace.id}
              role={activeWorkspace.role}
              devices={[device]}
              fixedDeviceId={device.id}
              onDispatched={(created) => {
                setCommands((prev) =>
                  prev.some((c) => c.id === created.id)
                    ? prev
                    : [created, ...prev],
                );
              }}
            />

            <div className="key-list">
              {commands.length === 0 ? (
                <p className="section-desc">
                  No remote commands dispatched to this device yet.
                </p>
              ) : (
                commands.slice(0, 8).map((cmd) => (
                  <div key={cmd.id} className="key-row">
                    <div>
                      <div className="key-row__title pg-mono">
                        {cmd.type}
                        {cmd.payload ? ` ${JSON.stringify(cmd.payload)}` : ""}
                      </div>
                      <div className="key-row__meta pg-mono">
                        Queued {formatRelativeTime(cmd.createdAt)}
                        {cmd.ackedAt
                          ? ` · Acked ${formatRelativeTime(cmd.ackedAt)}`
                          : ""}
                        {cmd.completedAt
                          ? ` · Finished ${formatRelativeTime(cmd.completedAt)}`
                          : ""}
                      </div>
                    </div>
                    <div className="key-row__actions">
                      <Badge tone="neutral" size="sm">
                        {cmd.channel}
                      </Badge>
                      <Badge tone={commandStatusTone(cmd.status)} size="sm" dot>
                        {cmd.status}
                      </Badge>
                    </div>
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>
      </section>

      {/* HTTPS Ingestion Quickstart */}
      <section className="section-block" aria-labelledby="ingest-snippet-heading">
        <h2 id="ingest-snippet-heading" className="section-title">
          HTTPS Telemetry Ingestion
        </h2>
        <Card>
          <CardHeader>
            <CardTitle>POST /api/v1/ingest/telemetry</CardTitle>
            <CardDescription>
              Authenticate with a scoped <code>pg_dev_*</code> Bearer API key to
              ingest readings and receive queued commands in the response.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <pre className="code-block pg-mono">
              {buildIngestCurlSnippet(newlyCreatedKey?.plaintextKey)}
            </pre>
          </CardContent>
        </Card>
      </section>

      {activeWorkspace.role === "OWNER" ? (
        <section className="section-block" aria-labelledby="device-detail-keys-heading">
          <h2 id="device-detail-keys-heading" className="section-title">
            Device API Keys (OWNER)
          </h2>
          <Card>
            <CardContent>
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
      ) : null}
    </div>
  );
}
