import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";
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
  Input,
  Select,
  StatusDot,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  useToast,
} from "@pulsegrid/design-system";
import {
  hasMinimumWorkspaceRole,
  type AlertOperator,
  type AlertRuleSummary,
  type AlertSeverity,
  type AuditLogEntry,
  type DeviceDetail,
  type IncidentFilterStatus,
  type IncidentSummary,
  type WorkspaceStreamEvent,
} from "@pulsegrid/shared";
import { useAuth } from "../auth/AuthContext.js";
import { AuditTrailList } from "../components/AuditTrailList.js";
import { useWorkspaceStream } from "../hooks/useWorkspaceStream.js";
import { ApiError, pulseGridApi } from "../lib/api.js";
import {
  formatRelativeTime,
  incidentStatusTone,
  operatorSymbol,
  severityBadgeTone,
} from "../lib/telemetry-utils.js";
import {
  parseEnumParam,
  parseStringParam,
  useUrlState,
} from "../lib/url-state.js";

const ALERT_TABS = ["incidents", "rules"] as const;
const INCIDENT_STATUS_FILTERS = [
  "ALL",
  "ACTIVE",
  "OPEN",
  "ACKNOWLEDGED",
  "RESOLVED",
] as const;
const INCIDENT_SEVERITY_FILTERS = [
  "ALL",
  "CRITICAL",
  "WARNING",
  "INFO",
] as const;

const OPERATOR_OPTIONS: Array<{ value: AlertOperator; label: string }> = [
  { value: "GT", label: "> Greater than" },
  { value: "GTE", label: "≥ Greater or equal" },
  { value: "LT", label: "< Less than" },
  { value: "LTE", label: "≤ Less or equal" },
];

const SEVERITY_OPTIONS: Array<{ value: AlertSeverity; label: string }> = [
  { value: "CRITICAL", label: "CRITICAL" },
  { value: "WARNING", label: "WARNING" },
  { value: "INFO", label: "INFO" },
];

const METRIC_SUGGESTIONS = [
  "temperature_c",
  "cpu_temp_c",
  "intake_temp_c",
  "voltage_v",
  "rssi_dbm",
  "rtt_ms",
  "load_1m",
] as const;

