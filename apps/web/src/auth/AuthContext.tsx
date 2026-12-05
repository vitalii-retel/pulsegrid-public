import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type {
  AuthSessionResponse,
  AuthUser,
  LoginInput,
  RegisterInput,
  WorkspaceSummary,
} from "@pulsegrid/shared";
import { pulseGridApi } from "../lib/api.js";

export type AuthStatus = "loading" | "authenticated" | "anonymous";

export interface AuthContextValue {
  status: AuthStatus;
  user: AuthUser | null;
  workspaces: WorkspaceSummary[];
  activeWorkspace: WorkspaceSummary | null;
  setActiveWorkspaceId: (workspaceId: string) => void;
  login: (input: LoginInput) => Promise<AuthSessionResponse>;
  register: (input: RegisterInput) => Promise<AuthSessionResponse>;
  launchDemo: () => Promise<AuthSessionResponse>;
  logout: () => Promise<void>;
  refreshSession: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export interface AuthProviderProps {
  children: ReactNode;
  skipInitialFetch?: boolean;
}

export function AuthProvider({
  children,
  skipInitialFetch = false,
}: AuthProviderProps) {
  const [status, setStatus] = useState<AuthStatus>("anonymous");
  const [user, setUser] = useState<AuthUser | null>(null);
  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([]);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string | null>(
    null,
  );
  const [hasChecked, setHasChecked] = useState(skipInitialFetch);

  const applySession = useCallback((session: AuthSessionResponse) => {
    setUser(session.user);
    setWorkspaces(session.workspaces);
    setActiveWorkspaceId((prev) => {
      if (prev && session.workspaces.some((w) => w.id === prev)) {
        return prev;
      }
      return session.activeWorkspaceId ?? session.workspaces[0]?.id ?? null;
    });
    setStatus("authenticated");
    setHasChecked(true);
  }, []);

  const clearSession = useCallback(() => {
    setUser(null);
    setWorkspaces([]);
    setActiveWorkspaceId(null);
    setStatus("anonymous");
    setHasChecked(true);
  }, []);

  const refreshSession = useCallback(async () => {
    try {
      const session = await pulseGridApi.getSession();
      applySession(session);
    } catch {
      clearSession();
    }
  }, [applySession, clearSession]);

  useEffect(() => {
    if (hasChecked) {
      return;
    }
    let cancelled = false;
    pulseGridApi
      .getSession()
      .then((session) => {
        if (!cancelled) {
          applySession(session);
        }
      })
      .catch(() => {
        if (!cancelled) {
          clearSession();
        }
      });
    return () => {
      cancelled = true;
    };
  }, [applySession, clearSession, hasChecked]);

  const login = useCallback(
    async (input: LoginInput) => {
      const session = await pulseGridApi.login(input);
      applySession(session);
      return session;
    },
    [applySession],
  );

  const register = useCallback(
    async (input: RegisterInput) => {
      const session = await pulseGridApi.register(input);
      applySession(session);
      return session;
    },
    [applySession],
  );

  const launchDemo = useCallback(async () => {
    const session = await pulseGridApi.launchDemo();
    applySession(session);
    return session;
  }, [applySession]);

  const logout = useCallback(async () => {
    try {
      await pulseGridApi.logout();
    } finally {
      clearSession();
    }
  }, [clearSession]);

  const activeWorkspace = useMemo(
    () => workspaces.find((w) => w.id === activeWorkspaceId) ?? null,
    [workspaces, activeWorkspaceId],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      user,
      workspaces,
      activeWorkspace,
      setActiveWorkspaceId,
      login,
      register,
      launchDemo,
      logout,
      refreshSession,
    }),
    [
      status,
      user,
      workspaces,
      activeWorkspace,
      login,
      register,
      launchDemo,
      logout,
      refreshSession,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside <AuthProvider>");
  }
  return ctx;
}
