import { useEffect, useState } from "react";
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
  RADIUS_TOKENS,
  SEMANTIC_TOKENS,
  SPACING_TOKENS,
  Select,
  Sparkline,
  StatusDot,
  TYPOGRAPHY_SPECIMENS,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  ThemeSwitch,
  useTheme,
  useToast,
} from "@pulsegrid/design-system";
import type { DeviceStatus } from "@pulsegrid/shared";
import { parseEnumParam, useUrlState } from "../lib/url-state.js";

const SHOWCASE_TABS = ["layers", "a11y", "mcp"] as const;

interface SpecimenDevice {
  id: string;
  name: string;
  kind: string;
  status: DeviceStatus;
  metricLabel: string;
  unit: string;
  tone: "ok" | "warn" | "accent";
  threshold?: number;
  series: number[];
}

function formatTrendDelta(series: readonly number[], unit: string): string {
  const first = series[0] ?? 0;
  const last = series[series.length - 1] ?? 0;
  const delta = last - first;
  const arrow = delta > 0 ? "↑" : delta < 0 ? "↓" : "→";
  const sign = delta > 0 ? "+" : "";
  return `${arrow} ${sign}${delta.toFixed(1)}${unit}`;
}

const INITIAL_DEVICES: SpecimenDevice[] = [
  {
    id: "pve-node-01",
    name: "proxmox-node-01",
    kind: "Proxmox VE · EU-1",
    status: "ONLINE",
    metricLabel: "CPU Package",
    unit: "°C",
    tone: "ok",
    series: [54.1, 55.2, 54.8, 56.4, 58.0, 57.3, 59.1, 58.6],
  },
  {
    id: "esp32-rack-04",
    name: "esp32-rack-env",
    kind: "ESP32-S3 · Rack B",
    status: "DEGRADED",
    metricLabel: "Exhaust Temp",
    unit: "°C",
    tone: "warn",
    threshold: 35,
    series: [28.4, 29.1, 30.2, 31.5, 32.8, 33.4, 34.1, 34.9],
  },
  {
    id: "edge-gw-02",
    name: "edge-gw-eu1",
    kind: "Ingress Gateway",
    status: "ONLINE",
    metricLabel: "P95 Latency",
    unit: "ms",
    tone: "accent",
    series: [12.4, 11.9, 13.1, 11.4, 10.8, 11.5, 11.2, 11.0],
  },
];

const METRIC_OPTIONS = [
  { value: "cpu_temp_c", label: "cpu_temp_c (°C)" },
  { value: "rack_humidity_pct", label: "rack_humidity_pct (%)" },
  { value: "ingress_rtt_ms", label: "ingress_rtt_ms (ms)" },
  { value: "battery_voltage_v", label: "battery_voltage_v (V)" },
] as const;

