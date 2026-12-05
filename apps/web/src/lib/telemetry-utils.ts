import {
  TELEMETRY_WINDOW_MS,
  type AlertOperator,
  type AlertSeverity,
  type CommandStatus,
  type DeviceStatus,
  type IncidentStatus,
  type TelemetryPointDto,
  type TelemetryQueryResponse,
  type TelemetrySeries,
} from "@pulsegrid/shared";

export function deviceBadgeTone(
  status: DeviceStatus,
): "ok" | "warn" | "error" | "neutral" {
  switch (status) {
    case "ONLINE":
      return "ok";
    case "DEGRADED":
      return "warn";
    case "OFFLINE":
      return "error";
    case "MAINTENANCE":
      return "neutral";
  }
}

export function deviceDotTone(
  status: DeviceStatus,
): "ok" | "warn" | "error" | "offline" {
  switch (status) {
    case "ONLINE":
      return "ok";
    case "DEGRADED":
      return "warn";
    case "OFFLINE":
      return "error";
    case "MAINTENANCE":
      return "offline";
  }
}

export function operatorSymbol(operator: AlertOperator): string {
  switch (operator) {
    case "GT":
      return ">";
    case "GTE":
      return "≥";
    case "LT":
      return "<";
    case "LTE":
      return "≤";
  }
}

export function severityBadgeTone(
  severity: AlertSeverity,
): "error" | "warn" | "accent" {
  switch (severity) {
    case "CRITICAL":
      return "error";
    case "WARNING":
      return "warn";
    case "INFO":
      return "accent";
  }
}

export function incidentStatusTone(
  status: IncidentStatus,
): "error" | "warn" | "ok" {
  switch (status) {
    case "OPEN":
      return "error";
    case "ACKNOWLEDGED":
      return "warn";
    case "RESOLVED":
      return "ok";
  }
}

export function commandStatusTone(
  status: CommandStatus,
): "accent" | "warn" | "ok" | "error" {
  switch (status) {
    case "QUEUED":
      return "accent";
    case "ACKED":
      return "warn";
    case "EXECUTED":
      return "ok";
    case "FAILED":
      return "error";
  }
}

export function formatRelativeTime(iso: string | null): string {
  if (!iso) return "Never seen";
  const diffSec = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
  if (diffSec < 10) return "Just now";
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return new Date(iso).toLocaleDateString();
}

export const SERIES_TONES = ["accent", "ok", "warn", "error"] as const;
export type SeriesTone = (typeof SERIES_TONES)[number];

const MAX_POINTS_PER_SERIES = 5000;
const stickySeriesToneCache = new Map<string, SeriesTone>();

export function sortTelemetrySeries(
  series: readonly TelemetrySeries[],
): TelemetrySeries[] {
  return series
    .slice()
    .sort(
      (a, b) =>
        a.deviceSlug.localeCompare(b.deviceSlug) ||
        a.metric.localeCompare(b.metric),
    );
}

/**
 * Assigns a stable, collision-minimizing semantic tone to each (deviceId, metric)
 * stream so devices and metrics never switch colors across SSE ticks, window
 * changes, filters, or newly arriving streams.
 */
export function resolveStableSeriesTones(
  series: readonly TelemetrySeries[],
): ReadonlyMap<string, SeriesTone> {
  const ordered = sortTelemetrySeries(series);
  const counts: Record<SeriesTone, number> = {
    accent: 0,
    ok: 0,
    warn: 0,
    error: 0,
  };

  for (const s of ordered) {
    const key = `${s.deviceId}:${s.metric}`;
    const existing = stickySeriesToneCache.get(key);
    if (existing) {
      counts[existing] += 1;
    }
  }

  const result = new Map<string, SeriesTone>();
  for (const s of ordered) {
    const key = `${s.deviceId}:${s.metric}`;
    let tone = stickySeriesToneCache.get(key);
    if (!tone) {
      tone = SERIES_TONES.reduce((best, candidate) =>
        counts[candidate] < counts[best] ? candidate : best,
      );
      stickySeriesToneCache.set(key, tone);
      counts[tone] += 1;
    }
    result.set(key, tone);
  }

  return result;
}

