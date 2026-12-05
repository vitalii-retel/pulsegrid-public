import { Link } from "react-router-dom";
import {
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  Sparkline,
  StatusDot,
} from "@pulsegrid/design-system";
import type { DeviceStatus } from "@pulsegrid/shared";

interface PreviewNode {
  id: string;
  name: string;
  kind: string;
  status: DeviceStatus;
  metric: string;
  value: string;
  unit: string;
  tone: "ok" | "warn" | "accent";
  threshold?: number;
  series: readonly number[];
}

function formatTrendDelta(series: readonly number[], unit: string): string {
  const first = series[0] ?? 0;
  const last = series[series.length - 1] ?? 0;
  const delta = last - first;
  const arrow = delta > 0 ? "↑" : delta < 0 ? "↓" : "→";
  const sign = delta > 0 ? "+" : "";
  return `${arrow} ${sign}${delta.toFixed(1)}${unit}`;
}

const PREVIEW_NODES: readonly PreviewNode[] = [
  {
    id: "pve-01",
    name: "proxmox-node-01",
    kind: "Proxmox Host",
    status: "ONLINE",
    metric: "CPU Package",
    value: "58.4",
    unit: "°C",
    tone: "ok",
    series: [52, 54, 53, 55, 57, 56, 59, 58.4],
  },
  {
    id: "esp-rack",
    name: "esp32-rack-env",
    kind: "ESP32-S3 Sensor",
    status: "DEGRADED",
    metric: "Intake Temp",
    value: "34.2",
    unit: "°C",
    tone: "warn",
    threshold: 35,
    series: [26, 27, 28, 29, 31, 32.5, 33.8, 34.2],
  },
  {
    id: "gw-eu1",
    name: "edge-gw-eu1",
    kind: "Cloudflare Tunnel",
    status: "ONLINE",
    metric: "Ingress RTT",
    value: "11.4",
    unit: "ms",
    tone: "accent",
    series: [12.1, 11.8, 13.0, 11.2, 10.9, 11.6, 11.1, 11.4],
  },
];

export function OverviewPage() {
  return (
    <div className="page-stack">
      <Card variant="elevated">
        <CardContent>
          <div className="hero-card">
            <div>
              <div className="hero-eyebrow">
                <Badge tone="accent" dot>
                  Design System Ready
                </Badge>
                <Badge tone="neutral">Public Preview</Badge>
              </div>
              <h1 className="hero-title">
                IoT, Edge &amp; Homelab Telemetry Console
              </h1>
              <p className="hero-subtitle">
                Built around a token-driven design system shared between this
                React console and future interactive MCP chat widgets. Phase 1
                ships the npm workspaces monorepo, extensible theme engine, and
                live <code>/design-system</code> documentation.
              </p>
            </div>

            <div className="hero-actions">
              <Link to="/design-system" className="pg-btn pg-btn--primary pg-btn--md">
                Open /design-system Showcase
              </Link>
            </div>
          </div>
        </CardContent>
      </Card>

      <section className="section-block" aria-labelledby="preview-nodes-heading">
        <div className="section-header">
          <div>
            <h2 id="preview-nodes-heading" className="section-title">
              Telemetry Card Preview
            </h2>
            <p className="section-desc">
              Sample node telemetry rendered with <code>@pulsegrid/design-system</code>{" "}
              primitives and <code>@pulsegrid/shared</code> domain status contracts.
            </p>
          </div>
        </div>

        <div className="grid-3">
          {PREVIEW_NODES.map((node) => (
            <Card key={node.id}>
              <CardHeader
                action={
                  <Badge tone={node.status === "ONLINE" ? "ok" : "warn"} size="sm">
                    {node.status}
                  </Badge>
                }
              >
                <CardTitle>{node.name}</CardTitle>
                <CardDescription>{node.kind}</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="telemetry-metric">
                  <span className="telemetry-value">
                    {node.value}
                    <span className="telemetry-unit">{node.unit}</span>
                  </span>
                  <StatusDot
                    status={node.status === "ONLINE" ? "ok" : "warn"}
                    label={node.metric}
                    pulse={node.status === "ONLINE"}
                  />
                </div>
                <Sparkline
                  data={node.series}
                  tone={node.tone}
                  threshold={node.threshold}
                  ariaLabel={`${node.name} ${node.metric} trend`}
                />
              </CardContent>
              <CardFooter>
                <span className="telemetry-meta pg-mono">
                  {formatTrendDelta(node.series, node.unit)}
                  {node.threshold !== undefined ? ` · warn ${node.threshold}${node.unit}` : ""}
                </span>
                <span className="telemetry-meta">Sample data</span>
              </CardFooter>
            </Card>
          ))}
        </div>
      </section>
    </div>
  );
}
