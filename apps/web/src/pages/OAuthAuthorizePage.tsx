import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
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
  useToast,
} from "@pulsegrid/design-system";
import {
  hasMinimumWorkspaceRole,
  minWorkspaceRole,
  type McpOAuthAuthorizeContextResponse,
  type WorkspaceRole,
} from "@pulsegrid/shared";
import { useAuth } from "../auth/AuthContext.js";
import { ApiError, pulseGridApi } from "../lib/api.js";

export function OAuthAuthorizePage() {
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const { status, user, workspaces, activeWorkspace, launchDemo } = useAuth();
  const { notify } = useToast();

  const [context, setContext] =
    useState<McpOAuthAuthorizeContextResponse | null>(null);
  const [contextError, setContextError] = useState<string | null>(null);
  const [loadedQuery, setLoadedQuery] = useState<string | null>(null);

  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState<string>("");
  const [selectedRoleScope, setSelectedRoleScope] =
    useState<WorkspaceRole | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [googleEnabled, setGoogleEnabled] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void pulseGridApi
      .getAuthProviders()
      .then((providers) => {
        if (!cancelled) {
          setGoogleEnabled(Boolean(providers?.google));
        }
      })
      .catch(() => {
        if (!cancelled) {
          setGoogleEnabled(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const queryString = searchParams.toString();
  const loadingContext = loadedQuery !== queryString;

  useEffect(() => {
    let cancelled = false;

    void pulseGridApi
      .getMcpOAuthAuthorizeContext(new URLSearchParams(queryString))
      .then((res) => {
        if (cancelled) return;
        setContext(res);
        setContextError(null);
        setLoadedQuery(queryString);
      })
      .catch((err) => {
        if (cancelled) return;
        setContext(null);
        setContextError(
          err instanceof ApiError
            ? err.message
            : "Invalid OAuth authorization request.",
        );
        setLoadedQuery(queryString);
      });

    return () => {
      cancelled = true;
    };
  }, [queryString]);

  const effectiveWorkspace = useMemo(() => {
    if (selectedWorkspaceId) {
      const found = workspaces.find((w) => w.id === selectedWorkspaceId);
      if (found) return found;
    }
    return activeWorkspace ?? workspaces[0] ?? null;
  }, [selectedWorkspaceId, workspaces, activeWorkspace]);

  const userRole: WorkspaceRole = effectiveWorkspace?.role ?? "VIEWER";

  const allowedRoleOptions = useMemo(() => {
    const all: Array<{ value: WorkspaceRole; label: string }> = [
      { value: "VIEWER", label: "VIEWER — Read-only telemetry & fleet" },
      {
        value: "OPERATOR",
        label: "OPERATOR — Alerts, incidents, commands & simulator",
      },
      { value: "OWNER", label: "OWNER — Full workspace authority" },
    ];
    return all.filter((opt) => hasMinimumWorkspaceRole(userRole, opt.value));
  }, [userRole]);

  const defaultRoleScope: WorkspaceRole = context
    ? minWorkspaceRole(context.requestedRoleScope, userRole)
    : userRole;

  const effectiveRoleScope: WorkspaceRole =
    selectedRoleScope && hasMinimumWorkspaceRole(userRole, selectedRoleScope)
      ? selectedRoleScope
      : defaultRoleScope;

  const codeChallenge = searchParams.get("code_challenge") ?? "";
  const codeChallengeMethod = searchParams.get("code_challenge_method") ?? "";

  const handleLaunchDemo = async () => {
    setDemoLoading(true);
    setSubmitError(null);
    try {
      await launchDemo();
      notify({
        tone: "ok",
        title: "Demo Workspace active",
        description: "You can now approve MCP access to the Homelab Demo Fleet.",
      });
    } catch (err) {
      setSubmitError(
        err instanceof ApiError
          ? err.message
          : "Unable to launch Demo Workspace.",
      );
    } finally {
      setDemoLoading(false);
    }
  };

  const handleApprove = async (event: FormEvent) => {
    event.preventDefault();
    if (!context || !effectiveWorkspace) return;
    if (codeChallengeMethod !== "S256" || !codeChallenge) {
      setSubmitError("Missing valid PKCE S256 challenge.");
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    try {
      const result = await pulseGridApi.approveMcpOAuth({
        clientId: context.clientId,
        redirectUri: context.redirectUri,
        codeChallenge,
        codeChallengeMethod: "S256",
        workspaceId: effectiveWorkspace.id,
        roleScope: effectiveRoleScope,
        ...(context.state ? { state: context.state } : {}),
        ...(context.scope ? { scope: context.scope } : {}),
        ...(context.resource ? { resource: context.resource } : {}),
      });
      window.location.assign(result.redirectUrl);
    } catch (err) {
      setSubmitError(
        err instanceof ApiError
          ? err.message
          : "Failed to authorize MCP client.",
      );
      setSubmitting(false);
    }
  };

  const handleDeny = () => {
    if (!context) return;
    const redirect = new URL(context.redirectUri);
    redirect.searchParams.set("error", "access_denied");
    redirect.searchParams.set(
      "error_description",
      "The user denied MCP access.",
    );
    if (context.state) {
      redirect.searchParams.set("state", context.state);
    }
    redirect.searchParams.set("iss", context.issuer);
    window.location.assign(redirect.toString());
  };

  if (loadingContext || status === "loading") {
    return (
      <div className="auth-layout">
        <Card>
          <CardContent>
            <p className="hero-subtitle">Validating MCP OAuth request…</p>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (contextError || !context) {
    return (
      <div className="auth-layout">
        <Card>
          <CardHeader>
            <CardTitle>Invalid MCP Authorization Request</CardTitle>
            <CardDescription>
              The AI client sent an invalid or unregistered OAuth 2.1 request.
            </CardDescription>
          </CardHeader>
          <CardContent className="mcp-stack">
            <Alert
              tone="error"
              title="Cannot continue authorization"
              description={contextError ?? "Missing required OAuth parameters."}
            />
            <div>
              <Link to="/" className="pg-btn pg-btn--secondary pg-btn--md">
                Back to PulseGrid
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  const nextUrl = `${location.pathname}${location.search}`;
  const loginLink = `/login?next=${encodeURIComponent(nextUrl)}`;
  const googleAuthHref = `/api/v1/auth/google?next=${encodeURIComponent(nextUrl)}`;

  return (
    <div className="auth-layout">
      <Card variant="elevated">
        <CardHeader
          action={
            <Badge tone="accent" size="sm">
              OAuth 2.1 · PKCE
            </Badge>
          }
        >
          <CardTitle>Authorize {context.clientName}</CardTitle>
          <CardDescription>
            <span className="pg-mono">{context.clientName}</span> (redirecting
            to <span className="pg-mono">{context.redirectHost}</span>) is
            requesting access to your PulseGrid MCP server.
          </CardDescription>
        </CardHeader>
        <CardContent className="mcp-stack">
          {submitError ? (
            <Alert
              tone="error"
              title="Authorization failed"
              description={submitError}
            />
          ) : null}

          {status !== "authenticated" || !user || !effectiveWorkspace ? (
            <>
              <Alert
                tone="info"
                title="Sign in to approve MCP access"
                description="Sign in with your PulseGrid account or launch the Demo Workspace to grant this AI agent workspace-scoped access."
              />
              <div className="hero-actions">
                <Link to={loginLink} className="pg-btn pg-btn--primary pg-btn--md">
                  Sign In to PulseGrid
                </Link>
                {googleEnabled ? (
                  <a
                    href={googleAuthHref}
                    className="pg-btn pg-btn--secondary pg-btn--md"
                  >
                    Continue with Google
                  </a>
                ) : null}
                <Button
                  type="button"
                  variant="secondary"
                  disabled={demoLoading}
                  onClick={() => void handleLaunchDemo()}
                >
                  {demoLoading
                    ? "Launching Demo Workspace…"
                    : "Launch Demo Workspace"}
                </Button>
                <Button type="button" variant="ghost" onClick={handleDeny}>
                  Deny
                </Button>
              </div>
            </>
          ) : (
            <form className="mcp-stack" onSubmit={handleApprove}>
              <div className="specimen-row">
                <Badge tone="neutral" size="sm">
                  Signed in as {user.email}
                </Badge>
                <Badge tone="ok" size="sm">
                  Resource: /mcp
                </Badge>
              </div>

              {workspaces.length > 1 ? (
                <Select
                  label="Workspace"
                  options={workspaces.map((ws) => ({
                    value: ws.id,
                    label: `${ws.name} (${ws.role})`,
                  }))}
                  value={effectiveWorkspace.id}
                  onChange={(e) => setSelectedWorkspaceId(e.target.value)}
                />
              ) : (
                <Alert
                  tone="info"
                  title={`Workspace: ${effectiveWorkspace.name}`}
                  description={`Your live role in this workspace is ${effectiveWorkspace.role}. You can revoke OAuth tokens at any time from MCP / API settings.`}
                />
              )}

              <Select
                label="Permission scope (least privilege)"
                options={allowedRoleOptions}
                value={effectiveRoleScope}
                onChange={(e) =>
                  setSelectedRoleScope(e.target.value as WorkspaceRole)
                }
              />

              <div className="hero-actions">
                <Button type="submit" variant="primary" disabled={submitting}>
                  {submitting ? "Authorizing…" : "Approve Access"}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={submitting}
                  onClick={handleDeny}
                >
                  Deny
                </Button>
              </div>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
