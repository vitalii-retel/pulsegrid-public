import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  TELEMETRY_WINDOW_MS,
  type AlertRuleSummary,
  type DeviceContextResponse,
  type IncidentSummary,
  type TelemetryMetricSummary,
  type TelemetryPointDto,
  type TelemetryQueryInput,
  type TelemetryQueryResponse,
  type TelemetrySeries,
  type TelemetryWindow,
} from "@pulsegrid/shared";
import { PrismaService } from "../prisma/prisma.service.js";

const DEFAULT_RETURN_LIMIT = 1600;
const MAX_RAW_QUERY_ROWS = 20_000;

/**
 * Downsamples a single chronological series to at most `budget` points while
 * preserving the first and last readings, sparse historical segments, and
 * min/max extrema inside dense clusters (so spikes and fault events are never
 * smoothed away).
 */
function downsampleSeriesPoints(
  points: readonly TelemetryPointDto[],
  budget: number,
): TelemetryPointDto[] {
  if (points.length <= budget || budget < 4) {
    return points.slice();
  }

  const first = points[0]!;
  const last = points[points.length - 1]!;
  const firstMs = Date.parse(first.recordedAt);
  const lastMs = Date.parse(last.recordedAt);
  const totalSpanMs = Math.max(1, lastMs - firstMs);

  const middle = points.slice(1, -1);
  const bucketCount = Math.max(1, Math.floor((budget - 2) / 2));

  interface BucketExtrema {
    minIdx: number;
    maxIdx: number;
  }

  const buckets = new Map<number, BucketExtrema>();

  for (let i = 0; i < middle.length; i += 1) {
    const pt = middle[i]!;
    const indexFrac = (i + 1) / (points.length - 1);
    const timeFrac = (Date.parse(pt.recordedAt) - firstMs) / totalSpanMs;
    // Blend rank and time so both sparse history and dense recent bursts keep detail
    const blended = 0.5 * indexFrac + 0.5 * timeFrac;
    const bucketIdx = Math.min(
      bucketCount - 1,
      Math.max(0, Math.floor(blended * bucketCount)),
    );

    const existing = buckets.get(bucketIdx);
    if (!existing) {
      buckets.set(bucketIdx, { minIdx: i, maxIdx: i });
    } else {
      if (pt.value < middle[existing.minIdx]!.value) {
        existing.minIdx = i;
      }
      if (pt.value > middle[existing.maxIdx]!.value) {
        existing.maxIdx = i;
      }
    }
  }

  const sampled: TelemetryPointDto[] = [first];
  const orderedBuckets = Array.from(buckets.entries()).sort(
    ([a], [b]) => a - b,
  );
  for (const [, { minIdx, maxIdx }] of orderedBuckets) {
    if (minIdx === maxIdx) {
      sampled.push(middle[minIdx]!);
    } else if (minIdx < maxIdx) {
      sampled.push(middle[minIdx]!, middle[maxIdx]!);
    } else {
      sampled.push(middle[maxIdx]!, middle[minIdx]!);
    }
  }
  sampled.push(last);
  return sampled;
}

function computeMetricSummary(
  metric: string,
  points: readonly TelemetryPointDto[],
): TelemetryMetricSummary {
  const first = points[0]!;
  let min = first.value;
  let max = first.value;
  let sum = 0;
  let unit: string | null = null;

  for (const pt of points) {
    if (pt.value < min) min = pt.value;
    if (pt.value > max) max = pt.value;
    sum += pt.value;
    if (pt.unit) unit = pt.unit;
  }

  const latest = points[points.length - 1]!;
  return {
    metric,
    unit,
    count: points.length,
    min: Number(min.toFixed(3)),
    max: Number(max.toFixed(3)),
    avg: Number((sum / points.length).toFixed(3)),
    latest: Number(latest.value.toFixed(3)),
    latestAt: latest.recordedAt,
  };
}

