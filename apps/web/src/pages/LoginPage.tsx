import { useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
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
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  useToast,
} from "@pulsegrid/design-system";
import { useAuth } from "../auth/AuthContext.js";
import { ApiError, pulseGridApi } from "../lib/api.js";
import { parseEnumParam, useUrlState } from "../lib/url-state.js";

const LOGIN_TABS = ["signin", "register"] as const;

const OAUTH_ERROR_MESSAGES: Record<string, string> = {
  google_cancelled: "Google sign-in was cancelled.",
  google_state_invalid:
    "Your Google sign-in session expired. Please try again.",
  google_unverified_email:
    "Your Google account email address must be verified to sign in.",
  google_account_conflict:
    "This email is already linked to a different Google account.",
  google_not_configured: "Google sign-in is not enabled on this server.",
  google_auth_failed: "Unable to complete Google sign-in. Please try again.",
};

export function LoginPage() {
  const navigate = useNavigate();
  const { notify } = useToast();
  const { login, register, launchDemo } = useAuth();

  const { searchParams, updateParams } = useUrlState();
  const mode = parseEnumParam(searchParams.get("tab"), LOGIN_TABS, "signin");
  const rawNext = searchParams.get("next");
  const postLoginTarget =
    rawNext && rawNext.startsWith("/") && !rawNext.startsWith("//")
      ? rawNext
      : "/";
  const setMode = (next: string) => {
    const valid = parseEnumParam(next, LOGIN_TABS, "signin");
    updateParams(
      { tab: valid === "signin" ? null : valid },
      { replace: false },
    );
  };
  const [submitting, setSubmitting] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);
  const oauthErrorCode = searchParams.get("error");
  const oauthErrorMessage = oauthErrorCode
    ? (OAUTH_ERROR_MESSAGES[oauthErrorCode] ??
      OAUTH_ERROR_MESSAGES.google_auth_failed)
    : null;
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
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

  const displayedError = errorMessage ?? oauthErrorMessage;
  const googleAuthHref =
    postLoginTarget === "/"
      ? "/api/v1/auth/google"
      : `/api/v1/auth/google?next=${encodeURIComponent(postLoginTarget)}`;

  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");

  const [regName, setRegName] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regPassword, setRegPassword] = useState("");
  const [regWorkspace, setRegWorkspace] = useState("");

  const handleLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);
    setSubmitting(true);
    try {
      await login({ email: loginEmail, password: loginPassword });
      notify({
        tone: "ok",
        title: "Signed in",
        description: "HttpOnly session cookies are active.",
      });
      navigate(postLoginTarget);
    } catch (err) {
      setErrorMessage(
        err instanceof ApiError ? err.message : "Unable to sign in right now.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegister = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);
    setSubmitting(true);
    try {
      await register({
        name: regName,
        email: regEmail,
        password: regPassword,
        ...(regWorkspace.trim() ? { workspaceName: regWorkspace.trim() } : {}),
      });
      notify({
        tone: "ok",
        title: "Account created",
        description: "Your workspace is ready.",
      });
      navigate(postLoginTarget);
    } catch (err) {
      setErrorMessage(
        err instanceof ApiError
          ? err.message
          : "Unable to create account right now.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleLaunchDemo = async () => {
    setErrorMessage(null);
    setDemoLoading(true);
    try {
      await launchDemo();
      notify({
        tone: "ok",
        title: "Demo Workspace launched",
        description: "Loaded pre-seeded Homelab Demo Fleet.",
      });
      navigate(postLoginTarget);
    } catch (err) {
      setErrorMessage(
        err instanceof ApiError
          ? err.message
          : "Could not reach the PulseGrid API to launch demo mode.",
      );
    } finally {
      setDemoLoading(false);
    }
  };

  return (
    <div className="auth-layout">
      <Card variant="elevated">
        <CardHeader
          action={
            <Badge tone="accent" dot>
              Instant Explore
            </Badge>
          }
        >
          <CardTitle>Try PulseGrid in One Click</CardTitle>
          <CardDescription>
            Launch the pre-seeded Homelab Demo Fleet with realistic devices,
            historical telemetry, alert rules, and sample incidents — no
            registration required.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button
            variant="primary"
            size="lg"
            onClick={handleLaunchDemo}
            disabled={demoLoading || submitting}
          >
            {demoLoading
              ? "Launching Demo Workspace..."
              : "Launch Demo Workspace"}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Workspace Account</CardTitle>
          <CardDescription>
            Authenticate with HttpOnly, SameSite session and rotating refresh
            cookies.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {displayedError ? (
            <div className="auth-alert">
              <Alert
                tone="error"
                title="Authentication error"
                description={displayedError}
              />
            </div>
          ) : null}

          {googleEnabled ? (
            <div className="auth-sso">
              <a
                href={googleAuthHref}
                className="pg-btn pg-btn--secondary pg-btn--md auth-google-btn"
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                  fill="currentColor"
                >
                  <path d="M21.35 11.1h-9.18v2.92h5.27c-.23 1.48-1.74 4.35-5.27 4.35-3.17 0-5.76-2.62-5.76-5.87s2.59-5.87 5.76-5.87c1.81 0 3.02.77 3.71 1.43l2.53-2.44C16.79 4.1 14.68 3.2 12.17 3.2 7.21 3.2 3.2 7.21 3.2 12.17s4.01 8.97 8.97 8.97c5.18 0 8.62-3.64 8.62-8.77 0-.59-.06-1.04-.14-1.27Z" />
                </svg>
                Continue with Google
              </a>
              <div className="auth-divider" role="separator">
                <span>or continue with email</span>
              </div>
            </div>
          ) : null}

          <Tabs
            value={mode}
            onValueChange={(next) => {
              setMode(next);
              setErrorMessage(null);
            }}
          >
            <TabsList aria-label="Authentication mode">
              <TabsTrigger value="signin">Sign In</TabsTrigger>
              <TabsTrigger value="register">Create Account</TabsTrigger>
            </TabsList>

            <TabsContent value="signin">
              <form className="auth-form" onSubmit={handleLogin}>
                <Input
                  label="Email"
                  type="email"
                  autoComplete="email"
                  placeholder="operator@homelab.local"
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  required
                />
                <Input
                  label="Password"
                  type="password"
                  autoComplete="current-password"
                  placeholder="••••••••"
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  required
                />
                <Button
                  type="submit"
                  variant="primary"
                  disabled={submitting || demoLoading}
                >
                  {submitting ? "Signing in..." : "Sign In"}
                </Button>
              </form>
            </TabsContent>

            <TabsContent value="register">
              <form className="auth-form" onSubmit={handleRegister}>
                <Input
                  label="Your Name"
                  type="text"
                  autoComplete="name"
                  placeholder="Alex Rivera"
                  value={regName}
                  onChange={(e) => setRegName(e.target.value)}
                  required
                />
                <Input
                  label="Email"
                  type="email"
                  autoComplete="email"
                  placeholder="alex@homelab.local"
                  value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value)}
                  required
                />
                <Input
                  label="Password"
                  type="password"
                  autoComplete="new-password"
                  hint="Minimum 8 characters"
                  placeholder="At least 8 characters"
                  value={regPassword}
                  onChange={(e) => setRegPassword(e.target.value)}
                  required
                  minLength={8}
                />
                <Input
                  label="Workspace Name (optional)"
                  type="text"
                  placeholder="Main Homelab"
                  value={regWorkspace}
                  onChange={(e) => setRegWorkspace(e.target.value)}
                />
                <Button
                  type="submit"
                  variant="primary"
                  disabled={submitting || demoLoading}
                >
                  {submitting ? "Creating account..." : "Create Account"}
                </Button>
              </form>
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>
    </div>
  );
}
