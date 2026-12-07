import type {
  AlertRuleQueryInput,
  AlertRuleSummary,
  AuditLogEntry,
  AuthProvidersResponse,
  AuthSessionResponse,
  CommandQueryInput,
  CreateAlertRuleInput,
  CreateDeviceApiKeyInput,
  CreateDeviceCommandInput,
  CreateDeviceInput,
  CreateMcpAccessTokenInput,
  DeviceApiKeyCreated,
  DeviceApiKeyMetadata,
  DeviceCommandDetail,
  DeviceContextResponse,
  DeviceDetail,
  IncidentQueryInput,
  IncidentSummary,
  LoginInput,
  McpAccessTokenCreated,
  McpAccessTokenMetadata,
  McpCatalogResponse,
  McpOAuthApproveInput,
  McpOAuthApproveResponse,
  McpOAuthAuthorizeContextResponse,
  RegisterInput,
  SimulatorScenarioResult,
  SimulatorScenarioTriggerInput,
  SimulatorStartInput,
  SimulatorStatus,
  TelemetryQueryInput,
  TelemetryQueryResponse,
  TransitionIncidentInput,
  UpdateAlertRuleInput,
  UpdateDeviceInput,
  WorkspaceOverview,
} from "@pulsegrid/shared";

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function parseErrorMessage(response: Response): Promise<string> {
  try {
    const data = (await response.json()) as {
      message?: string | string[];
      issues?: Array<{ message: string }>;
    };
    if (Array.isArray(data.issues) && data.issues.length > 0) {
      return data.issues.map((i) => i.message).join("; ");
    }
    if (Array.isArray(data.message)) {
      return data.message.join("; ");
    }
    if (typeof data.message === "string" && data.message.length > 0) {
      return data.message;
    }
  } catch {
    // Ignore non-JSON error bodies
  }
  return `Request failed (${response.status})`;
}

let refreshInFlight: Promise<boolean> | null = null;

export function refreshAuthSession(): Promise<boolean> {
  if (!refreshInFlight) {
    refreshInFlight = fetch("/api/v1/auth/refresh", {
      method: "POST",
      credentials: "include",
    })
      .then((res) => res.ok)
      .catch(() => false)
      .finally(() => {
        refreshInFlight = null;
      });
  }
  return refreshInFlight;
}