export function mergeTelemetryPoints(
  current: TelemetryQueryResponse | null,
  incoming: readonly TelemetryPointDto[],
  filters?: {
    deviceId?: string;
    location?: string;
    metric?: string;
  },
): TelemetryQueryResponse | null {
  if (!current || incoming.length === 0) return current;

  const matching = incoming.filter((pt) => {
    if (filters?.deviceId && pt.deviceId !== filters.deviceId) return false;
    if (
      filters?.location &&
      (pt.location ?? "").toLowerCase() !== filters.location.toLowerCase()
    ) {
      return false;
    }
    if (filters?.metric && pt.metric !== filters.metric) return false;
    return true;
  });

  if (matching.length === 0) return current;

  const latestIncomingMs = Math.max(
    ...matching.map((p) => Date.parse(p.recordedAt)),
  );
  const currentFromMs = Date.parse(current.from);
  const currentToMs = Date.parse(current.to);
  const nextToMs =
    Number.isFinite(latestIncomingMs) && latestIncomingMs > currentToMs
      ? latestIncomingMs
      : currentToMs;
  const windowSpanMs = current.window
    ? TELEMETRY_WINDOW_MS[current.window]
    : null;
  const nextFromMs =
    windowSpanMs !== null && Number.isFinite(nextToMs)
      ? Math.max(currentFromMs, nextToMs - windowSpanMs)
      : currentFromMs;

  const byId = new Map<string, TelemetryPointDto>();
  for (const pt of current.points) {
    if (!Number.isFinite(nextFromMs) || Date.parse(pt.recordedAt) >= nextFromMs) {
      byId.set(pt.id, pt);
    }
  }
  for (const pt of matching) {
    if (!Number.isFinite(nextFromMs) || Date.parse(pt.recordedAt) >= nextFromMs) {
      byId.set(pt.id, pt);
    }
  }

  const chronologicalPoints = Array.from(byId.values()).sort(
    (a, b) =>
      Date.parse(a.recordedAt) - Date.parse(b.recordedAt) ||
      a.id.localeCompare(b.id),
  );

  const seriesMap = new Map<string, TelemetryPointDto[]>();
  for (const pt of chronologicalPoints) {
    const key = `${pt.deviceId}::${pt.metric}`;
    const list = seriesMap.get(key);
    if (list) {
      list.push(pt);
    } else {
      seriesMap.set(key, [pt]);
    }
  }

  const cappedPoints: TelemetryPointDto[] = [];
  const series: TelemetrySeries[] = Array.from(seriesMap.values())
    .map((rawPts) => {
      const pts = rawPts.slice(-MAX_POINTS_PER_SERIES);
      cappedPoints.push(...pts);
      const sample = pts[0]!;
      const values = pts.map((p) => p.value);
      const sum = values.reduce((acc, v) => acc + v, 0);
      const latest = pts[pts.length - 1]!;
      const unit =
        pts.reduce<string | null>((acc, p) => (p.unit ? p.unit : acc), null) ??
        null;
      return {
        deviceId: sample.deviceId,
        deviceSlug: sample.deviceSlug,
        deviceName: sample.deviceName,
        location: sample.location,
        metric: sample.metric,
        unit,
        stats: {
          metric: sample.metric,
          unit,
          count: pts.length,
          min: Number(Math.min(...values).toFixed(3)),
          max: Number(Math.max(...values).toFixed(3)),
          avg: Number((sum / pts.length).toFixed(3)),
          latest: Number(latest.value.toFixed(3)),
          latestAt: latest.recordedAt,
        },
        points: pts,
      };
    })
    .sort(
      (a, b) =>
        a.deviceSlug.localeCompare(b.deviceSlug) ||
        a.metric.localeCompare(b.metric),
    );

  const allPoints = cappedPoints.sort(
    (a, b) =>
      Date.parse(a.recordedAt) - Date.parse(b.recordedAt) ||
      a.id.localeCompare(b.id),
  );

  return {
    ...current,
    from: Number.isFinite(nextFromMs)
      ? new Date(nextFromMs).toISOString()
      : current.from,
    to: Number.isFinite(nextToMs)
      ? new Date(nextToMs).toISOString()
      : current.to,
    points: allPoints,
    series,
  };
}
