import { useEffect, useMemo, useState, type FormEvent } from "react";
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
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  useToast,
} from "@pulsegrid/design-system";
import {
  hasMinimumWorkspaceRole,
  type DeviceDetail,
  type McpAccessTokenMetadata,
  type McpCatalogResponse,
  type WorkspaceRole,
} from "@pulsegrid/shared";
import { useAuth } from "../auth/AuthContext.js";
import { McpWidgetPreview } from "../components/McpWidgetPreview.js";
import { ApiError, pulseGridApi } from "../lib/api.js";

const EXPIRY_OPTIONS = [
  { value: "7", label: "7 days" },
  { value: "30", label: "30 days (Recommended)" },
  { value: "90", label: "90 days" },
  { value: "365", label: "365 days" },
];

async function copyText(value: string): Promise<boolean> {
  if (
    typeof navigator !== "undefined" &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === "function"
  ) {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      // Fallback below
    }
  }
  if (typeof document === "undefined") return false;
  const textarea = document.createElement("textarea");
  textarea.value = value;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    document.body.removeChild(textarea);
  }
}

function formatDate(iso: string | null): string {
  if (!iso) return "Never";
  return new Date(iso).toLocaleString();
}

export function McpSetupPage() {
  const { status, activeWorkspace } = useAuth();
  const { notify } = useToast();

  const [catalog, setCatalog] = useState<McpCatalogResponse | null>(null);
  const [tokens, setTokens] = useState<McpAccessTokenMetadata[]>([]);
  const [devices, setDevices] = useState<DeviceDetail[]>([]);
  const [loadedWorkspaceId, setLoadedWorkspaceId] = useState<string | null>(
    null,
  );
  const [loadedAtMs, setLoadedAtMs] = useState<number>(0);
  const [error, setError] = useState<string | null>(null);

  // Token creation form
  const [tokenName, setTokenName] = useState<string>("");
  const [roleScope, setRoleScope] = useState<WorkspaceRole>("VIEWER");
  const [expiresInDays, setExpiresInDays] = useState<string>("30");
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [createdToken, setCreatedToken] = useState<{
    id: string;
    plaintext: string;
  } | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const workspaceId = activeWorkspace?.id ?? null;
  const userRole: WorkspaceRole = activeWorkspace?.role ?? "VIEWER";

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

  const effectiveRoleScope: WorkspaceRole = hasMinimumWorkspaceRole(
    userRole,
    roleScope,
  )
    ? roleScope
    : userRole;

  const loading = workspaceId !== null && loadedWorkspaceId !== workspaceId && error === null;

  useEffect(() => {
    if (status !== "authenticated" || !workspaceId) return;
    let cancelled = false;

    void Promise.all([
      pulseGridApi.getMcpCatalog(workspaceId),
      pulseGridApi.listMcpTokens(workspaceId),
      pulseGridApi.listDevices(workspaceId),
    ])
      .then(([cat, tokList, devList]) => {
        if (cancelled) return;
        setCatalog(cat);
        setTokens(tokList);
        setDevices(devList);
        setLoadedAtMs(Date.now());
        setLoadedWorkspaceId(workspaceId);
        setError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(
          err instanceof Error
            ? err.message
            : "Failed to load MCP configuration.",
        );
      });

    return () => {
      cancelled = true;
    };
  }, [status, workspaceId]);

  if (status === "loading") {
    return (
      <div className="page-stack">
        <Card>
          <CardContent>
            <p className="hero-subtitle">Loading session…</p>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (status !== "authenticated" || !activeWorkspace) {
    return (
      <div className="page-stack">
        <Card>
          <CardContent>
            <Alert
              tone="info"
              title="Sign in required"
              description="Sign in or launch the Demo Workspace to create scoped MCP tokens, inspect tools, and test MCP App widgets."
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

  const isLocalDev =
    typeof window !== "undefined" &&
    (window.location.hostname === "localhost" ||
      window.location.hostname === "127.0.0.1");
  const endpointUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/mcp`
      : "http://localhost:3001/mcp";
  const primaryEndpoint = isLocalDev ? "http://localhost:3001/mcp" : endpointUrl;
  const displayToken = createdToken?.plaintext ?? "<YOUR_PG_MCP_TOKEN>";

  const mcpJsonConfig = JSON.stringify(
    {
      mcpServers: {
        pulsegrid: {
          serverUrl: primaryEndpoint,
          url: primaryEndpoint,
          headers: {
            Authorization: `Bearer ${displayToken}`,
          },
        },
      },
    },
    null,
    2,
  );

  const claudeCodeCommand = `claude mcp add --transport http pulsegrid ${primaryEndpoint} --header "Authorization: Bearer ${displayToken}"`;
  const inspectorCommand = `npx @modelcontextprotocol/inspector`;
  const curlCommand = `curl -sS -X POST ${endpointUrl} \\\n  -H "Content-Type: application/json" \\\n  -H "Accept: application/json, text/event-stream" \\\n  -H "Authorization: Bearer ${displayToken}" \\\n  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'`;

  const handleCopy = async (key: string, text: string, label: string) => {
    const ok = await copyText(text);
    if (ok) {
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 2000);
      notify({
        tone: "ok",
        title: `${label} copied`,
        description: "Copied to clipboard.",
      });
    } else {
      notify({
        tone: "error",
        title: "Copy failed",
        description: "Copy the snippet manually.",
      });
    }
  };

  const handleCreateToken = async (event: FormEvent) => {
    event.preventDefault();
    if (!workspaceId || !tokenName.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      const created = await pulseGridApi.createMcpToken(workspaceId, {
        name: tokenName.trim(),
        roleScope: effectiveRoleScope,
        expiresInDays: Number(expiresInDays),
      });
      setCreatedToken({
        id: created.token.id,
        plaintext: created.plaintextToken,
      });
      setTokenName("");
      setTokens((prev) => [created.token, ...prev]);
      notify({
        tone: "ok",
        title: "MCP access token created",
        description: `Scoped to ${created.token.roleScope} in ${activeWorkspace.name}. Copy it now.`,
      });
    } catch (err) {
      const message =
        err instanceof ApiError
          ? err.message
          : "Failed to create MCP access token.";
      setError(message);
      notify({ tone: "error", title: "Token creation failed", description: message });
    } finally {
      setSubmitting(false);
    }
  };

  const handleRevokeToken = async (token: McpAccessTokenMetadata) => {
    if (!workspaceId) return;
    setRevokingId(token.id);
    try {
      const updated = await pulseGridApi.revokeMcpToken(workspaceId, token.id);
      setTokens((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
      setCreatedToken((prev) => (prev?.id === token.id ? null : prev));
      notify({
        tone: "info",
        title: "MCP token revoked",
        description: `Token '${token.name}' (${token.tokenPrefix}…) can no longer access /mcp.`,
      });
    } catch (err) {
      notify({
        tone: "error",
        title: "Revocation failed",
        description:
          err instanceof Error ? err.message : "Unable to revoke MCP token.",
      });
    } finally {
      setRevokingId(null);
    }
  };

  return (
    <div className="page-stack">
      <section className="page-header">
        <div>
          <div className="specimen-row">
            <h1 className="hero-title">MCP Server &amp; AI Agents</h1>
            <Badge tone="accent" size="sm">
              Streamable HTTP
            </Badge>
            <Badge tone="ok" size="sm">
              MCP Apps (SEP-1865)
            </Badge>
          </div>
          <p className="hero-subtitle">
            Connect AI agents headlessly to{" "}
            <span className="pg-mono">/mcp</span> with workspace-scoped
            Personal Access Tokens, identical RBAC enforcement,{" "}
            <span className="pg-mono">channel=mcp</span> audit logging, and live
            SSE console sync.
          </p>
        </div>
        <div className="specimen-row">
          <Badge tone="neutral" size="sm">
            Workspace: {activeWorkspace.name}
          </Badge>
          <Badge tone="accent" size="sm">
            Role: {userRole}
          </Badge>
        </div>
      </section>

      {error ? (
        <Alert tone="error" title="MCP configuration error" description={error} />
      ) : null}

      <Alert
        tone="info"
        title="Testing locally without exposing PulseGrid to the internet"
        description="Local MCP clients (Antigravity, Claude Code, Cursor, VS Code) and the official MCP Inspector connect directly to http://localhost:3001/mcp. You can also test both interactive MCP App widgets right below in the Live Sandbox without leaving your browser."
      />

      {/* Section 1: Scoped MCP Access Tokens + Connection Snippets */}
      <div className="mcp-top-grid">
        <Card>
          <CardHeader>
            <CardTitle>Scoped MCP Access Tokens</CardTitle>
            <CardDescription>
              Tokens are stored as SHA-256 hashes, capped to at most your live
              workspace role (<span className="pg-mono">{userRole}</span>), and
              expire automatically.
            </CardDescription>
          </CardHeader>
          <CardContent className="mcp-stack">
            {createdToken ? (
              <Alert
                tone="warn"
                title="Copy this MCP token now — it will never be shown again"
                description={createdToken.plaintext}
                action={
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      void handleCopy(
                        "created-token",
                        createdToken.plaintext,
                        "MCP token",
                      )
                    }
                  >
                    {copiedKey === "created-token" ? "Copied!" : "Copy Token"}
                  </Button>
                }
              />
            ) : null}

            <form className="mcp-token-form" onSubmit={handleCreateToken}>
              <Input
                label="Token name"
                placeholder="e.g. Antigravity Local Agent"
                value={tokenName}
                onChange={(e) => setTokenName(e.target.value)}
                required
                maxLength={80}
              />
              <div className="mcp-token-form__row">
                <Select
                  label="Role scope (least privilege)"
                  options={allowedRoleOptions}
                  value={effectiveRoleScope}
                  onChange={(e) =>
                    setRoleScope(e.target.value as WorkspaceRole)
                  }
                />
                <Select
                  label="Expiration"
                  options={EXPIRY_OPTIONS}
                  value={expiresInDays}
                  onChange={(e) => setExpiresInDays(e.target.value)}
                />
              </div>
              <div>
                <Button type="submit" disabled={submitting || !tokenName.trim()}>
                  {submitting ? "Generating Token…" : "Generate MCP Token"}
                </Button>
              </div>
            </form>

            <div className="mcp-token-list" aria-label="Issued MCP tokens">
              {loading ? (
                <p className="hero-subtitle">Loading tokens…</p>
              ) : tokens.length === 0 ? (
                <p className="hero-subtitle">
                  No MCP tokens issued in this workspace yet. Generate one above
                  to connect an AI client.
                </p>
              ) : (
                tokens.map((tok) => {
                  const isRevoked = tok.revokedAt !== null;
                  const isExpired =
                    !isRevoked &&
                    loadedAtMs > 0 &&
                    tok.expiresAt !== null &&
                    Date.parse(tok.expiresAt) <= loadedAtMs;
                  return (
                    <div key={tok.id} className="mcp-token-row">
                      <div className="mcp-token-row__info">
                        <div className="specimen-row">
                          <strong>{tok.name}</strong>
                          <Badge
                            tone={
                              tok.roleScope === "VIEWER"
                                ? "neutral"
                                : tok.roleScope === "OPERATOR"
                                  ? "accent"
                                  : "warn"
                            }
                            size="sm"
                          >
                            {tok.roleScope}
                          </Badge>
                          {isRevoked ? (
                            <Badge tone="error" size="sm">
                              Revoked
                            </Badge>
                          ) : isExpired ? (
                            <Badge tone="warn" size="sm">
                              Expired
                            </Badge>
                          ) : (
                            <Badge tone="ok" size="sm">
                              Active
                            </Badge>
                          )}
                        </div>
                        <div className="mcp-token-row__meta pg-mono">
                          <span>{tok.tokenPrefix}…</span>
                          <span>Expires: {formatDate(tok.expiresAt)}</span>
                          <span>Last used: {formatDate(tok.lastUsedAt)}</span>
                        </div>
                      </div>
                      {!isRevoked ? (
                        <Button
                          size="sm"
                          variant="danger"
                          disabled={revokingId === tok.id}
                          onClick={() => void handleRevokeToken(tok)}
                        >
                          {revokingId === tok.id ? "Revoking…" : "Revoke"}
                        </Button>
                      ) : null}
                    </div>
                  );
                })
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Connect an MCP Client</CardTitle>
            <CardDescription>
              Endpoint:{" "}
              <span className="pg-mono mcp-wrap-token">{primaryEndpoint}</span>
              {isLocalDev ? (
                <>
                  {" "}
                  (also proxied at{" "}
                  <span className="pg-mono mcp-wrap-token">{endpointUrl}</span>)
                </>
              ) : (
                <> · Supports OAuth 2.1 (ChatGPT, Claude.ai) &amp; Bearer PATs</>
              )}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Tabs defaultValue="oauth">
              <TabsList aria-label="MCP client setup guides">
                <TabsTrigger value="oauth">ChatGPT / Claude.ai</TabsTrigger>
                <TabsTrigger value="json">Antigravity / Cursor</TabsTrigger>
                <TabsTrigger value="claude">Claude Code</TabsTrigger>
                <TabsTrigger value="inspector">Inspector</TabsTrigger>
                <TabsTrigger value="curl">curl</TabsTrigger>
              </TabsList>

              <TabsContent value="oauth">
                <div className="mcp-snippet-box">
                  <div className="mcp-snippet-header">
                    <span className="pg-mono">Remote MCP Server URL (OAuth 2.1 + PKCE)</span>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        void handleCopy("snippet-oauth", endpointUrl, "MCP URL")
                      }
                    >
                      {copiedKey === "snippet-oauth" ? "Copied!" : "Copy URL"}
                    </Button>
                  </div>
                  <pre className="mcp-code-block">{endpointUrl}</pre>
                  <p className="hero-subtitle">
                    Paste this URL into <strong>ChatGPT</strong> or{" "}
                    <strong>Claude.ai</strong> custom MCP connectors with{" "}
                    <strong>OAuth</strong> authentication. PulseGrid automatically
                    advertises{" "}
                    <span className="pg-mono">
                      /.well-known/oauth-protected-resource
                    </span>{" "}
                    and prompts you to approve workspace &amp; role scope.
                  </p>
                </div>
              </TabsContent>

              <TabsContent value="json">
                <div className="mcp-snippet-box">
                  <div className="mcp-snippet-header">
                    <span className="pg-mono">mcp_config.json</span>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        void handleCopy("snippet-json", mcpJsonConfig, "Config JSON")
                      }
                    >
                      {copiedKey === "snippet-json" ? "Copied!" : "Copy JSON"}
                    </Button>
                  </div>
                  <pre className="mcp-code-block">{mcpJsonConfig}</pre>
                </div>
              </TabsContent>

              <TabsContent value="claude">
                <div className="mcp-snippet-box">
                  <div className="mcp-snippet-header">
                    <span className="pg-mono">Claude Code CLI</span>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        void handleCopy(
                          "snippet-claude",
                          claudeCodeCommand,
                          "CLI command",
                        )
                      }
                    >
                      {copiedKey === "snippet-claude"
                        ? "Copied!"
                        : "Copy Command"}
                    </Button>
                  </div>
                  <pre className="mcp-code-block">{claudeCodeCommand}</pre>
                </div>
              </TabsContent>

              <TabsContent value="inspector">
                <div className="mcp-snippet-box">
                  <div className="mcp-snippet-header">
                    <span className="pg-mono">Local Interactive Inspector</span>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        void handleCopy(
                          "snippet-inspector",
                          inspectorCommand,
                          "Inspector command",
                        )
                      }
                    >
                      {copiedKey === "snippet-inspector"
                        ? "Copied!"
                        : "Copy Command"}
                    </Button>
                  </div>
                  <pre className="mcp-code-block">{inspectorCommand}</pre>
                  <p className="hero-subtitle">
                    In MCP Inspector, choose <strong>Streamable HTTP</strong>,
                    enter <span className="pg-mono">{primaryEndpoint}</span>,
                    and add header{" "}
                    <span className="pg-mono">
                      Authorization: Bearer {displayToken}
                    </span>{" "}
                    (or connect via OAuth 2.1).
                  </p>
                </div>
              </TabsContent>

              <TabsContent value="curl">
                <div className="mcp-snippet-box">
                  <div className="mcp-snippet-header">
                    <span className="pg-mono">Streamable HTTP smoke test</span>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        void handleCopy("snippet-curl", curlCommand, "curl command")
                      }
                    >
                      {copiedKey === "snippet-curl" ? "Copied!" : "Copy curl"}
                    </Button>
                  </div>
                  <pre className="mcp-code-block">{curlCommand}</pre>
                </div>
              </TabsContent>
            </Tabs>
          </CardContent>
        </Card>
      </div>

      {/* Section 2: Live Interactive MCP App Widget Preview */}
      <McpWidgetPreview workspaceId={activeWorkspace.id} devices={devices} />

      {/* Section 3: Live MCP Capability Catalog */}
      {catalog ? (
        <Card>
          <CardHeader>
            <CardTitle>
              Live MCP Capability Catalog ({catalog.tools.length} Tools ·{" "}
              {catalog.resources.length} Resources · {catalog.prompts.length}{" "}
              Prompts)
            </CardTitle>
            <CardDescription>
              Every tool enforces identical workspace RBAC and emits live SSE
              events to open consoles.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Tabs defaultValue="tools">
              <TabsList aria-label="MCP capability categories">
                <TabsTrigger value="tools">
                  Tools ({catalog.tools.length})
                </TabsTrigger>
                <TabsTrigger value="resources">
                  Resources ({catalog.resources.length})
                </TabsTrigger>
                <TabsTrigger value="prompts">
                  Prompts ({catalog.prompts.length})
                </TabsTrigger>
              </TabsList>

              <TabsContent value="tools">
                <div className="mcp-catalog-grid">
                  {catalog.tools.map((tool) => (
                    <div key={tool.name} className="mcp-catalog-item">
                      <div className="specimen-row">
                        <span className="pg-mono mcp-catalog-name">
                          {tool.name}
                        </span>
                        <Badge
                          tone={tool.requiredRole === "VIEWER" ? "neutral" : "warn"}
                          size="sm"
                        >
                          {tool.requiredRole}
                        </Badge>
                        {tool.uiResourceUri ? (
                          <Badge tone="accent" size="sm">
                            MCP App UI
                          </Badge>
                        ) : null}
                      </div>
                      <p className="mcp-catalog-desc">{tool.description}</p>
                    </div>
                  ))}
                </div>
              </TabsContent>

              <TabsContent value="resources">
                <div className="mcp-catalog-grid">
                  {catalog.resources.map((res) => (
                    <div key={res.uri} className="mcp-catalog-item">
                      <div className="specimen-row">
                        <span className="pg-mono mcp-catalog-name">
                          {res.uri}
                        </span>
                        <Badge tone="neutral" size="sm">
                          {res.mimeType}
                        </Badge>
                      </div>
                      <p className="mcp-catalog-desc">{res.description}</p>
                    </div>
                  ))}
                </div>
              </TabsContent>

              <TabsContent value="prompts">
                <div className="mcp-catalog-grid">
                  {catalog.prompts.map((prompt) => (
                    <div key={prompt.name} className="mcp-catalog-item">
                      <div className="specimen-row">
                        <span className="pg-mono mcp-catalog-name">
                          {prompt.name}
                        </span>
                        <Badge tone="accent" size="sm">
                          Prompt
                        </Badge>
                      </div>
                      <p className="mcp-catalog-desc">{prompt.description}</p>
                    </div>
                  ))}
                </div>
              </TabsContent>
            </Tabs>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
