export interface SemanticTokenSpec {
  name: string;
  label: string;
  category: "surfaces" | "borders" | "text" | "accent" | "status";
  usage: string;
}

export const SEMANTIC_TOKENS: readonly SemanticTokenSpec[] = [
  {
    name: "--pg-bg-canvas",
    label: "Canvas",
    category: "surfaces",
    usage: "Page viewport background",
  },
  {
    name: "--pg-bg-surface",
    label: "Surface",
    category: "surfaces",
    usage: "Cards, inputs, modals, primary containers",
  },
  {
    name: "--pg-bg-elevated",
    label: "Elevated",
    category: "surfaces",
    usage: "Raised cards, popover/toast containers",
  },
  {
    name: "--pg-bg-subtle",
    label: "Subtle Surface",
    category: "surfaces",
    usage: "Nested wells, tab tracks, neutral pills",
  },
  {
    name: "--pg-border-subtle",
    label: "Border Subtle",
    category: "borders",
    usage: "Card outlines, hairline dividers",
  },
  {
    name: "--pg-border-strong",
    label: "Border Strong",
    category: "borders",
    usage: "Form controls, interactive hover borders",
  },
  {
    name: "--pg-text-primary",
    label: "Text Primary",
    category: "text",
    usage: "Headings, primary copy, KPI values",
  },
  {
    name: "--pg-text-secondary",
    label: "Text Secondary",
    category: "text",
    usage: "Body paragraphs, descriptions, labels",
  },
  {
    name: "--pg-text-muted",
    label: "Text Muted",
    category: "text",
    usage: "Timestamps, metadata, captions",
  },
  {
    name: "--pg-accent-primary",
    label: "Accent Primary",
    category: "accent",
    usage: "Primary CTAs, active indicators, telemetry strokes",
  },
  {
    name: "--pg-accent-subtle",
    label: "Accent Subtle",
    category: "accent",
    usage: "Accent tint fills, info banners",
  },
  {
    name: "--pg-focus-ring",
    label: "Focus Ring",
    category: "accent",
    usage: "Keyboard :focus-visible outline ring",
  },
  {
    name: "--pg-status-ok",
    label: "Status OK",
    category: "status",
    usage: "Healthy devices, online sensors, resolved incidents",
  },
  {
    name: "--pg-status-warn",
    label: "Status Warn",
    category: "status",
    usage: "Degraded nodes, threshold warnings, acked alerts",
  },
  {
    name: "--pg-status-error",
    label: "Status Error",
    category: "status",
    usage: "Critical incidents, failed commands, validation errors",
  },
  {
    name: "--pg-status-offline",
    label: "Status Offline",
    category: "status",
    usage: "Disconnected or sleeping edge devices",
  },
] as const;

export interface TypographySpecimenSpec {
  id: string;
  label: string;
  token: string;
  sizePx: string;
  weight: number;
  mono?: boolean;
  sample: string;
}

export const TYPOGRAPHY_SPECIMENS: readonly TypographySpecimenSpec[] = [
  {
    id: "display",
    label: "Display / Page Title",
    token: "--pg-raw-text-3xl",
    sizePx: "36px / 2.25rem",
    weight: 700,
    sample: "Edge Fleet Telemetry Console",
  },
  {
    id: "heading",
    label: "Section Heading",
    token: "--pg-raw-text-xl",
    sizePx: "22px / 1.375rem",
    weight: 600,
    sample: "Real-Time Ingestion & Alert Rules",
  },
  {
    id: "body",
    label: "Body Copy",
    token: "--pg-raw-text-md",
    sizePx: "16px / 1rem",
    weight: 400,
    sample:
      "All REST controllers and MCP tool handlers invoke the same NestJS domain services with identical RBAC.",
  },
  {
    id: "caption",
    label: "Caption / Metadata",
    token: "--pg-raw-text-xs",
    sizePx: "12px / 0.75rem",
    weight: 600,
    sample: "LAST HEARTBEAT · 4s AGO · WORKSPACE: HOMELAB-EU1",
  },
  {
    id: "mono",
    label: "Telemetry Mono (Tabular)",
    token: "--pg-font-mono",
    sizePx: "14px / 0.875rem",
    weight: 500,
    mono: true,
    sample: "cpu_temp=62.4°C  rssi=-54dBm  latency=11.8ms  uptime=99.98%",
  },
] as const;

export interface ScaleTokenSpec {
  token: string;
  label: string;
  value: string;
}

export const SPACING_TOKENS: readonly ScaleTokenSpec[] = [
  { token: "--pg-space-1", label: "space-1", value: "4px" },
  { token: "--pg-space-2", label: "space-2", value: "8px" },
  { token: "--pg-space-3", label: "space-3", value: "12px" },
  { token: "--pg-space-4", label: "space-4", value: "16px" },
  { token: "--pg-space-6", label: "space-6", value: "24px" },
  { token: "--pg-space-8", label: "space-8", value: "32px" },
  { token: "--pg-space-12", label: "space-12", value: "48px" },
] as const;

export const RADIUS_TOKENS: readonly ScaleTokenSpec[] = [
  { token: "--pg-radius-xs", label: "radius-xs", value: "4px" },
  { token: "--pg-radius-sm", label: "radius-sm", value: "6px" },
  { token: "--pg-radius-md", label: "radius-md", value: "8px" },
  { token: "--pg-radius-lg", label: "radius-lg", value: "12px" },
  { token: "--pg-radius-xl", label: "radius-xl", value: "16px" },
  { token: "--pg-radius-full", label: "radius-full", value: "9999px" },
] as const;