@Injectable()
export class TelemetryQueryService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async query(
    workspaceId: string,
    input: TelemetryQueryInput,
  ): Promise<TelemetryQueryResponse> {
    const db = this.prisma.client;

    const to = input.to ? new Date(input.to) : new Date();
    const resolvedWindow: TelemetryWindow | null = input.from
      ? null
      : (input.window ?? "6h");
    const from = input.from
      ? new Date(input.from)
      : new Date(to.getTime() - TELEMETRY_WINDOW_MS[resolvedWindow!]);

    if (
      Number.isNaN(from.getTime()) ||
      Number.isNaN(to.getTime()) ||
      from.getTime() >= to.getTime()
    ) {
      throw new BadRequestException(
        "Invalid time range: 'from' must be earlier than 'to'",
      );
    }

    if (input.deviceId) {
      const device = await db.device.findFirst({
        where: { id: input.deviceId, workspaceId },
        select: { id: true },
      });
      if (!device) {
        throw new NotFoundException("Device not found in this workspace");
      }
    }

    const limit = input.limit ?? DEFAULT_RETURN_LIMIT;

    // Fetch raw rows within [from, to] up to a generous safety cap so multi-series
    // queries never truncate historical data from the start of the window before
    // fair per-series downsampling runs.
    const rowsDesc = await db.telemetryPoint.findMany({
      where: {
        workspaceId,
        recordedAt: {
          gte: from,
          lte: to,
        },
        ...(input.deviceId ? { deviceId: input.deviceId } : {}),
        ...(input.metric ? { metric: input.metric } : {}),
        ...(input.location
          ? {
              device: {
                location: {
                  equals: input.location,
                  mode: "insensitive",
                },
              },
            }
          : {}),
      },
      include: {
        device: {
          select: {
            slug: true,
            name: true,
            location: true,
          },
        },
      },
      orderBy: [{ recordedAt: "desc" }, { id: "desc" }],
      take: MAX_RAW_QUERY_ROWS,
    });

    const rawPoints: TelemetryPointDto[] = rowsDesc.reverse().map((row) => ({
      id: row.id,
      workspaceId: row.workspaceId,
      deviceId: row.deviceId,
      deviceSlug: row.device.slug,
      deviceName: row.device.name,
      location: row.device.location,
      metric: row.metric,
      value: row.value,
      unit: row.unit,
      recordedAt: row.recordedAt.toISOString(),
    }));

    const seriesMap = new Map<string, TelemetryPointDto[]>();
    const metricMap = new Map<string, TelemetryPointDto[]>();

    for (const pt of rawPoints) {
      const seriesKey = `${pt.deviceId}::${pt.metric}`;
      const existingSeries = seriesMap.get(seriesKey);
      if (existingSeries) {
        existingSeries.push(pt);
      } else {
        seriesMap.set(seriesKey, [pt]);
      }

      const existingMetric = metricMap.get(pt.metric);
      if (existingMetric) {
        existingMetric.push(pt);
      } else {
        metricMap.set(pt.metric, [pt]);
      }
    }

    const needsDownsampling = rawPoints.length > limit;
    const perSeriesBudget = Math.max(
      8,
      Math.floor(limit / Math.max(1, seriesMap.size)),
    );

    const series: TelemetrySeries[] = Array.from(seriesMap.values())
      .map((seriesPoints) => {
        const sample = seriesPoints[0]!;
        const stats = computeMetricSummary(sample.metric, seriesPoints);
        const plottedPoints = needsDownsampling
          ? downsampleSeriesPoints(seriesPoints, perSeriesBudget)
          : seriesPoints;
        return {
          deviceId: sample.deviceId,
          deviceSlug: sample.deviceSlug,
          deviceName: sample.deviceName,
          location: sample.location,
          metric: sample.metric,
          unit: stats.unit,
          stats,
          points: plottedPoints,
        };
      })
      .sort(
        (a, b) =>
          a.deviceSlug.localeCompare(b.deviceSlug) ||
          a.metric.localeCompare(b.metric),
      );

    const points: TelemetryPointDto[] = needsDownsampling
      ? series
          .flatMap((s) => s.points)
          .sort(
            (a, b) =>
              Date.parse(a.recordedAt) - Date.parse(b.recordedAt) ||
              a.id.localeCompare(b.id),
          )
      : rawPoints;

    const summary: TelemetryMetricSummary[] = Array.from(metricMap.entries())
      .map(([metric, metricPoints]) =>
        computeMetricSummary(metric, metricPoints),
      )
      .sort((a, b) => a.metric.localeCompare(b.metric));

    return {
      workspaceId,
      window: resolvedWindow,
      from: from.toISOString(),
      to: to.toISOString(),
      points,
      series,
      summary,
    };
  }

  async getDeviceContext(
    workspaceId: string,
    deviceId: string,
  ): Promise<DeviceContextResponse> {
    const db = this.prisma.client;
    const device = await db.device.findFirst({
      where: { id: deviceId, workspaceId },
    });
    if (!device) {
      throw new NotFoundException("Device not found in this workspace");
    }

    const [rules, incidents, recentPoints] = await Promise.all([
      db.alertRule.findMany({
        where: {
          workspaceId,
          OR: [{ deviceId: device.id }, { deviceId: null }],
        },
        orderBy: { createdAt: "asc" },
      }),
      db.incident.findMany({
        where: { workspaceId, deviceId: device.id },
        orderBy: { openedAt: "desc" },
        take: 25,
      }),
      db.telemetryPoint.findMany({
        where: { workspaceId, deviceId: device.id },
        orderBy: [{ recordedAt: "desc" }, { id: "desc" }],
        take: 100,
      }),
    ]);

    const latestByMetric = new Map<string, TelemetryPointDto>();
    for (const pt of recentPoints) {
      if (!latestByMetric.has(pt.metric)) {
        latestByMetric.set(pt.metric, {
          id: pt.id,
          workspaceId: pt.workspaceId,
          deviceId: pt.deviceId,
          deviceSlug: device.slug,
          deviceName: device.name,
          location: device.location,
          metric: pt.metric,
          value: pt.value,
          unit: pt.unit,
          recordedAt: pt.recordedAt.toISOString(),
        });
      }
    }

    const alertRules: AlertRuleSummary[] = rules.map((r) => ({
      id: r.id,
      workspaceId: r.workspaceId,
      deviceId: r.deviceId,
      name: r.name,
      metric: r.metric,
      operator: r.operator,
      threshold: r.threshold,
      severity: r.severity,
      enabled: r.enabled,
    }));

    const incidentSummaries: IncidentSummary[] = incidents.map((inc) => ({
      id: inc.id,
      workspaceId: inc.workspaceId,
      deviceId: inc.deviceId,
      deviceSlug: device.slug,
      deviceName: device.name,
      alertRuleId: inc.alertRuleId,
      status: inc.status,
      severity: inc.severity,
      title: inc.title,
      observedValue: inc.observedValue,
      openedAt: inc.openedAt.toISOString(),
      acknowledgedAt: inc.acknowledgedAt
        ? inc.acknowledgedAt.toISOString()
        : null,
      resolvedAt: inc.resolvedAt ? inc.resolvedAt.toISOString() : null,
    }));

    return {
      device: {
        id: device.id,
        workspaceId: device.workspaceId,
        slug: device.slug,
        name: device.name,
        kind: device.kind,
        location: device.location,
        status: device.status,
        lastSeenAt: device.lastSeenAt ? device.lastSeenAt.toISOString() : null,
        createdAt: device.createdAt.toISOString(),
        updatedAt: device.updatedAt.toISOString(),
      },
      alertRules,
      incidents: incidentSummaries,
      latestMetrics: Array.from(latestByMetric.values()),
    };
  }

  async listWorkspaceIncidents(
    workspaceId: string,
  ): Promise<IncidentSummary[]> {
    const incidents = await this.prisma.client.incident.findMany({
      where: { workspaceId },
      include: {
        device: {
          select: { slug: true, name: true },
        },
      },
      orderBy: { openedAt: "desc" },
      take: 30,
    });

    return incidents.map((inc) => ({
      id: inc.id,
      workspaceId: inc.workspaceId,
      deviceId: inc.deviceId,
      deviceSlug: inc.device.slug,
      deviceName: inc.device.name,
      alertRuleId: inc.alertRuleId,
      status: inc.status,
      severity: inc.severity,
      title: inc.title,
      observedValue: inc.observedValue,
      openedAt: inc.openedAt.toISOString(),
      acknowledgedAt: inc.acknowledgedAt
        ? inc.acknowledgedAt.toISOString()
        : null,
      resolvedAt: inc.resolvedAt ? inc.resolvedAt.toISOString() : null,
    }));
  }
}
