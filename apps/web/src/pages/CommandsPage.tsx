import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Select,
  StatusDot,
} from "@pulsegrid/design-system";
import type {
  AuditLogEntry,
  CommandStatus,
  DeviceCommandDetail,
  DeviceDetail,
  SimulatorStatus,
  WorkspaceStreamEvent,
} from "@pulsegrid/shared";
import { useAuth } from "../auth/AuthContext.js";
import { AuditTrailList } from "../components/AuditTrailList.js";
import { CommandDispatchForm } from "../components/CommandDispatchForm.js";
import { useWorkspaceStream } from "../hooks/useWorkspaceStream.js";
import { ApiError, pulseGridApi } from "../lib/api.js";
import {
  commandStatusTone,
  formatRelativeTime,
} from "../lib/telemetry-utils.js";
import {
  parseEnumParam,
  parseStringParam,
  useUrlState,
} from "../lib/url-state.js";

const COMMAND_STATUS_FILTERS = [
  "ALL",
  "QUEUED",
  "ACKED",
  "EXECUTED",
  "FAILED",
] as const;

function CommandPipeline({ status }: { status: CommandStatus }) {
  const isAckedOrLater =
    status === "ACKED" || status === "EXECUTED" || status === "FAILED";
  const isTerminal = status === "EXECUTED" || status === "FAILED";
  return (
    <div
      className="command-pipeline pg-mono"
      aria-label={`Command state: ${status}`}
    >
      <span className="command-step command-step--done">QUEUED</span>
      <span className="command-step__arrow" aria-hidden="true">
        →
      </span>
      <span
        className={`command-step${isAckedOrLater ? " command-step--done" : ""}`}
      >
        ACKED
      </span>
      <span className="command-step__arrow" aria-hidden="true">
        →
      </span>
      <span
        className={`command-step${
          status === "EXECUTED"
            ? " command-step--ok"
            : status === "FAILED"
              ? " command-step--error"
              : ""
        }`}
      >
        {isTerminal ? status : "EXECUTED"}
      </span>
    </div>
  );
}

