import type {
  AuthSessionResponse,
  CreateDeviceApiKeyInput,
  DeviceApiKeyCreated,
  DeviceApiKeyMetadata,
  DeviceDetail,
  LoginInput,
  RegisterInput,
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
    !path.startsWith("/api/v1/auth/")
  ) {
    const refreshResponse = await fetch("/api/v1/auth/refresh", {
      method: "POST",
      credentials: "include",
    });
    if (refreshResponse.ok) {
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

export const pulseGridApi = {
  getSession(): Promise<AuthSessionResponse> {
    return requestJson<AuthSessionResponse>("/api/v1/auth/me", {}, false);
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
};