export function AlertsPage() {
  const { notify } = useToast();
  const { status: authStatus, activeWorkspace } = useAuth();
  const workspaceId = activeWorkspace?.id ?? null;
  const canOperate = activeWorkspace
    ? hasMinimumWorkspaceRole(activeWorkspace.role, "OPERATOR")
    : false;

  const [incidents, setIncidents] = useState<IncidentSummary[]>([]);
  const [rules, setRules] = useState<AlertRuleSummary[]>([]);
  const [devices, setDevices] = useState<DeviceDetail[]>([]);
  const [loadedWorkspaceId, setLoadedWorkspaceId] = useState<string | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);

  // URL-synced tab and incident filters
  const { searchParams, updateParams } = useUrlState();
  const activeTab = parseEnumParam(
    searchParams.get("tab"),
    ALERT_TABS,
    "incidents",
  );
  const statusFilter = parseEnumParam(
    searchParams.get("status"),
    INCIDENT_STATUS_FILTERS,
    "ALL",
  );
  const severityFilter = parseEnumParam(
    searchParams.get("severity"),
    INCIDENT_SEVERITY_FILTERS,
    "ALL",
  );
  const deviceFilter = parseStringParam(searchParams.get("device"), "__all__");

  const setActiveTab = (next: string) => {
    const valid = parseEnumParam(next, ALERT_TABS, "incidents");
    updateParams(
      { tab: valid === "incidents" ? null : valid },
      { replace: false },
    );
  };
  const setStatusFilter = (next: "ALL" | IncidentFilterStatus) => {
    updateParams({ status: next === "ALL" ? null : next }, { replace: true });
  };
  const setSeverityFilter = (next: "ALL" | AlertSeverity) => {
    updateParams({ severity: next === "ALL" ? null : next }, { replace: true });
  };
  const setDeviceFilter = (next: string) => {
    updateParams(
      { device: next === "__all__" ? null : next },
      { replace: true },
    );
  };

  const [triageNote, setTriageNote] = useState<Record<string, string>>({});
  const [busyIncidentId, setBusyIncidentId] = useState<string | null>(null);

  // Expanded audit logs per incident
  const [openAuditIds, setOpenAuditIds] = useState<Record<string, boolean>>({});
  const [auditEntries, setAuditEntries] = useState<
    Record<string, AuditLogEntry[]>
  >({});
  const [auditLoading, setAuditLoading] = useState<Record<string, boolean>>({});

  // Create alert rule form state
  const [ruleName, setRuleName] = useState("");
  const [ruleDeviceId, setRuleDeviceId] = useState("__workspace__");
  const [ruleMetric, setRuleMetric] = useState("temperature_c");
  const [ruleOperator, setRuleOperator] = useState<AlertOperator>("GT");
  const [ruleThreshold, setRuleThreshold] = useState("75");
  const [ruleSeverity, setRuleSeverity] = useState<AlertSeverity>("WARNING");
  const [ruleFormError, setRuleFormError] = useState<string | null>(null);
  const [ruleBusy, setRuleBusy] = useState(false);

  // Inline rule editing
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [editThreshold, setEditThreshold] = useState("");
  const [editOperator, setEditOperator] = useState<AlertOperator>("GT");
  const [editSeverity, setEditSeverity] = useState<AlertSeverity>("WARNING");
  const [editName, setEditName] = useState("");
  const [busyRuleId, setBusyRuleId] = useState<string | null>(null);

  const loading = workspaceId !== null && loadedWorkspaceId !== workspaceId;

  useEffect(() => {
    if (!workspaceId) return;
    let cancelled = false;

    Promise.all([
      pulseGridApi.listIncidents(workspaceId, { limit: 100 }),
      pulseGridApi.listAlertRules(workspaceId),
      pulseGridApi.listDevices(workspaceId),
    ])
      .then(([wsIncidents, wsRules, wsDevices]) => {
        if (cancelled) return;
        setIncidents(wsIncidents);
        setRules(wsRules);
        setDevices(wsDevices);
        setError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(
          err instanceof ApiError
            ? err.message
            : "Failed to load alert rules and incidents.",
        );
      })
      .finally(() => {
        if (!cancelled) setLoadedWorkspaceId(workspaceId);
      });

    return () => {
      cancelled = true;
    };
  }, [workspaceId]);

  const loadIncidentAudit = useCallback(
    async (incidentId: string) => {
      if (!workspaceId) return;
      setAuditLoading((prev) => ({ ...prev, [incidentId]: true }));
      try {
        const entries = await pulseGridApi.getIncidentAudit(
          workspaceId,
          incidentId,
        );
        setAuditEntries((prev) => ({ ...prev, [incidentId]: entries }));
      } catch {
        setAuditEntries((prev) => ({ ...prev, [incidentId]: [] }));
      } finally {
        setAuditLoading((prev) => ({ ...prev, [incidentId]: false }));
      }
    },
    [workspaceId],
  );

  const handleStreamEvent = useCallback(
    (event: WorkspaceStreamEvent) => {
      if (event.type === "incident.updated") {
        setIncidents((prev) => {
          const exists = prev.some((inc) => inc.id === event.incident.id);
          return exists
            ? prev.map((inc) =>
                inc.id === event.incident.id ? event.incident : inc,
              )
            : [event.incident, ...prev];
        });
        setOpenAuditIds((currentOpen) => {
          if (currentOpen[event.incident.id]) {
            void loadIncidentAudit(event.incident.id);
          }
          return currentOpen;
        });
        return;
      }

      if (event.type === "alert_rule.updated") {
        if (event.action === "deleted") {
          setRules((prev) => prev.filter((r) => r.id !== event.ruleId));
        } else if (event.rule) {
          const nextRule = event.rule;
          setRules((prev) => {
            const exists = prev.some((r) => r.id === nextRule.id);
            return exists
              ? prev.map((r) => (r.id === nextRule.id ? nextRule : r))
              : [nextRule, ...prev];
          });
        }
      }
    },
    [loadIncidentAudit],
  );

  const { connectionState } = useWorkspaceStream(workspaceId, handleStreamEvent);

  const counts = useMemo(() => {
    let open = 0;
    let acked = 0;
    let resolved = 0;
    for (const inc of incidents) {
      if (inc.status === "OPEN") open += 1;
      else if (inc.status === "ACKNOWLEDGED") acked += 1;
      else resolved += 1;
    }
    const enabledRules = rules.filter((r) => r.enabled).length;
    return { open, acked, resolved, enabledRules, totalRules: rules.length };
  }, [incidents, rules]);

  const filteredIncidents = useMemo(() => {
    return incidents.filter((inc) => {
      if (statusFilter === "ACTIVE") {
        if (inc.status !== "OPEN" && inc.status !== "ACKNOWLEDGED") {
          return false;
        }
      } else if (statusFilter !== "ALL" && inc.status !== statusFilter) {
        return false;
      }
      if (severityFilter !== "ALL" && inc.severity !== severityFilter) {
        return false;
      }
      if (deviceFilter !== "__all__" && inc.deviceId !== deviceFilter) {
        return false;
      }
      return true;
    });
  }, [incidents, statusFilter, severityFilter, deviceFilter]);

  const handleToggleAudit = async (incidentId: string) => {
    const nextOpen = !openAuditIds[incidentId];
    setOpenAuditIds((prev) => ({ ...prev, [incidentId]: nextOpen }));
    if (nextOpen) {
      await loadIncidentAudit(incidentId);
    }
  };

  const handleTransitionIncident = async (
    incident: IncidentSummary,
    action: "acknowledge" | "resolve",
  ) => {
    if (!workspaceId) return;
    setBusyIncidentId(incident.id);
    const note = triageNote[incident.id]?.trim();
    try {
      const updated =
        action === "acknowledge"
          ? await pulseGridApi.acknowledgeIncident(
              workspaceId,
              incident.id,
              note ? { note } : {},
            )
          : await pulseGridApi.resolveIncident(
              workspaceId,
              incident.id,
              note ? { note } : {},
            );

      setIncidents((prev) =>
        prev.map((inc) => (inc.id === updated.id ? updated : inc)),
      );
      setTriageNote((prev) => ({ ...prev, [incident.id]: "" }));
      if (openAuditIds[incident.id]) {
        await loadIncidentAudit(incident.id);
      }
      notify({
        tone: action === "resolve" ? "ok" : "warn",
        title:
          action === "acknowledge"
            ? "Incident acknowledged"
            : "Incident resolved",
        description: `${updated.title} is now ${updated.status}.`,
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

  const handleCreateRule = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!workspaceId) return;
    setRuleFormError(null);

    const parsedThreshold = Number(ruleThreshold);
    if (!ruleName.trim()) {
      setRuleFormError("Rule name is required.");
      return;
    }
    if (!ruleMetric.trim()) {
      setRuleFormError("Metric name is required.");
      return;
    }
    if (!Number.isFinite(parsedThreshold)) {
      setRuleFormError("Threshold must be a valid number.");
      return;
    }

    setRuleBusy(true);
    try {
      const created = await pulseGridApi.createAlertRule(workspaceId, {
        name: ruleName.trim(),
        deviceId: ruleDeviceId === "__workspace__" ? null : ruleDeviceId,
        metric: ruleMetric.trim(),
        operator: ruleOperator,
        threshold: parsedThreshold,
        severity: ruleSeverity,
        enabled: true,
      });
      setRules((prev) =>
        prev.some((r) => r.id === created.id) ? prev : [created, ...prev],
      );
      setRuleName("");
      notify({
        tone: "ok",
        title: "Alert rule created",
        description: `${created.name} (${created.metric} ${operatorSymbol(created.operator)} ${created.threshold}) is active.`,
      });
    } catch (err) {
      const message =
        err instanceof ApiError ? err.message : "Failed to create alert rule.";
      setRuleFormError(message);
      notify({
        tone: "error",
        title: "Could not create alert rule",
        description: message,
      });
    } finally {
      setRuleBusy(false);
    }
  };

  const handleToggleRule = async (rule: AlertRuleSummary) => {
    if (!workspaceId) return;
    setBusyRuleId(rule.id);
    try {
      const updated = await pulseGridApi.updateAlertRule(workspaceId, rule.id, {
        enabled: !rule.enabled,
      });
      setRules((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      notify({
        tone: "info",
        title: updated.enabled ? "Alert rule enabled" : "Alert rule paused",
        description: updated.name,
      });
    } catch (err) {
      notify({
        tone: "error",
        title: "Failed to update alert rule",
        description:
          err instanceof ApiError ? err.message : "Unexpected error.",
      });
    } finally {
      setBusyRuleId(null);
    }
  };

  const startEditRule = (rule: AlertRuleSummary) => {
    setEditingRuleId(rule.id);
    setEditName(rule.name);
    setEditOperator(rule.operator);
    setEditThreshold(String(rule.threshold));
    setEditSeverity(rule.severity);
  };

  const handleSaveRuleEdit = async (ruleId: string) => {
    if (!workspaceId) return;
    const parsedThreshold = Number(editThreshold);
    if (!editName.trim() || !Number.isFinite(parsedThreshold)) {
      notify({
        tone: "error",
        title: "Invalid rule values",
        description: "Provide a non-empty rule name and numeric threshold.",
      });
      return;
    }

    setBusyRuleId(ruleId);
    try {
      const updated = await pulseGridApi.updateAlertRule(workspaceId, ruleId, {
        name: editName.trim(),
        operator: editOperator,
        threshold: parsedThreshold,
        severity: editSeverity,
      });
      setRules((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      setEditingRuleId(null);
      notify({
        tone: "ok",
        title: "Alert rule updated",
        description: `${updated.name} now triggers on ${updated.metric} ${operatorSymbol(updated.operator)} ${updated.threshold}.`,
      });
    } catch (err) {
      notify({
        tone: "error",
        title: "Failed to save alert rule",
        description:
          err instanceof ApiError ? err.message : "Unexpected error.",
      });
    } finally {
      setBusyRuleId(null);
    }
  };

  const handleDeleteRule = async (rule: AlertRuleSummary) => {
    if (!workspaceId) return;
    setBusyRuleId(rule.id);
    try {
      await pulseGridApi.deleteAlertRule(workspaceId, rule.id);
      setRules((prev) => prev.filter((r) => r.id !== rule.id));
      notify({
        tone: "warn",
        title: "Alert rule deleted",
        description: `${rule.name} was removed.`,
      });
    } catch (err) {
      notify({
        tone: "error",
        title: "Failed to delete alert rule",
        description:
          err instanceof ApiError ? err.message : "Unexpected error.",
      });
    } finally {
      setBusyRuleId(null);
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
              description="Sign in or launch the Demo Workspace to manage alert rules and triage incidents."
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
                    Threshold Engine &amp; Audit Trail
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
                <h1 className="hero-title">Alerts &amp; Incident Triage</h1>
                <p className="hero-subtitle">
                  Configure threshold alert policies for{" "}
                  <strong>{activeWorkspace.name}</strong>, deduplicate breaching
                  telemetry into incidents, and audit every lifecycle transition.
                </p>
              </div>
              <div className="hero-actions">
                <Link to="/commands" className="pg-btn pg-btn--secondary pg-btn--sm">
                  Remote Commands →
                </Link>
              </div>
            </div>

            <div className="workspace-stats" role="status" aria-atomic="true">
              <Card>
                <CardContent>
                  <div className="stat-label">Open Incidents</div>
                  <div className="stat-value pg-mono">{counts.open}</div>
                  <div className="stat-sub">Needs triage</div>
                </CardContent>
              </Card>
              <Card>
                <CardContent>
                  <div className="stat-label">Acknowledged</div>
                  <div className="stat-value pg-mono">{counts.acked}</div>
                  <div className="stat-sub">Under investigation</div>
                </CardContent>
              </Card>
              <Card>
                <CardContent>
                  <div className="stat-label">Resolved</div>
                  <div className="stat-value pg-mono">{counts.resolved}</div>
                  <div className="stat-sub">Audited history</div>
                </CardContent>
              </Card>
              <Card>
                <CardContent>
                  <div className="stat-label">Active Rules</div>
                  <div className="stat-value pg-mono">
                    {counts.enabledRules}/{counts.totalRules}
                  </div>
                  <div className="stat-sub">Enabled threshold policies</div>
                </CardContent>
              </Card>
            </div>
          </div>
        </CardContent>
      </Card>

      {error ? (
        <Alert tone="error" title="Unable to load alerts" description={error} />
      ) : null}

      {!canOperate ? (
        <Alert
          tone="info"
          title="Read-only workspace access (VIEWER)"
          description="You can inspect alert rules, incidents, and audit trails. Creating rules or acknowledging/resolving incidents requires OPERATOR or OWNER role."
        />
      ) : null}

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList aria-label="Alerts and incidents sections">
          <TabsTrigger value="incidents">
            Incidents ({incidents.length})
          </TabsTrigger>
          <TabsTrigger value="rules">
            Alert Rules ({rules.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="incidents">
          <div className="section-block">
            <Card>
              <CardContent>
                <div className="filter-bar">
                  <div
                    className="metric-filter-pills"
                    role="group"
                    aria-label="Filter incidents by status"
                  >
                    {(
                      [
                        { id: "ALL", label: "All" },
                        { id: "ACTIVE", label: "Active" },
                        { id: "OPEN", label: "Open" },
                        { id: "ACKNOWLEDGED", label: "Acknowledged" },
                        { id: "RESOLVED", label: "Resolved" },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        className={`window-btn${statusFilter === opt.id ? " window-btn--active" : ""}`}
                        aria-pressed={statusFilter === opt.id}
                        onClick={() => setStatusFilter(opt.id)}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  <div className="filter-bar__selects">
                    <Select
                      label="Severity"
                      value={severityFilter}
                      onChange={(e) =>
                        setSeverityFilter(
                          e.target.value as "ALL" | AlertSeverity,
                        )
                      }
                      options={[
                        { value: "ALL", label: "All Severities" },
                        ...SEVERITY_OPTIONS,
                      ]}
                    />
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
                  <p className="section-desc">Loading incidents...</p>
                </CardContent>
              </Card>
            ) : filteredIncidents.length === 0 ? (
              <Card>
                <CardContent>
                  <p className="section-desc">
                    No incidents match the current filters. Trigger a fault in
                    the Telemetry Simulator on the Overview page to test alert
                    evaluation live.
                  </p>
                </CardContent>
              </Card>
            ) : (
              <div className="triage-list">
                {filteredIncidents.map((inc) => {
                  const isBusy = busyIncidentId === inc.id;
                  const auditExpanded = Boolean(openAuditIds[inc.id]);
                  return (
                    <Card key={inc.id}>
                      <CardContent>
                        <div className="triage-row">
                          <div className="triage-row__main">
                            <div className="triage-row__badges">
                              <Badge
                                tone={severityBadgeTone(inc.severity)}
                                size="sm"
                              >
                                {inc.severity}
                              </Badge>
                              <Badge
                                tone={incidentStatusTone(inc.status)}
                                size="sm"
                                dot
                              >
                                {inc.status}
                              </Badge>
                              <Link
                                to={`/devices/${inc.deviceId}`}
                                className="device-inspect-link pg-mono"
                              >
                                {inc.deviceSlug ?? inc.deviceName ?? inc.deviceId}
                              </Link>
                            </div>
                            <h3 className="triage-row__title">{inc.title}</h3>
                            <div className="triage-row__meta pg-mono">
                              <span>Observed: {inc.observedValue}</span>
                              <span>
                                Opened {formatRelativeTime(inc.openedAt)}
                              </span>
                              {inc.acknowledgedAt ? (
                                <span>
                                  Acked {formatRelativeTime(inc.acknowledgedAt)}
                                </span>
                              ) : null}
                              {inc.resolvedAt ? (
                                <span>
                                  Resolved {formatRelativeTime(inc.resolvedAt)}
                                </span>
                              ) : null}
                            </div>
                          </div>

                          <div className="triage-row__controls">
                            {canOperate && inc.status !== "RESOLVED" ? (
                              <div className="triage-note-group">
                                <Input
                                  label="Operator note (optional)"
                                  aria-label={`Triage note for ${inc.title}`}
                                  placeholder="Optional triage note..."
                                  value={triageNote[inc.id] ?? ""}
                                  onChange={(e) =>
                                    setTriageNote((prev) => ({
                                      ...prev,
                                      [inc.id]: e.target.value,
                                    }))
                                  }
                                />
                                <div className="triage-buttons">
                                  {inc.status === "OPEN" ? (
                                    <Button
                                      variant="secondary"
                                      size="sm"
                                      disabled={isBusy}
                                      onClick={() =>
                                        void handleTransitionIncident(
                                          inc,
                                          "acknowledge",
                                        )
                                      }
                                    >
                                      {isBusy ? "Saving..." : "Acknowledge"}
                                    </Button>
                                  ) : null}
                                  <Button
                                    variant="primary"
                                    size="sm"
                                    disabled={isBusy}
                                    onClick={() =>
                                      void handleTransitionIncident(
                                        inc,
                                        "resolve",
                                      )
                                    }
                                  >
                                    {isBusy ? "Saving..." : "Resolve"}
                                  </Button>
                                </div>
                              </div>
                            ) : null}

                            <Button
                              variant="ghost"
                              size="sm"
                              aria-expanded={auditExpanded}
                              onClick={() => void handleToggleAudit(inc.id)}
                            >
                              {auditExpanded
                                ? "Hide Audit Trail"
                                : "Audit Trail"}
                            </Button>
                          </div>
                        </div>

                        {auditExpanded ? (
                          <div className="triage-audit-box">
                            <AuditTrailList
                              entries={auditEntries[inc.id] ?? []}
                              loading={Boolean(auditLoading[inc.id])}
                            />
                          </div>
                        ) : null}
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            )}
          </div>
        </TabsContent>

        <TabsContent value="rules">
          <div className="section-block">
            {canOperate ? (
              <Card>
                <CardHeader>
                  <CardTitle>Create Threshold Alert Rule</CardTitle>
                  <CardDescription>
                    Evaluated automatically on every ingested reading from
                    devices and the built-in telemetry simulator.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <form
                    className="rule-create-form"
                    onSubmit={handleCreateRule}
                    noValidate
                  >
                    <div className="rule-form-grid">
                      <Input
                        label="Rule Name"
                        placeholder="e.g. Rack Thermal Ceiling"
                        value={ruleName}
                        onChange={(e) => setRuleName(e.target.value)}
                        required
                      />
                      <Select
                        label="Device Scope"
                        value={ruleDeviceId}
                        onChange={(e) => setRuleDeviceId(e.target.value)}
                        options={[
                          {
                            value: "__workspace__",
                            label: "All Workspace Devices",
                          },
                          ...devices.map((d) => ({
                            value: d.id,
                            label: `${d.name} (${d.slug})`,
                          })),
                        ]}
                      />
                      <div>
                        <Input
                          label="Metric"
                          list="pulsegrid-metric-suggestions"
                          placeholder="temperature_c"
                          value={ruleMetric}
                          onChange={(e) => setRuleMetric(e.target.value)}
                          required
                        />
                        <datalist id="pulsegrid-metric-suggestions">
                          {METRIC_SUGGESTIONS.map((m) => (
                            <option key={m} value={m} />
                          ))}
                        </datalist>
                      </div>
                      <Select
                        label="Condition"
                        value={ruleOperator}
                        onChange={(e) =>
                          setRuleOperator(e.target.value as AlertOperator)
                        }
                        options={OPERATOR_OPTIONS}
                      />
                      <Input
                        label="Threshold"
                        type="number"
                        step="any"
                        value={ruleThreshold}
                        onChange={(e) => setRuleThreshold(e.target.value)}
                        required
                      />
                      <Select
                        label="Severity"
                        value={ruleSeverity}
                        onChange={(e) =>
                          setRuleSeverity(e.target.value as AlertSeverity)
                        }
                        options={SEVERITY_OPTIONS}
                      />
                    </div>

                    {ruleFormError ? (
                      <Alert
                        tone="error"
                        title="Check rule settings"
                        description={ruleFormError}
                      />
                    ) : null}

                    <div>
                      <Button
                        type="submit"
                        variant="primary"
                        disabled={ruleBusy}
                      >
                        {ruleBusy ? "Creating Rule..." : "Create Alert Rule"}
                      </Button>
                    </div>
                  </form>
                </CardContent>
              </Card>
            ) : null}

            <Card>
              <CardHeader>
                <CardTitle>Configured Alert Rules ({rules.length})</CardTitle>
                <CardDescription>
                  Toggle rules on/off, adjust thresholds, or remove obsolete
                  policies. Changes take effect on the next reading.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {rules.length === 0 ? (
                  <p className="section-desc">
                    No alert rules configured in this workspace yet.
                  </p>
                ) : (
                  <div className="key-list" style={{ marginTop: 0 }}>
                    {rules.map((rule) => {
                      const isEditing = editingRuleId === rule.id;
                      const isBusy = busyRuleId === rule.id;
                      return (
                        <div key={rule.id} className="rule-row">
                          {isEditing ? (
                            <div className="rule-edit-form">
                              <div className="rule-form-grid">
                                <Input
                                  label="Rule Name"
                                  value={editName}
                                  onChange={(e) => setEditName(e.target.value)}
                                />
                                <Select
                                  label="Condition"
                                  value={editOperator}
                                  onChange={(e) =>
                                    setEditOperator(
                                      e.target.value as AlertOperator,
                                    )
                                  }
                                  options={OPERATOR_OPTIONS}
                                />
                                <Input
                                  label="Threshold"
                                  type="number"
                                  step="any"
                                  value={editThreshold}
                                  onChange={(e) =>
                                    setEditThreshold(e.target.value)
                                  }
                                />
                                <Select
                                  label="Severity"
                                  value={editSeverity}
                                  onChange={(e) =>
                                    setEditSeverity(
                                      e.target.value as AlertSeverity,
                                    )
                                  }
                                  options={SEVERITY_OPTIONS}
                                />
                              </div>
                              <div className="triage-buttons">
                                <Button
                                  variant="primary"
                                  size="sm"
                                  disabled={isBusy}
                                  onClick={() => void handleSaveRuleEdit(rule.id)}
                                >
                                  Save Changes
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => setEditingRuleId(null)}
                                >
                                  Cancel
                                </Button>
                              </div>
                            </div>
                          ) : (
                            <div className="key-row" style={{ width: "100%" }}>
                              <div>
                                <div className="key-row__title">
                                  {rule.name}
                                </div>
                                <div className="key-row__meta pg-mono">
                                  {rule.metric} {operatorSymbol(rule.operator)}{" "}
                                  {rule.threshold} · Scope:{" "}
                                  {rule.deviceName
                                    ? `${rule.deviceName} (${rule.deviceSlug})`
                                    : "All workspace devices"}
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
                                  <>
                                    <Button
                                      variant="secondary"
                                      size="sm"
                                      disabled={isBusy}
                                      onClick={() => void handleToggleRule(rule)}
                                    >
                                      {rule.enabled ? "Pause" : "Enable"}
                                    </Button>
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      disabled={isBusy}
                                      onClick={() => startEditRule(rule)}
                                    >
                                      Edit
                                    </Button>
                                    <Button
                                      variant="danger"
                                      size="sm"
                                      disabled={isBusy}
                                      onClick={() => void handleDeleteRule(rule)}
                                    >
                                      Delete
                                    </Button>
                                  </>
                                ) : null}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