async function requestJson<T>(
  path: string,
  init: RequestInit = {},
  allowRefresh = true,
): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(path, {
    ...init,
    headers,
    credentials: "include",
  });

  if (
    response.status === 401 &&
    allowRefresh &&
    path !== "/api/v1/auth/refresh"
  ) {
    const refreshed = await refreshAuthSession();
    if (refreshed) {
      return requestJson<T>(path, init, false);
    }
  }

  if (!response.ok) {
    const message = await parseErrorMessage(response);
    throw new ApiError(response.status, message);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

function buildTelemetryQueryString(query: TelemetryQueryInput): string {
  const params = new URLSearchParams();
  if (query.window) params.set("window", query.window);
  if (query.from) params.set("from", query.from);
  if (query.to) params.set("to", query.to);
  if (query.deviceId) params.set("deviceId", query.deviceId);
  if (query.location) params.set("location", query.location);
  if (query.metric) params.set("metric", query.metric);
  if (query.limit !== undefined) params.set("limit", String(query.limit));
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}

export const pulseGridApi = {
  getAuthProviders(): Promise<AuthProvidersResponse> {
    return requestJson<AuthProvidersResponse>(
      "/api/v1/auth/providers",
      {},
      false,
    );
  },

  getSession(): Promise<AuthSessionResponse> {
    return requestJson<AuthSessionResponse>("/api/v1/auth/me");
  },

  register(input: RegisterInput): Promise<AuthSessionResponse> {
    return requestJson<AuthSessionResponse>(
      "/api/v1/auth/register",
      {
        method: "POST",
        body: JSON.stringify(input),
      },
      false,
    );
  },

  login(input: LoginInput): Promise<AuthSessionResponse> {
    return requestJson<AuthSessionResponse>(
      "/api/v1/auth/login",
      {
        method: "POST",
        body: JSON.stringify(input),
      },
      false,
    );
  },

  launchDemo(): Promise<AuthSessionResponse> {
    return requestJson<AuthSessionResponse>(
      "/api/v1/auth/demo",
      {
        method: "POST",
      },
      false,
    );
  },

  logout(): Promise<void> {
    return requestJson<void>(
      "/api/v1/auth/logout",
      {
        method: "POST",
      },
      false,
    );
  },

  getWorkspaceOverview(workspaceId: string): Promise<WorkspaceOverview> {
    return requestJson<WorkspaceOverview>(`/api/v1/workspaces/${workspaceId}`);
  },

  listDevices(workspaceId: string): Promise<DeviceDetail[]> {
    return requestJson<DeviceDetail[]>(
      `/api/v1/workspaces/${workspaceId}/devices`,
    );
  },

  createDevice(
    workspaceId: string,
    input: CreateDeviceInput,
  ): Promise<DeviceDetail> {
    return requestJson<DeviceDetail>(
      `/api/v1/workspaces/${workspaceId}/devices`,
      {
        method: "POST",
        body: JSON.stringify(input),
      },
    );
  },

  updateDevice(
    workspaceId: string,
    deviceId: string,
    input: UpdateDeviceInput,
  ): Promise<DeviceDetail> {
    return requestJson<DeviceDetail>(
      `/api/v1/workspaces/${workspaceId}/devices/${deviceId}`,
      {
        method: "PATCH",
        body: JSON.stringify(input),
      },
    );
  },

  deleteDevice(workspaceId: string, deviceId: string): Promise<void> {
    return requestJson<void>(
      `/api/v1/workspaces/${workspaceId}/devices/${deviceId}`,
      {
        method: "DELETE",
      },
    );
  },

  getDeviceContext(
    workspaceId: string,
    deviceId: string,
  ): Promise<DeviceContextResponse> {
    return requestJson<DeviceContextResponse>(
      `/api/v1/workspaces/${workspaceId}/devices/${deviceId}/context`,
    );
  },

  queryTelemetry(
    workspaceId: string,
    query: TelemetryQueryInput = {},
  ): Promise<TelemetryQueryResponse> {
    const qs = buildTelemetryQueryString(query);
    return requestJson<TelemetryQueryResponse>(
      `/api/v1/workspaces/${workspaceId}/telemetry${qs}`,
    );
  },

  queryDeviceTelemetry(
    workspaceId: string,
    deviceId: string,
    query: Omit<TelemetryQueryInput, "deviceId"> = {},
  ): Promise<TelemetryQueryResponse> {
    const qs = buildTelemetryQueryString(query);
    return requestJson<TelemetryQueryResponse>(
      `/api/v1/workspaces/${workspaceId}/devices/${deviceId}/telemetry${qs}`,
    );
  },

  listIncidents(
    workspaceId: string,
    query: IncidentQueryInput = {},
  ): Promise<IncidentSummary[]> {
    const params = new URLSearchParams();
    if (query.status) params.set("status", query.status);
    if (query.severity) params.set("severity", query.severity);
    if (query.deviceId) params.set("deviceId", query.deviceId);
    if (query.limit !== undefined) params.set("limit", String(query.limit));
    const qs = params.toString();
    return requestJson<IncidentSummary[]>(
      `/api/v1/workspaces/${workspaceId}/incidents${qs ? `?${qs}` : ""}`,
    );
  },

  acknowledgeIncident(
    workspaceId: string,
    incidentId: string,
    input: TransitionIncidentInput = {},
  ): Promise<IncidentSummary> {
    return requestJson<IncidentSummary>(
      `/api/v1/workspaces/${workspaceId}/incidents/${incidentId}/acknowledge`,
      {
        method: "POST",
        body: JSON.stringify(input),
      },
    );
  },

  resolveIncident(
    workspaceId: string,
    incidentId: string,
    input: TransitionIncidentInput = {},
  ): Promise<IncidentSummary> {
    return requestJson<IncidentSummary>(
      `/api/v1/workspaces/${workspaceId}/incidents/${incidentId}/resolve`,
      {
        method: "POST",
        body: JSON.stringify(input),
      },
    );
  },

  getIncidentAudit(
    workspaceId: string,
    incidentId: string,
  ): Promise<AuditLogEntry[]> {
    return requestJson<AuditLogEntry[]>(
      `/api/v1/workspaces/${workspaceId}/incidents/${incidentId}/audit`,
    );
  },

  listAlertRules(
    workspaceId: string,
    query: AlertRuleQueryInput = {},
  ): Promise<AlertRuleSummary[]> {
    const params = new URLSearchParams();
    if (query.deviceId) params.set("deviceId", query.deviceId);
    if (query.enabled !== undefined) params.set("enabled", String(query.enabled));
    const qs = params.toString();
    return requestJson<AlertRuleSummary[]>(
      `/api/v1/workspaces/${workspaceId}/alert-rules${qs ? `?${qs}` : ""}`,
    );
  },

  createAlertRule(
    workspaceId: string,
    input: CreateAlertRuleInput,
  ): Promise<AlertRuleSummary> {
    return requestJson<AlertRuleSummary>(
      `/api/v1/workspaces/${workspaceId}/alert-rules`,
      {
        method: "POST",
        body: JSON.stringify(input),
      },
    );
  },

  updateAlertRule(
    workspaceId: string,
    ruleId: string,
    input: UpdateAlertRuleInput,
  ): Promise<AlertRuleSummary> {
    return requestJson<AlertRuleSummary>(
      `/api/v1/workspaces/${workspaceId}/alert-rules/${ruleId}`,
      {
        method: "PATCH",
        body: JSON.stringify(input),
      },
    );
  },

  deleteAlertRule(workspaceId: string, ruleId: string): Promise<void> {
    return requestJson<void>(
      `/api/v1/workspaces/${workspaceId}/alert-rules/${ruleId}`,
      {
        method: "DELETE",
      },
    );
  },

  listCommands(
    workspaceId: string,
    query: CommandQueryInput = {},
  ): Promise<DeviceCommandDetail[]> {
    const params = new URLSearchParams();
    if (query.deviceId) params.set("deviceId", query.deviceId);
    if (query.status) params.set("status", query.status);
    if (query.limit !== undefined) params.set("limit", String(query.limit));
    const qs = params.toString();
    return requestJson<DeviceCommandDetail[]>(
      `/api/v1/workspaces/${workspaceId}/commands${qs ? `?${qs}` : ""}`,
    );
  },

  listDeviceCommands(
    workspaceId: string,
    deviceId: string,
    query: Omit<CommandQueryInput, "deviceId"> = {},
  ): Promise<DeviceCommandDetail[]> {
    const params = new URLSearchParams();
    if (query.status) params.set("status", query.status);
    if (query.limit !== undefined) params.set("limit", String(query.limit));
    const qs = params.toString();
    return requestJson<DeviceCommandDetail[]>(
      `/api/v1/workspaces/${workspaceId}/devices/${deviceId}/commands${qs ? `?${qs}` : ""}`,
    );
  },

  enqueueDeviceCommand(
    workspaceId: string,
    deviceId: string,
    input: CreateDeviceCommandInput,
  ): Promise<DeviceCommandDetail> {
    return requestJson<DeviceCommandDetail>(
      `/api/v1/workspaces/${workspaceId}/devices/${deviceId}/commands`,
      {
        method: "POST",
        body: JSON.stringify(input),
      },
    );
  },

  getCommandAudit(
    workspaceId: string,
    commandId: string,
  ): Promise<AuditLogEntry[]> {
    return requestJson<AuditLogEntry[]>(
      `/api/v1/workspaces/${workspaceId}/commands/${commandId}/audit`,
    );
  },

  getSimulatorStatus(workspaceId: string): Promise<SimulatorStatus> {
    return requestJson<SimulatorStatus>(
      `/api/v1/workspaces/${workspaceId}/simulator/status`,
    );
  },

  startSimulator(
    workspaceId: string,
    input: SimulatorStartInput = {},
  ): Promise<SimulatorStatus> {
    return requestJson<SimulatorStatus>(
      `/api/v1/workspaces/${workspaceId}/simulator/start`,
      {
        method: "POST",
        body: JSON.stringify(input),
      },
    );
  },

  stopSimulator(workspaceId: string): Promise<SimulatorStatus> {
    return requestJson<SimulatorStatus>(
      `/api/v1/workspaces/${workspaceId}/simulator/stop`,
      {
        method: "POST",
      },
    );
  },

  triggerSimulatorScenario(
    workspaceId: string,
    input: SimulatorScenarioTriggerInput,
  ): Promise<SimulatorScenarioResult> {
    return requestJson<SimulatorScenarioResult>(
      `/api/v1/workspaces/${workspaceId}/simulator/scenario`,
      {
        method: "POST",
        body: JSON.stringify(input),
      },
    );
  },

  listDeviceKeys(
    workspaceId: string,
    deviceId: string,
  ): Promise<DeviceApiKeyMetadata[]> {
    return requestJson<DeviceApiKeyMetadata[]>(
      `/api/v1/workspaces/${workspaceId}/devices/${deviceId}/keys`,
    );
  },

  createDeviceKey(
    workspaceId: string,
    deviceId: string,
    input: CreateDeviceApiKeyInput,
  ): Promise<DeviceApiKeyCreated> {
    return requestJson<DeviceApiKeyCreated>(
      `/api/v1/workspaces/${workspaceId}/devices/${deviceId}/keys`,
      {
        method: "POST",
        body: JSON.stringify(input),
      },
    );
  },

  revokeDeviceKey(
    workspaceId: string,
    deviceId: string,
    keyId: string,
  ): Promise<DeviceApiKeyMetadata> {
    return requestJson<DeviceApiKeyMetadata>(
      `/api/v1/workspaces/${workspaceId}/devices/${deviceId}/keys/${keyId}`,
      {
        method: "DELETE",
      },
    );
  },

  getMcpCatalog(workspaceId: string): Promise<McpCatalogResponse> {
    return requestJson<McpCatalogResponse>(
      `/api/v1/workspaces/${workspaceId}/mcp/catalog`,
    );
  },

  async listMcpTokens(workspaceId: string): Promise<McpAccessTokenMetadata[]> {
    const res = await requestJson<{ tokens: McpAccessTokenMetadata[] }>(
      `/api/v1/workspaces/${workspaceId}/mcp/tokens`,
    );
    return res.tokens;
  },

  createMcpToken(
    workspaceId: string,
    input: CreateMcpAccessTokenInput,
  ): Promise<McpAccessTokenCreated> {
    return requestJson<McpAccessTokenCreated>(
      `/api/v1/workspaces/${workspaceId}/mcp/tokens`,
      {
        method: "POST",
        body: JSON.stringify(input),
      },
    );
  },

  async revokeMcpToken(
    workspaceId: string,
    tokenId: string,
  ): Promise<McpAccessTokenMetadata> {
    const res = await requestJson<{ token: McpAccessTokenMetadata }>(
      `/api/v1/workspaces/${workspaceId}/mcp/tokens/${tokenId}`,
      {
        method: "DELETE",
      },
    );
    return res.token;
  },

  async getMcpWidgetHtml(
    workspaceId: string,
    widgetId: "fleet-status" | "device-card",
  ): Promise<string> {
    const url = `/api/v1/workspaces/${workspaceId}/mcp/widgets/${widgetId}/html`;
    let response = await fetch(url, {
      credentials: "include",
    });
    if (response.status === 401) {
      const refreshed = await refreshAuthSession();
      if (refreshed) {
        response = await fetch(url, {
          credentials: "include",
        });
      }
    }
    if (!response.ok) {
      const message = await parseErrorMessage(response);
      throw new ApiError(response.status, message);
    }
    return response.text();
  },

  previewCallMcpTool(
    workspaceId: string,
    name: string,
    args: Record<string, unknown> = {},
  ): Promise<{
    content: Array<{ type: "text"; text: string }>;
    structuredContent?: Record<string, unknown>;
    isError?: boolean;
  }> {
    return requestJson(
      `/api/v1/workspaces/${workspaceId}/mcp/preview/call-tool`,
      {
        method: "POST",
        body: JSON.stringify({ name, arguments: args }),
      },
    );
  },

  getMcpOAuthAuthorizeContext(
    query: URLSearchParams,
  ): Promise<McpOAuthAuthorizeContextResponse> {
    return requestJson<McpOAuthAuthorizeContextResponse>(
      `/api/v1/mcp/oauth/authorize-context?${query.toString()}`,
      {},
      false,
    );
  },

  approveMcpOAuth(
    input: McpOAuthApproveInput,
  ): Promise<McpOAuthApproveResponse> {
    return requestJson<McpOAuthApproveResponse>(`/api/v1/mcp/oauth/approve`, {
      method: "POST",
      body: JSON.stringify(input),
    });
  },
};
