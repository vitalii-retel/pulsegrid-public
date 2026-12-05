import { describe, expect, it } from "vitest";
import type {
  TelemetryPointDto,
  TelemetryQueryResponse,
  TelemetrySeries,
} from "@pulsegrid/shared";
import {
  mergeTelemetryPoints,
  resolveStableSeriesTones,
} from "./telemetry-utils.js";

function makePoint(
  overrides: Partial<TelemetryPointDto> & {
    id: string;
    deviceId: string;
    deviceSlug: string;
    metric: string;
    value: number;
    recordedAt: string;
  },
): TelemetryPointDto {
  return {
    workspaceId: "ws_test",
    deviceName: overrides.deviceSlug,
    location: "EU Edge Ingress",
    unit: "ms",
    ...overrides,
  };
}

function makeSeries(
  deviceId: string,
  deviceSlug: string,
  metric: string,
  pts: TelemetryPointDto[],
): TelemetrySeries {
  const values = pts.map((p) => p.value);
  const latest = pts[pts.length - 1]!;
  return {
    deviceId,
    deviceSlug,
    deviceName: deviceSlug,
    location: latest.location,
    metric,
    unit: latest.unit,
    stats: {
      metric,
      unit: latest.unit,
      count: pts.length,
      min: Math.min(...values),
      max: Math.max(...values),
      avg: values.reduce((a, b) => a + b, 0) / pts.length,
      latest: latest.value,
      latestAt: latest.recordedAt,
    },
    points: pts,
  };
}

describe("telemetry-utils SSE merge & color stability invariants", () => {
  it("preserves full 6h historical span across >300 live merged points and prunes only aged-out points", () => {
    const now = Date.parse("2026-12-05T18:00:00.000Z");
    const sixHoursMs = 6 * 60 * 60 * 1000;
    const fromIso = new Date(now - sixHoursMs).toISOString();
    const toIso = new Date(now).toISOString();

    const agedOutIso = new Date(now - sixHoursMs + 1000).toISOString(); // will fall past from when window slides by 5s
    const fiveHoursAgoIso = new Date(now - 5 * 60 * 60 * 1000).toISOString();

    const initialPoints: TelemetryPointDto[] = [
      makePoint({
        id: "pt_edge_old",
        deviceId: "dev_eu",
        deviceSlug: "edge-gw-eu1",
        metric: "rtt_ms",
        value: 10.5,
        recordedAt: agedOutIso,
      }),
      makePoint({
        id: "pt_5h_ago",
        deviceId: "dev_eu",
        deviceSlug: "edge-gw-eu1",
        metric: "rtt_ms",
        value: 11.2,
        recordedAt: fiveHoursAgoIso,
      }),
    ];

    // Add 300 dense simulator points (exceeding old 250-point cap)
    for (let i = 0; i < 300; i += 1) {
      initialPoints.push(
        makePoint({
          id: `pt_dense_${i}`,
          deviceId: "dev_eu",
          deviceSlug: "edge-gw-eu1",
          metric: "rtt_ms",
          value: 12 + (i % 4),
          recordedAt: new Date(now - (300 - i) * 2500).toISOString(),
        }),
      );
    }

    const current: TelemetryQueryResponse = {
      workspaceId: "ws_test",
      window: "6h",
      from: fromIso,
      to: toIso,
      points: initialPoints,
      series: [makeSeries("dev_eu", "edge-gw-eu1", "rtt_ms", initialPoints)],
      summary: [],
    };

    const incoming = [
      makePoint({
        id: "pt_live_next",
        deviceId: "dev_eu",
        deviceSlug: "edge-gw-eu1",
        metric: "rtt_ms",
        value: 14.8,
        recordedAt: new Date(now + 5000).toISOString(),
      }),
    ];

    const merged = mergeTelemetryPoints(current, incoming);
    expect(merged).not.toBeNull();
    const series = merged!.series[0]!;

    // The 5h-old historical point is NOT truncated by a 250-point cap
    expect(series.points.some((p) => p.id === "pt_5h_ago")).toBe(true);
    expect(series.points[0]!.id).toBe("pt_5h_ago");
    // Only the point that genuinely aged past the sliding 6h boundary was pruned
    expect(series.points.some((p) => p.id === "pt_edge_old")).toBe(false);
    expect(series.points[series.points.length - 1]!.id).toBe("pt_live_next");
    expect(series.points.length).toBe(302);
  });

  it("keeps series deterministically sorted by (deviceSlug, metric) and never switches assigned tones when new series arrive", () => {
    const t1 = "2026-12-05T17:00:00.000Z";
    const seriesB = makeSeries("dev_sticky_b", "z-proxmox-node", "cpu_temp_c", [
      makePoint({
        id: "p1",
        deviceId: "dev_sticky_b",
        deviceSlug: "z-proxmox-node",
        metric: "cpu_temp_c",
        value: 56,
        recordedAt: t1,
      }),
    ]);
    const seriesC = makeSeries("dev_sticky_c", "m-esp32-lab", "temperature_c", [
      makePoint({
        id: "p2",
        deviceId: "dev_sticky_c",
        deviceSlug: "m-esp32-lab",
        metric: "temperature_c",
        value: 68,
        recordedAt: t1,
      }),
    ]);

    const initialTones = resolveStableSeriesTones([seriesB, seriesC]);
    const bToneBefore = initialTones.get("dev_sticky_b:cpu_temp_c");
    const cToneBefore = initialTones.get("dev_sticky_c:temperature_c");
    expect(bToneBefore).toBeDefined();
    expect(cToneBefore).toBeDefined();
    expect(bToneBefore).not.toBe(cToneBefore);

    // A brand-new series arrives that sorts alphabetically BEFORE both existing series
    const seriesA = makeSeries("dev_sticky_a", "a-edge-gateway", "rtt_ms", [
      makePoint({
        id: "p3",
        deviceId: "dev_sticky_a",
        deviceSlug: "a-edge-gateway",
        metric: "rtt_ms",
        value: 11.4,
        recordedAt: t1,
      }),
    ]);

    const afterNewArrival = resolveStableSeriesTones([
      seriesB,
      seriesA,
      seriesC,
    ]);
    expect(afterNewArrival.get("dev_sticky_b:cpu_temp_c")).toBe(bToneBefore);
    expect(afterNewArrival.get("dev_sticky_c:temperature_c")).toBe(cToneBefore);
    expect(afterNewArrival.get("dev_sticky_a:rtt_ms")).toBeDefined();
    expect(afterNewArrival.get("dev_sticky_a:rtt_ms")).not.toBe(bToneBefore);
    expect(afterNewArrival.get("dev_sticky_a:rtt_ms")).not.toBe(cToneBefore);
  });
});