export function DesignSystemPage() {
  const { preference, resolvedTheme } = useTheme();
  const { notify } = useToast();
  const { searchParams, updateParams } = useUrlState();
  const activeTab = parseEnumParam(
    searchParams.get("tab"),
    SHOWCASE_TABS,
    "layers",
  );

  const [computedTokens, setComputedTokens] = useState<Record<string, string>>(
    {},
  );
  const [buttonLoading, setButtonLoading] = useState(false);
  const [deviceSlug, setDeviceSlug] = useState("esp32-lab-01");
  const [showInputError, setShowInputError] = useState(false);
  const [selectedMetric, setSelectedMetric] = useState("cpu_temp_c");
  const [devices, setDevices] = useState<SpecimenDevice[]>(INITIAL_DEVICES);
  const [scopedCustomTheme, setScopedCustomTheme] = useState(true);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const frame = window.requestAnimationFrame(() => {
      const styles = window.getComputedStyle(document.documentElement);
      const next: Record<string, string> = {};
      for (const token of SEMANTIC_TOKENS) {
        next[token.name] = styles.getPropertyValue(token.name).trim();
      }
      setComputedTokens(next);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [resolvedTheme]);

  const handleCopyToken = (tokenName: string) => {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(`var(${tokenName})`).catch(() => {});
    }
    notify({
      title: "Token copied",
      description: `var(${tokenName})`,
      tone: "info",
      durationMs: 2600,
    });
  };

  const handleSimulateTick = () => {
    setDevices((prev) =>
      prev.map((device, index) => {
        const last = device.series[device.series.length - 1] ?? 20;
        const delta = ((index + 1) * 0.7 - 1.1) * (device.series.length % 2 === 0 ? 1 : -1);
        const nextVal = Number(Math.max(1, last + delta).toFixed(1));
        return {
          ...device,
          series: [...device.series.slice(1), nextVal],
        };
      }),
    );
    notify({
      title: "Telemetry tick applied",
      description: "Sparklines updated with new sample readings.",
      tone: "ok",
      durationMs: 2500,
    });
  };

  return (
    <div className="page-stack">
      {/* Hero */}
      <Card variant="elevated">
        <CardContent>
          <div className="hero-card">
            <div className="hero-card__top">
              <div>
                <div className="hero-eyebrow">
                  <Badge tone="accent" dot>
                    Public Showcase
                  </Badge>
                  <Badge tone="neutral">
                    Preference: <span className="pg-mono">{preference}</span>
                  </Badge>
                  <Badge tone="ok">
                    Active Theme: <span className="pg-mono">{resolvedTheme}</span>
                  </Badge>
                </div>
                <h1 className="hero-title">PulseGrid Design System</h1>
                <p className="hero-subtitle">
                  Token-driven 3-layer CSS architecture (
                  <code>primitive → semantic → component</code>) powering both
                  the Web Console and embedded MCP chat widgets. Switch themes
                  live to inspect every token and primitive without component
                  code changes.
                </p>
              </div>
              <ThemeSwitch ariaLabel="Showcase color theme" />
            </div>

            <nav className="section-anchor-nav" aria-label="Showcase sections">
              <a href="#tokens">Semantic Tokens</a>
              <a href="#typography">Typography</a>
              <a href="#scale">Spacing &amp; Radii</a>
              <a href="#primitives">UI Primitives</a>
              <a href="#telemetry">Telemetry Cards</a>
              <a href="#extensibility">Theme Extensibility</a>
            </nav>
          </div>
        </CardContent>
      </Card>

      {/* 1. Semantic Color Tokens */}
      <section id="tokens" className="section-block" aria-labelledby="tokens-heading">
        <div className="section-header">
          <div>
            <h2 id="tokens-heading" className="section-title">
              Semantic Color Tokens
            </h2>
            <p className="section-desc">
              Components consume Layer 2/3 CSS custom properties exclusively.
              Click any swatch to copy its <code>var(--pg-*)</code> reference.
            </p>
          </div>
          <Badge tone="neutral">
            {SEMANTIC_TOKENS.length} semantic tokens
          </Badge>
        </div>

        <div className="swatch-grid">
          {SEMANTIC_TOKENS.map((token) => (
            <div key={token.name} className="swatch-card">
              <div
                className="swatch-preview"
                style={{ backgroundColor: `var(${token.name})` }}
                aria-hidden="true"
              />
              <div className="swatch-meta">
                <div className="swatch-head">
                  <span className="swatch-label">{token.label}</span>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => handleCopyToken(token.name)}
                    aria-label={`Copy ${token.name}`}
                  >
                    Copy
                  </Button>
                </div>
                <code className="swatch-token">{token.name}</code>
                <span className="swatch-computed">
                  {computedTokens[token.name] || "resolved via CSS"}
                </span>
                <span className="swatch-usage">{token.usage}</span>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 2. Typography */}
      <section id="typography" className="section-block" aria-labelledby="typography-heading">
        <div className="section-header">
          <div>
            <h2 id="typography-heading" className="section-title">
              Typography Scale
            </h2>
            <p className="section-desc">
              <code>Inter</code> for UI clarity paired with{" "}
              <code>JetBrains Mono</code> (tabular numerals) for telemetry
              readings, token names, and device IDs.
            </p>
          </div>
        </div>

        <Card>
          <CardContent>
            <div className="type-list">
              {TYPOGRAPHY_SPECIMENS.map((spec) => (
                <div key={spec.id} className="type-row">
                  <div className="type-row__meta">
                    <strong>{spec.label}</strong>
                    <span className="pg-mono">
                      {spec.token} · {spec.sizePx} · w{spec.weight}
                    </span>
                  </div>
                  <p
                    className={`type-row__sample${spec.mono ? " pg-mono" : ""}`}
                    style={{
                      fontSize:
                        spec.token === "--pg-font-mono"
                          ? "var(--pg-raw-text-sm)"
                          : `var(${spec.token})`,
                      fontWeight: spec.weight,
                    }}
                  >
                    {spec.sample}
                  </p>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </section>

      {/* 3. Spacing & Radii */}
      <section id="scale" className="section-block" aria-labelledby="scale-heading">
        <div className="section-header">
          <div>
            <h2 id="scale-heading" className="section-title">
              Spacing &amp; Border Radii
            </h2>
            <p className="section-desc">
              4px spatial rhythm and consistent container corner geometry.
            </p>
          </div>
        </div>

        <div className="grid-2">
          <Card>
            <CardHeader>
              <CardTitle>Spacing Scale</CardTitle>
              <CardDescription>Semantic spacing custom properties</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="scale-list">
                {SPACING_TOKENS.map((item) => (
                  <div key={item.token} className="scale-row">
                    <code className="pg-mono">{item.token}</code>
                    <span className="pg-mono">{item.value}</span>
                    <div
                      className="scale-bar"
                      style={{ width: `var(${item.token})` }}
                      aria-hidden="true"
                    />
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Radius Scale</CardTitle>
              <CardDescription>Shared across buttons, cards, badges</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="radius-grid">
                {RADIUS_TOKENS.map((item) => (
                  <div key={item.token} className="radius-item">
                    <div
                      className="radius-box"
                      style={{ borderRadius: `var(${item.token})` }}
                      aria-hidden="true"
                    />
                    <code className="pg-mono">{item.label}</code>
                    <span>{item.value}</span>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </div>
      </section>

      {/* 4. Interactive Primitives */}
      <section id="primitives" className="section-block" aria-labelledby="primitives-heading">
        <div className="section-header">
          <div>
            <h2 id="primitives-heading" className="section-title">
              Interactive UI Primitives
            </h2>
            <p className="section-desc">
              Keyboard-accessible controls with WCAG AA contrast and{" "}
              <code>prefers-reduced-motion</code> support.
            </p>
          </div>
        </div>

        <div className="grid-2">
          {/* Buttons */}
          <Card>
            <CardHeader>
              <CardTitle>Buttons</CardTitle>
              <CardDescription>Variants, sizes, loading &amp; disabled states</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="specimen-stack">
                <div className="specimen-row">
                  <Button variant="primary">Primary Action</Button>
                  <Button variant="secondary">Secondary</Button>
                  <Button variant="ghost">Ghost</Button>
                  <Button variant="danger">Revoke Key</Button>
                </div>
                <div className="specimen-row">
                  <Button variant="primary" size="sm">
                    Small
                  </Button>
                  <Button variant="primary" size="md">
                    Medium
                  </Button>
                  <Button variant="primary" size="lg">
                    Large
                  </Button>
                </div>
                <div className="specimen-row">
                  <Button
                    variant="secondary"
                    loading={buttonLoading}
                    onClick={() => setButtonLoading((prev) => !prev)}
                  >
                    {buttonLoading ? "Dispatching…" : "Toggle Loading"}
                  </Button>
                  <Button variant="secondary" disabled>
                    Disabled
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Badges & Status Indicators */}
          <Card>
            <CardHeader>
              <CardTitle>Badges &amp; Status Indicators</CardTitle>
              <CardDescription>Live device health &amp; alert severity cues</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="specimen-stack">
                <div className="specimen-row">
                  <Badge tone="neutral">Neutral</Badge>
                  <Badge tone="accent" dot>
                    Accent Active
                  </Badge>
                  <Badge tone="ok" dot>
                    Online
                  </Badge>
                  <Badge tone="warn" dot>
                    Degraded
                  </Badge>
                  <Badge tone="error" dot>
                    Critical
                  </Badge>
                </div>
                <div className="specimen-row">
                  <StatusDot status="ok" label="Healthy (pulse)" pulse />
                  <StatusDot status="warn" label="Threshold warn" pulse />
                  <StatusDot status="error" label="Incident open" />
                  <StatusDot status="accent" label="Command queued" />
                  <StatusDot status="offline" label="Offline" />
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Form Controls */}
          <Card>
            <CardHeader
              action={
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setShowInputError((prev) => !prev)}
                >
                  {showInputError ? "Clear Error" : "Simulate Error"}
                </Button>
              }
            >
              <CardTitle>Inputs &amp; Select</CardTitle>
              <CardDescription>Accessible labels, hints, and error associations</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="specimen-stack">
                <Input
                  label="Device Slug"
                  value={deviceSlug}
                  onChange={(e) => setDeviceSlug(e.target.value)}
                  prefixNode="pg/"
                  suffixNode="edge"
                  hint="Lowercase letters, digits, and hyphens."
                  error={
                    showInputError
                      ? "Slug must match ^[a-z0-9-]+$ without spaces."
                      : undefined
                  }
                />
                <Select
                  label="Alert Rule Metric"
                  value={selectedMetric}
                  onChange={(e) => setSelectedMetric(e.target.value)}
                  options={METRIC_OPTIONS}
                  hint={`Selected metric: ${selectedMetric}`}
                />
              </div>
            </CardContent>
          </Card>

          {/* Alerts & Toasts */}
          <Card>
            <CardHeader>
              <CardTitle>Alerts &amp; Toast Notifications</CardTitle>
              <CardDescription>Inline callouts and live-region toast feedback</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="specimen-stack">
                <Alert
                  tone="ok"
                  title="Ingestion pipeline healthy"
                  description="All 12 edge nodes reported within the last 15 seconds."
                />
                <Alert
                  tone="warn"
                  title="Thermal threshold approaching"
                  description="esp32-rack-env is at 34.9°C (warn rule: > 35.0°C)."
                />
                <div className="specimen-row">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      notify({
                        title: "Command queued",
                        description: "reboot dispatched to edge-gw-eu1",
                        tone: "info",
                      })
                    }
                  >
                    Info Toast
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      notify({
                        title: "Incident resolved",
                        description: "Audit trail entry recorded.",
                        tone: "ok",
                      })
                    }
                  >
                    OK Toast
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      notify({
                        title: "Signal degraded",
                        description: "RSSI dropped below -82 dBm.",
                        tone: "warn",
                      })
                    }
                  >
                    Warn Toast
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      notify({
                        title: "Command failed",
                        description: "Device did not acknowledge in time.",
                        tone: "error",
                      })
                    }
                  >
                    Error Toast
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Accessible Tabs Specimen */}
        <Card>
          <CardHeader>
            <CardTitle>WAI-ARIA Tabs</CardTitle>
            <CardDescription>
              Try Left/Right Arrow, Home, and End keys while focused on a tab.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Tabs
              value={activeTab}
              onValueChange={(next) => {
                const valid = parseEnumParam(next, SHOWCASE_TABS, "layers");
                updateParams(
                  { tab: valid === "layers" ? null : valid },
                  { replace: false },
                );
              }}
            >
              <TabsList aria-label="Design system architecture notes">
                <TabsTrigger value="layers">3-Layer Tokens</TabsTrigger>
                <TabsTrigger value="a11y">Accessibility</TabsTrigger>
                <TabsTrigger value="mcp">MCP Widget Parity</TabsTrigger>
              </TabsList>
              <TabsContent value="layers">
                <Alert
                  tone="info"
                  title="Primitive → Semantic → Component"
                  description="Raw palette scales live only in primitives.css. Semantic tokens map visual intent per [data-theme], and components consume semantic/component variables exclusively."
                />
              </TabsContent>
              <TabsContent value="a11y">
                <Alert
                  tone="ok"
                  title="Keyboard & Contrast First"
                  description="Visible :focus-visible rings via --pg-focus-ring, WCAG AA text contrast in both Light and Dark themes, and prefers-reduced-motion compliance."
                />
              </TabsContent>
              <TabsContent value="mcp">
                <Alert
                  tone="info"
                  title="Shared with apps/mcp-ui"
                  description="Embedded MCP App widgets import the exact same CSS token bundle and primitives, adapting automatically to the host AI client color scheme."
                />
              </TabsContent>
            </Tabs>
          </CardContent>
        </Card>
      </section>

      {/* 5. Telemetry Cards & Sparklines */}
      <section id="telemetry" className="section-block" aria-labelledby="telemetry-heading">
        <div className="section-header">
          <div>
            <h2 id="telemetry-heading" className="section-title">
              Telemetry Cards &amp; Sparklines
            </h2>
            <p className="section-desc">
              Composed primitives ready for the Phase 3 live SSE fleet dashboard.
            </p>
          </div>
          <Button variant="primary" size="sm" onClick={handleSimulateTick}>
            Simulate Sample Tick
          </Button>
        </div>

        <div className="grid-3">
          {devices.map((device) => {
            const latest = device.series[device.series.length - 1] ?? 0;
            const min = Math.min(...device.series);
            const max = Math.max(...device.series);
            return (
              <Card key={device.id}>
                <CardHeader
                  action={
                    <Badge
                      tone={device.status === "ONLINE" ? "ok" : "warn"}
                      size="sm"
                      dot
                    >
                      {device.status}
                    </Badge>
                  }
                >
                  <CardTitle>{device.name}</CardTitle>
                  <CardDescription>{device.kind}</CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="telemetry-metric">
                    <span className="telemetry-value">
                      {latest.toFixed(1)}
                      <span className="telemetry-unit">{device.unit}</span>
                    </span>
                    <Badge
                      tone={device.tone === "warn" ? "warn" : "neutral"}
                      size="sm"
                      className="pg-mono"
                    >
                      {formatTrendDelta(device.series, device.unit)}
                    </Badge>
                  </div>
                  <Sparkline
                    data={device.series}
                    tone={device.tone}
                    threshold={device.threshold}
                    ariaLabel={`${device.name} ${device.metricLabel} sparkline`}
                  />
                </CardContent>
                <CardFooter>
                  <span className="telemetry-meta pg-mono">
                    min {min.toFixed(1)} · max {max.toFixed(1)} {device.unit}
                    {device.threshold !== undefined
                      ? ` · warn ${device.threshold}${device.unit}`
                      : ""}
                  </span>
                  <span className="telemetry-meta">Sample data</span>
                </CardFooter>
              </Card>
            );
          })}
        </div>
      </section>

      {/* 6. Theme Extensibility Demonstration */}
      <section id="extensibility" className="section-block" aria-labelledby="extensibility-heading">
        <div className="section-header">
          <div>
            <h2 id="extensibility-heading" className="section-title">
              Zero-Refactor Theme Extensibility
            </h2>
            <p className="section-desc">
              Toggle a custom <code>[data-theme=&quot;high-contrast-demo&quot;]</code>{" "}
              token block below. Every primitive adopts the theme without touching
              component JSX or CSS.
            </p>
          </div>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setScopedCustomTheme((prev) => !prev)}
          >
            {scopedCustomTheme
              ? "Switch Preview to Inherited Theme"
              : "Apply Custom [data-theme]"}
          </Button>
        </div>

        <div
          className="scoped-theme-preview"
          data-theme={scopedCustomTheme ? "high-contrast-demo" : undefined}
        >
          <Card>
            <CardHeader
              action={
                <Badge tone="accent" dot>
                  {scopedCustomTheme ? "high-contrast-demo" : resolvedTheme}
                </Badge>
              }
            >
              <CardTitle>Scoped Custom Theme Specimen</CardTitle>
              <CardDescription>
                Same Button, Badge, Card, StatusDot, and Sparkline components —
                styled solely by semantic CSS custom properties.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="specimen-stack">
                <div className="specimen-row">
                  <Button variant="primary" size="sm">
                    Primary CTA
                  </Button>
                  <Button variant="secondary" size="sm">
                    Secondary
                  </Button>
                  <StatusDot status="accent" label="Accent signal" pulse />
                </div>
                <Sparkline
                  data={[14, 18, 16, 22, 24, 21, 29, 27]}
                  tone="accent"
                  ariaLabel="Custom theme sparkline specimen"
                />
              </div>
            </CardContent>
          </Card>
        </div>
      </section>
    </div>
  );
}