export function CommandsPage() {
  const { status: authStatus, activeWorkspace } = useAuth();
  const workspaceId = activeWorkspace?.id ?? null;

  const [commands, setCommands] = useState<DeviceCommandDetail[]>([]);
  const [devices, setDevices] = useState<DeviceDetail[]>([]);
  const [simulator, setSimulator] = useState<SimulatorStatus | null>(null);
  const [loadedWorkspaceId, setLoadedWorkspaceId] = useState<string | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);

  const { searchParams, updateParams } = useUrlState();
  const statusFilter = parseEnumParam(
    searchParams.get("status"),
    COMMAND_STATUS_FILTERS,
    "ALL",
  );
  const deviceFilter = parseStringParam(searchParams.get("device"), "__all__");

  const setStatusFilter = (next: "ALL" | CommandStatus) => {
    updateParams({ status: next === "ALL" ? null : next }, { replace: true });
  };
  const setDeviceFilter = (next: string) => {
    updateParams(
      { device: next === "__all__" ? null : next },
      { replace: true },
    );
  };

  const [openAuditIds, setOpenAuditIds] = useState<Record<string, boolean>>({});
  const [auditEntries, setAuditEntries] = useState<
    Record<string, AuditLogEntry[]>
  >({});
  const [auditLoading, setAuditLoading] = useState<Record<string, boolean>>({});

  const loading = workspaceId !== null && loadedWorkspaceId !== workspaceId;

  useEffect(() => {
    if (!workspaceId) return;
    let cancelled = false;

    Promise.all([
      pulseGridApi.listCommands(workspaceId, { limit: 100 }),
      pulseGridApi.listDevices(workspaceId),
      pulseGridApi.getSimulatorStatus(workspaceId).catch(() => null),
    ])
      .then(([wsCommands, wsDevices, simStatus]) => {
        if (cancelled) return;
        setCommands(wsCommands);
        setDevices(wsDevices);
        if (simStatus) setSimulator(simStatus);
        setError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(
          err instanceof ApiError
            ? err.message
            : "Failed to load remote commands.",
        );
      })
      .finally(() => {
        if (!cancelled) setLoadedWorkspaceId(workspaceId);
      });

    return () => {
      cancelled = true;
    };
  }, [workspaceId]);

  const loadCommandAudit = useCallback(
    async (commandId: string) => {
      if (!workspaceId) return;
      setAuditLoading((prev) => ({ ...prev, [commandId]: true }));
      try {
        const entries = await pulseGridApi.getCommandAudit(
          workspaceId,
          commandId,
        );
        setAuditEntries((prev) => ({ ...prev, [commandId]: entries }));
      } catch {
        setAuditEntries((prev) => ({ ...prev, [commandId]: [] }));
      } finally {
        setAuditLoading((prev) => ({ ...prev, [commandId]: false }));
      }
    },
    [workspaceId],
  );

  const handleStreamEvent = useCallback(
    (event: WorkspaceStreamEvent) => {
      if (event.type === "simulator.updated") {
        setSimulator(event.simulator);
        return;
      }

      if (event.type === "command.updated") {
        const incoming = event.command;
        setCommands((prev) => {
          const existing = prev.find((c) => c.id === incoming.id);
          if (existing) {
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

        setOpenAuditIds((currentOpen) => {
          if (currentOpen[incoming.id]) {
            void loadCommandAudit(incoming.id);
          }
          return currentOpen;
        });
      }
    },
    [loadCommandAudit],
  );

  const { connectionState } = useWorkspaceStream(workspaceId, handleStreamEvent);

  const counts = useMemo(() => {
    let queued = 0;
    let acked = 0;
    let executed = 0;
    let failed = 0;
    for (const cmd of commands) {
      if (cmd.status === "QUEUED") queued += 1;
      else if (cmd.status === "ACKED") acked += 1;
      else if (cmd.status === "EXECUTED") executed += 1;
      else failed += 1;
    }
    return { queued, acked, executed, failed };
  }, [commands]);

  const filteredCommands = useMemo(() => {
    return commands.filter((cmd) => {
      if (statusFilter !== "ALL" && cmd.status !== statusFilter) return false;
      if (deviceFilter !== "__all__" && cmd.deviceId !== deviceFilter) {
        return false;
      }
      return true;
    });
  }, [commands, statusFilter, deviceFilter]);

  const handleToggleAudit = async (commandId: string) => {
    const nextOpen = !openAuditIds[commandId];
    setOpenAuditIds((prev) => ({ ...prev, [commandId]: nextOpen }));
    if (nextOpen) {
      await loadCommandAudit(commandId);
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
              description="Sign in or launch the Demo Workspace to dispatch and inspect remote device commands."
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

  return (
    <div className="page-stack">
      <Card variant="elevated">
        <CardContent>
          <div className="hero-card">
            <div className="hero-card__top">
              <div>
                <div className="hero-eyebrow">
                  <Badge tone="accent" dot>
                    Validated State Machine
                  </Badge>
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
                        ? "SSE Live Sync"
                        : connectionState === "reconnecting"
                          ? "Reconnecting"
                          : "Stream Idle"
                    }
                    pulse={connectionState === "live"}
                  />
                </div>
                <h1 className="hero-title">Remote Command Queue</h1>
                <p className="hero-subtitle">
                  Queue validated device commands for{" "}
                  <strong>{activeWorkspace.name}</strong>. Pending commands are
                  piggybacked on telemetry POST responses or polled via device
                  API endpoints, transitioning strictly through{" "}
                  <code className="pg-mono">
                    QUEUED → ACKED → EXECUTED / FAILED
                  </code>
                  .
                </p>
              </div>
              <div className="hero-actions">
                <Link to="/alerts" className="pg-btn pg-btn--secondary pg-btn--sm">
                  Alerts &amp; Incidents →
                </Link>
              </div>
            </div>

            <div className="workspace-stats" role="status" aria-atomic="true">
              <Card>
                <CardContent>
                  <div className="stat-label">Queued</div>
                  <div className="stat-value pg-mono">{counts.queued}</div>
                  <div className="stat-sub">Awaiting device pickup</div>
                </CardContent>
              </Card>
              <Card>
                <CardContent>
                  <div className="stat-label">Acknowledged</div>
                  <div className="stat-value pg-mono">{counts.acked}</div>
                  <div className="stat-sub">Executing on device</div>
                </CardContent>
              </Card>
              <Card>
                <CardContent>
                  <div className="stat-label">Executed</div>
                  <div className="stat-value pg-mono">{counts.executed}</div>
                  <div className="stat-sub">Completed successfully</div>
                </CardContent>
              </Card>
              <Card>
                <CardContent>
                  <div className="stat-label">Failed</div>
                  <div className="stat-value pg-mono">{counts.failed}</div>
                  <div className="stat-sub">Device reported error</div>
                </CardContent>
              </Card>
            </div>
          </div>
        </CardContent>
      </Card>

      {error ? (
        <Alert tone="error" title="Could not load commands" description={error} />
      ) : null}

      <section className="section-block" aria-labelledby="dispatch-heading">
        <div className="section-header">
          <div>
            <h2 id="dispatch-heading" className="section-title">
              Dispatch Device Command
            </h2>
            <p className="section-desc">
              {simulator?.running
                ? "Telemetry Simulator is running — queued commands on demo devices will automatically progress QUEUED → ACKED → EXECUTED on incoming ticks."
                : "Commands remain QUEUED until picked up by the device API or until you start the Telemetry Simulator on Overview."}
            </p>
          </div>
        </div>

        <Card>
          <CardContent>
            <CommandDispatchForm
              workspaceId={activeWorkspace.id}
              role={activeWorkspace.role}
              devices={devices}
              onDispatched={(created) => {
                setCommands((prev) =>
                  prev.some((c) => c.id === created.id)
                    ? prev
                    : [created, ...prev],
                );
              }}
            />
          </CardContent>
        </Card>
      </section>

      <section className="section-block" aria-labelledby="queue-history-heading">
        <div className="section-header">
          <div>
            <h2 id="queue-history-heading" className="section-title">
              Command Queue &amp; Execution Log
            </h2>
            <p className="section-desc">
              Every dispatch, acknowledgement, and completion is audit-logged
              and streamed live.
            </p>
          </div>
        </div>

        <Card>
          <CardContent>
            <div className="filter-bar">
              <div
                className="metric-filter-pills"
                role="group"
                aria-label="Filter commands by status"
              >
                {(
                  ["ALL", "QUEUED", "ACKED", "EXECUTED", "FAILED"] as const
                ).map((st) => (
                  <button
                    key={st}
                    type="button"
                    className={`window-btn${statusFilter === st ? " window-btn--active" : ""}`}
                    aria-pressed={statusFilter === st}
                    onClick={() => setStatusFilter(st)}
                  >
                    {st === "ALL" ? "All" : st}
                  </button>
                ))}
              </div>
              <div className="filter-bar__selects">
                <Select
                  label="Device"
                  value={deviceFilter}
                  onChange={(e) => setDeviceFilter(e.target.value)}
                  options={[
                    { value: "__all__", label: "All Devices" },
                    ...devices.map((d) => ({
                      value: d.id,
                      label: d.name,
                    })),
                    ...(deviceFilter !== "__all__" &&
                    !devices.some((d) => d.id === deviceFilter)
                      ? [{ value: deviceFilter, label: deviceFilter }]
                      : []),
                  ]}
                />
              </div>
            </div>
          </CardContent>
        </Card>

        {loading ? (
          <Card>
            <CardContent>
              <p className="section-desc">Loading command queue...</p>
            </CardContent>
          </Card>
        ) : filteredCommands.length === 0 ? (
          <Card>
            <CardContent>
              <p className="section-desc">
                No commands match the selected filters yet.
              </p>
            </CardContent>
          </Card>
        ) : (
          <div className="triage-list">
            {filteredCommands.map((cmd) => {
              const auditExpanded = Boolean(openAuditIds[cmd.id]);
              return (
                <Card key={cmd.id}>
                  <CardContent>
                    <div className="triage-row">
                      <div className="triage-row__main">
                        <div className="triage-row__badges">
                          <Badge tone={commandStatusTone(cmd.status)} size="sm" dot>
                            {cmd.status}
                          </Badge>
                          <span className="command-type-pill pg-mono">
                            {cmd.type}
                          </span>
                          <Badge tone="neutral" size="sm">
                            {cmd.channel}
                          </Badge>
                          <Link
                            to={`/devices/${cmd.deviceId}`}
                            className="device-inspect-link pg-mono"
                          >
                            {cmd.deviceSlug ?? cmd.deviceName ?? cmd.deviceId}
                          </Link>
                        </div>

                        <CommandPipeline status={cmd.status} />

                        <div className="triage-row__meta pg-mono">
                          <span>Queued {formatRelativeTime(cmd.createdAt)}</span>
                          {cmd.ackedAt ? (
                            <span>Acked {formatRelativeTime(cmd.ackedAt)}</span>
                          ) : null}
                          {cmd.completedAt ? (
                            <span>
                              Finished {formatRelativeTime(cmd.completedAt)}
                            </span>
                          ) : null}
                          {cmd.requestedByName ? (
                            <span>By {cmd.requestedByName}</span>
                          ) : null}
                        </div>

                        {cmd.payload ? (
                          <div className="command-json-chip pg-mono">
                            Payload: {JSON.stringify(cmd.payload)}
                          </div>
                        ) : null}
                        {cmd.result ? (
                          <div className="command-json-chip command-json-chip--ok pg-mono">
                            Result: {JSON.stringify(cmd.result)}
                          </div>
                        ) : null}
                        {cmd.errorMessage ? (
                          <div className="command-json-chip command-json-chip--error pg-mono">
                            Error: {cmd.errorMessage}
                          </div>
                        ) : null}
                      </div>

                      <div className="triage-row__controls">
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-expanded={auditExpanded}
                          onClick={() => void handleToggleAudit(cmd.id)}
                        >
                          {auditExpanded ? "Hide Audit Trail" : "Audit Trail"}
                        </Button>
                      </div>
                    </div>

                    {auditExpanded ? (
                      <div className="triage-audit-box">
                        <AuditTrailList
                          entries={auditEntries[cmd.id] ?? []}
                          loading={Boolean(auditLoading[cmd.id])}
                        />
                      </div>
                    ) : null}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </section>

      <section className="section-block" aria-labelledby="device-cmd-api-heading">
        <Card>
          <CardHeader>
            <CardTitle>
              <span id="device-cmd-api-heading">
                Hardware Command Poll &amp; Ack Endpoints
              </span>
            </CardTitle>
            <CardDescription>
              Real ESP32/host devices authenticate with a scoped{" "}
              <code>pg_dev_*</code> Bearer token to receive queued commands
              either piggybacked on telemetry POSTs or via dedicated endpoints.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <pre className="code-block pg-mono">
{`# 1. Poll pending QUEUED commands (or read pendingCommands from POST /api/v1/ingest/telemetry)
curl -H "Authorization: Bearer pg_dev_<device-key>" \\
  http://localhost:3001/api/v1/device/commands/pending

# 2. Acknowledge receipt (QUEUED -> ACKED)
curl -X POST -H "Authorization: Bearer pg_dev_<device-key>" \\
  -H "Content-Type: application/json" -d '{}' \\
  http://localhost:3001/api/v1/device/commands/<command-id>/ack

# 3. Report completion (ACKED -> EXECUTED or FAILED)
curl -X POST -H "Authorization: Bearer pg_dev_<device-key>" \\
  -H "Content-Type: application/json" \\
  -d '{"status":"EXECUTED","result":{"ok":true}}' \\
  http://localhost:3001/api/v1/device/commands/<command-id>/complete`}
            </pre>
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
