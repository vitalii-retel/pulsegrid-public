import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { Badge, Button } from "@pulsegrid/design-system";
import type {
  AlertRuleSummary,
  TelemetrySeries,
  TelemetryWindow,
} from "@pulsegrid/shared";
import {
  resolveStableSeriesTones,
  sortTelemetrySeries,
  type SeriesTone,
} from "../lib/telemetry-utils.js";

export const TIME_WINDOWS: readonly TelemetryWindow[] = [
  "15m",
  "1h",
  "6h",
  "24h",
  "7d",
];

export interface ZoomRange {
  from: string;
  to: string;
}

export interface TelemetryChartProps {
  title: string;
  subtitle?: string;
  series: readonly TelemetrySeries[];
  window: TelemetryWindow;
  onWindowChange: (window: TelemetryWindow) => void;
  zoomRange: ZoomRange | null;
  onZoomRangeChange: (range: ZoomRange | null) => void;
  fromIso: string | null;
  toIso: string | null;
  alertRules?: readonly AlertRuleSummary[];
  loading?: boolean;
  emptyMessage?: string;
}

const DEFAULT_SVG_WIDTH = 800;
const SVG_HEIGHT = 260;
const PAD_LEFT = 58;
const PAD_RIGHT = 16;
const PAD_TOP = 18;
const PAD_BOTTOM = 32;
const PLOT_H = SVG_HEIGHT - PAD_TOP - PAD_BOTTOM;
const HOVER_SNAP_PX = 20;
const TIMESTAMP_MATCH_MS = 1000;

function formatAxisTime(ms: number, spanMs: number): string {
  const date = new Date(ms);
  if (spanMs <= 24 * 60 * 60 * 1000) {
    return date.toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      second: spanMs <= 30 * 60 * 1000 ? "2-digit" : undefined,
    });
  }
  return date.toLocaleDateString([], {
    month: "short",
    day: "numeric",
    hour: "2-digit",
  });
}

function formatTooltipTime(ms: number, spanMs: number): string {
  const date = new Date(ms);
  if (spanMs <= 24 * 60 * 60 * 1000) {
    return date.toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  }
  return date.toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function formatNumber(value: number): string {
  if (Math.abs(value) >= 100) return value.toFixed(1);
  if (Math.abs(value) >= 10) return value.toFixed(1);
  return value.toFixed(2);
}

export function TelemetryChart({
  title,
  subtitle,
  series,
  window: activeWindow,
  onWindowChange,
  zoomRange,
  onZoomRangeChange,
  fromIso,
  toIso,
  alertRules = [],
  loading = false,
  emptyMessage = "No telemetry points in this time range yet. Start the simulator or ingest readings.",
}: TelemetryChartProps) {
  const chartId = useId();
  const stageRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const [svgWidth, setSvgWidth] = useState(DEFAULT_SVG_WIDTH);
  const [dragStartX, setDragStartX] = useState<number | null>(null);
  const [dragCurrentX, setDragCurrentX] = useState<number | null>(null);
  const [hoverMs, setHoverMs] = useState<number | null>(null);

  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;

    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width ?? 0;
      if (width > 0) {
        const nextWidth = Math.max(320, Math.round(width));
        setSvgWidth((prev) => (prev === nextWidth ? prev : nextWidth));
      }
    });

    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const plotWidth = Math.max(120, svgWidth - PAD_LEFT - PAD_RIGHT);

  const orderedSeries = useMemo(() => sortTelemetrySeries(series), [series]);
  const seriesTones = useMemo(
    () => resolveStableSeriesTones(orderedSeries),
    [orderedSeries],
  );

  const { minMs, maxMs, minVal, maxVal, totalPoints, unitLabel } =
    useMemo(() => {
      const parsedFrom = Date.parse(zoomRange?.from ?? fromIso ?? "");
      const parsedTo = Date.parse(zoomRange?.to ?? toIso ?? "");
      const allPts = orderedSeries.flatMap((s) => s.points);
      const values = allPts.map((p) => p.value);
      for (const rule of alertRules) {
        if (rule.enabled) {
          values.push(rule.threshold);
        }
      }

      const rawMinVal = values.length > 0 ? Math.min(...values) : 0;
      const rawMaxVal = values.length > 0 ? Math.max(...values) : 100;
      const valSpan = rawMaxVal - rawMinVal;
      const pad = valSpan > 0 ? valSpan * 0.12 : Math.max(1, Math.abs(rawMaxVal) * 0.1);

      const pointTimes = allPts
        .map((p) => Date.parse(p.recordedAt))
        .filter((t) => Number.isFinite(t));
      const fallbackMin =
        pointTimes.length > 0 ? Math.min(...pointTimes) : 0;
      const fallbackMax =
        pointTimes.length > 0 ? Math.max(...pointTimes) : 60_000;

      const safeMinMs = Number.isFinite(parsedFrom) ? parsedFrom : fallbackMin;
      const safeMaxMs =
        Number.isFinite(parsedTo) && parsedTo > safeMinMs
          ? parsedTo
          : Math.max(fallbackMax, safeMinMs + 60_000);

      const units = Array.from(
        new Set(
          orderedSeries
            .map((s) => s.unit)
            .filter((u): u is string => Boolean(u)),
        ),
      );

      return {
        minMs: safeMinMs,
        maxMs: safeMaxMs,
        minVal: rawMinVal - pad,
        maxVal: rawMaxVal + pad,
        totalPoints: allPts.length,
        unitLabel: units.length === 1 ? units[0]! : "",
      };
    }, [orderedSeries, alertRules, fromIso, toIso, zoomRange]);

  const spanMs = Math.max(1000, maxMs - minMs);
  const valRange = Math.max(0.0001, maxVal - minVal);

  const toX = (ms: number): number =>
    PAD_LEFT + ((ms - minMs) / spanMs) * plotWidth;

  const toY = (val: number): number =>
    PAD_TOP + (1 - (val - minVal) / valRange) * PLOT_H;

  const xToMs = (svgX: number): number => {
    const clamped = Math.min(PAD_LEFT + plotWidth, Math.max(PAD_LEFT, svgX));
    return minMs + ((clamped - PAD_LEFT) / plotWidth) * spanMs;
  };

  const getSvgX = (event: ReactPointerEvent<SVGSVGElement>): number => {
    const svg = svgRef.current;
    if (!svg) return PAD_LEFT;
    const ctm =
      typeof svg.getScreenCTM === "function" ? svg.getScreenCTM() : null;
    if (ctm && ctm.a !== 0) {
      return (event.clientX - ctm.e) / ctm.a;
    }
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0) return PAD_LEFT;
    return ((event.clientX - rect.left) / rect.width) * svgWidth;
  };

  const handlePointerDown = (event: ReactPointerEvent<SVGSVGElement>) => {
    const x = getSvgX(event);
    if (x < PAD_LEFT || x > PAD_LEFT + plotWidth) return;
    setDragStartX(x);
    setDragCurrentX(x);
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const handlePointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    const x = getSvgX(event);
    if (x >= PAD_LEFT && x <= PAD_LEFT + plotWidth) {
      setHoverMs(xToMs(x));
    } else {
      setHoverMs(null);
    }
    if (dragStartX !== null) {
      setDragCurrentX(Math.min(PAD_LEFT + plotWidth, Math.max(PAD_LEFT, x)));
    }
  };

  const handlePointerUp = () => {
    if (dragStartX !== null && dragCurrentX !== null) {
      const leftX = Math.min(dragStartX, dragCurrentX);
      const rightX = Math.max(dragStartX, dragCurrentX);
      if (rightX - leftX >= 14) {
        const nextFrom = new Date(xToMs(leftX)).toISOString();
        const nextTo = new Date(xToMs(rightX)).toISOString();
        onZoomRangeChange({ from: nextFrom, to: nextTo });
      }
    }
    setDragStartX(null);
    setDragCurrentX(null);
  };

  const handlePointerLeave = () => {
    setHoverMs(null);
    if (dragStartX !== null) {
      setDragStartX(null);
      setDragCurrentX(null);
    }
  };

  const handleZoomIn = () => {
    const quarter = spanMs * 0.25;
    if (spanMs <= 20_000) return;
    onZoomRangeChange({
      from: new Date(minMs + quarter).toISOString(),
      to: new Date(maxMs - quarter).toISOString(),
    });
  };

  const handleZoomOut = () => {
    const half = spanMs * 0.5;
    const nowMs = Date.now();
    const nextTo = Math.min(nowMs, maxMs + half);
    const nextFrom = minMs - half;
    onZoomRangeChange({
      from: new Date(nextFrom).toISOString(),
      to: new Date(nextTo).toISOString(),
    });
  };

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((frac) => {
    const value = minVal + (1 - frac) * valRange;
    return {
      value,
      y: PAD_TOP + frac * PLOT_H,
    };
  });

  const xTickFracs =
    svgWidth >= 820 ? [0, 0.2, 0.4, 0.6, 0.8, 1] : [0, 0.25, 0.5, 0.75, 1];
  const xTicks = xTickFracs.map((frac) => {
    const ms = minMs + frac * spanMs;
    return {
      ms,
      x: PAD_LEFT + frac * plotWidth,
      label: formatAxisTime(ms, spanMs),
    };
  });

  const { tooltipTimestampMs, hoveredReadouts } = useMemo(() => {
    if (hoverMs === null) {
      return { tooltipTimestampMs: null, hoveredReadouts: [] };
    }
    const cursorX = PAD_LEFT + ((hoverMs - minMs) / spanMs) * plotWidth;

    // 1. Find the single nearest on-screen timestamp within HOVER_SNAP_PX of cursor
    let anchorMs: number | null = null;
    let bestAnchorDx = Number.POSITIVE_INFINITY;
    for (const s of orderedSeries) {
      for (const pt of s.points) {
        const ptMs = Date.parse(pt.recordedAt);
        if (!Number.isFinite(ptMs)) continue;
        const ptX = PAD_LEFT + ((ptMs - minMs) / spanMs) * plotWidth;
        if (ptX < PAD_LEFT || ptX > PAD_LEFT + plotWidth) continue;
        const dx = Math.abs(ptX - cursorX);
        if (dx <= HOVER_SNAP_PX && dx < bestAnchorDx) {
          bestAnchorDx = dx;
          anchorMs = ptMs;
        }
      }
    }

    if (anchorMs === null) {
      return { tooltipTimestampMs: null, hoveredReadouts: [] };
    }

    // 2. Include ONLY series that actually have a reading at the anchor timestamp
    //    (within TIMESTAMP_MATCH_MS) so sparse/dense lines never mix different timestamps.
    const matched = orderedSeries
      .map((s) => {
        if (s.points.length === 0) return null;
        let closest: (typeof s.points)[number] | null = null;
        let closestMs = 0;
        let bestDiffMs = Number.POSITIVE_INFINITY;
        for (const pt of s.points) {
          const ptMs = Date.parse(pt.recordedAt);
          if (!Number.isFinite(ptMs)) continue;
          const diffMs = Math.abs(ptMs - anchorMs);
          if (diffMs <= TIMESTAMP_MATCH_MS && diffMs < bestDiffMs) {
            bestDiffMs = diffMs;
            closest = pt;
            closestMs = ptMs;
          }
        }
        if (!closest) return null;
        const ptX = PAD_LEFT + ((closestMs - minMs) / spanMs) * plotWidth;
        if (ptX < PAD_LEFT || ptX > PAD_LEFT + plotWidth) return null;
        const key = `${s.deviceId}:${s.metric}`;
        return {
          key,
          label: `${s.deviceName} · ${s.metric}`,
          value: closest.value,
          unit: closest.unit ?? "",
          recordedAt: closest.recordedAt,
          recordedMs: closestMs,
          x: ptX,
          y: PAD_TOP + (1 - (closest.value - minVal) / valRange) * PLOT_H,
          tone: (seriesTones.get(key) ?? "accent") as SeriesTone,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);

    return {
      tooltipTimestampMs: matched.length > 0 ? anchorMs : null,
      hoveredReadouts: matched,
    };
  }, [
    hoverMs,
    orderedSeries,
    seriesTones,
    minMs,
    spanMs,
    plotWidth,
    minVal,
    valRange,
  ]);

  const hoverX =
    tooltipTimestampMs !== null
      ? toX(tooltipTimestampMs)
      : hoverMs !== null
        ? toX(hoverMs)
        : null;
  const showTooltip =
    hoverX !== null &&
    dragStartX === null &&
    tooltipTimestampMs !== null &&
    hoveredReadouts.length > 0;

  const tooltipStyle: CSSProperties | undefined =
    showTooltip && hoverX !== null
      ? hoverX > PAD_LEFT + plotWidth * 0.55
        ? {
            right: `${Math.max(8, Math.round(svgWidth - hoverX + 12))}px`,
            top: `${PAD_TOP + 6}px`,
          }
        : {
            left: `${Math.min(Math.max(PAD_LEFT + 6, Math.round(hoverX + 12)), Math.max(PAD_LEFT + 6, svgWidth - 200))}px`,
            top: `${PAD_TOP + 6}px`,
          }
      : undefined;

  const aggregateStats = useMemo(() => {
    if (orderedSeries.length === 0) return null;
    if (orderedSeries.length === 1) {
      return orderedSeries[0]!.stats;
    }
    const allPoints = orderedSeries.flatMap((s) => s.points);
    if (allPoints.length === 0) return null;
    const values = allPoints.map((p) => p.value);
    const sum = values.reduce((acc, v) => acc + v, 0);
    const sorted = allPoints
      .slice()
      .sort((a, b) => Date.parse(a.recordedAt) - Date.parse(b.recordedAt));
    const latest = sorted[sorted.length - 1]!;
    return {
      metric: "combined",
      unit: unitLabel || null,
      count: allPoints.length,
      min: Math.min(...values),
      max: Math.max(...values),
      avg: sum / values.length,
      latest: latest.value,
      latestAt: latest.recordedAt,
    };
  }, [orderedSeries, unitLabel]);

  const selectionRect =
    dragStartX !== null && dragCurrentX !== null
      ? {
          x: Math.min(dragStartX, dragCurrentX),
          width: Math.abs(dragCurrentX - dragStartX),
        }
      : null;

  return (
    <div className="chart-panel" data-testid="telemetry-chart">
      <div className="chart-panel__header">
        <div>
          <h3 className="chart-panel__title">{title}</h3>
          {subtitle ? <p className="chart-panel__sub">{subtitle}</p> : null}
        </div>

        <div className="chart-panel__controls">
          <div
            className="window-selector"
            role="group"
            aria-label="Time window"
          >
            {TIME_WINDOWS.map((win) => (
              <button
                key={win}
                type="button"
                className={`window-btn${!zoomRange && activeWindow === win ? " window-btn--active" : ""}`}
                aria-pressed={!zoomRange && activeWindow === win}
                onClick={() => {
                  onZoomRangeChange(null);
                  onWindowChange(win);
                }}
              >
                {win}
              </button>
            ))}
          </div>

          <div className="zoom-controls" role="group" aria-label="Chart zoom">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={handleZoomIn}
              aria-label="Zoom in time range"
            >
              Zoom In
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={handleZoomOut}
              aria-label="Zoom out time range"
            >
              Zoom Out
            </Button>
            {zoomRange ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => onZoomRangeChange(null)}
              >
                Reset Zoom
              </Button>
            ) : null}
          </div>
        </div>
      </div>

      {zoomRange ? (
        <div className="chart-zoom-banner">
          <Badge tone="accent" size="sm">
            Zoomed Window
          </Badge>
          <span className="pg-mono chart-zoom-banner__range">
            {formatAxisTime(minMs, spanMs)} → {formatAxisTime(maxMs, spanMs)}
          </span>
          <span className="chart-zoom-banner__hint">
            Drag on chart to zoom further or click Reset Zoom
          </span>
        </div>
      ) : (
        <div className="chart-zoom-banner">
          <span className="chart-zoom-banner__hint">
            Drag horizontally across the chart to zoom into any sub-interval
            {loading ? " · Refreshing..." : ""}
          </span>
        </div>
      )}

      <div className="chart-svg-wrap">
        <div ref={stageRef} className="chart-svg-stage">
          {totalPoints === 0 ? (
            <div className="chart-empty">
              <p>{emptyMessage}</p>
            </div>
          ) : (
            <>
              <svg
                ref={svgRef}
                role="img"
                aria-label={`${title} time-series chart with ${totalPoints} telemetry points`}
                viewBox={`0 0 ${svgWidth} ${SVG_HEIGHT}`}
                className="chart-svg"
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerLeave={handlePointerLeave}
              >
                <defs>
                  <clipPath id={`${chartId}-clip`}>
                    <rect
                      x={PAD_LEFT}
                      y={PAD_TOP}
                      width={plotWidth}
                      height={PLOT_H}
                    />
                  </clipPath>
                </defs>

                {/* Horizontal Grid Lines & Y Labels */}
                {yTicks.map((tick, idx) => (
                  <g key={idx}>
                    <line
                      x1={PAD_LEFT}
                      x2={PAD_LEFT + plotWidth}
                      y1={tick.y}
                      y2={tick.y}
                      className="chart-grid-line"
                    />
                    <text
                      x={PAD_LEFT - 8}
                      y={tick.y + 4}
                      textAnchor="end"
                      className="chart-axis-text"
                    >
                      {formatNumber(tick.value)}
                      {unitLabel ? ` ${unitLabel}` : ""}
                    </text>
                  </g>
                ))}

                {/* X Axis Labels */}
                {xTicks.map((tick, idx) => (
                  <g key={idx}>
                    <line
                      x1={tick.x}
                      x2={tick.x}
                      y1={PAD_TOP + PLOT_H}
                      y2={PAD_TOP + PLOT_H + 5}
                      className="chart-grid-line"
                    />
                    <text
                      x={tick.x}
                      y={SVG_HEIGHT - 10}
                      textAnchor={
                        idx === 0
                          ? "start"
                          : idx === xTicks.length - 1
                            ? "end"
                            : "middle"
                      }
                      className="chart-axis-text"
                    >
                      {tick.label}
                    </text>
                  </g>
                ))}

                {/* Alert Threshold Lines */}
                <g clipPath={`url(#${chartId}-clip)`}>
                  {alertRules
                    .filter((rule) => rule.enabled)
                    .map((rule) => {
                      const y = toY(rule.threshold);
                      return (
                        <g key={rule.id}>
                          <line
                            x1={PAD_LEFT}
                            x2={PAD_LEFT + plotWidth}
                            y1={y}
                            y2={y}
                            className={`chart-threshold-line chart-threshold-line--${rule.severity.toLowerCase()}`}
                          />
                          <text
                            x={PAD_LEFT + 6}
                            y={Math.max(PAD_TOP + 12, y - 5)}
                            textAnchor="start"
                            className="chart-threshold-label"
                          >
                            {rule.name} ({rule.threshold}
                            {unitLabel})
                          </text>
                        </g>
                      );
                    })}

                  {/* Telemetry Series Paths & Points */}
                  {orderedSeries.map((s) => {
                    const key = `${s.deviceId}:${s.metric}`;
                    const tone = seriesTones.get(key) ?? "accent";
                    const coords = s.points.map((pt) => ({
                      id: pt.id,
                      x: Number(toX(Date.parse(pt.recordedAt)).toFixed(2)),
                      y: Number(toY(pt.value).toFixed(2)),
                    }));
                    if (coords.length === 0) return null;
                    const d = coords
                      .map((pt, i) => `${i === 0 ? "M" : "L"} ${pt.x} ${pt.y}`)
                      .join(" ");
                    const last = coords[coords.length - 1]!;
                    return (
                      <g
                        key={key}
                        className={`chart-series chart-series--${tone}`}
                      >
                        {coords.length > 1 ? (
                          <path d={d} className="chart-series__line" />
                        ) : null}
                        {coords.map((pt) => (
                          <circle
                            key={pt.id}
                            cx={pt.x}
                            cy={pt.y}
                            r={coords.length <= 25 ? 3 : 2}
                            className="chart-series__point"
                          />
                        ))}
                        <circle
                          cx={last.x}
                          cy={last.y}
                          r={4.5}
                          className="chart-series__latest"
                        />
                      </g>
                    );
                  })}

                  {/* Hover Crosshair & Active Points */}
                  {hoverX !== null && dragStartX === null ? (
                    <>
                      <line
                        x1={hoverX}
                        x2={hoverX}
                        y1={PAD_TOP}
                        y2={PAD_TOP + PLOT_H}
                        className="chart-crosshair"
                      />
                      {hoveredReadouts.map((item) => (
                        <g
                          key={`hover-${item.key}`}
                          className={`chart-series chart-series--${item.tone}`}
                        >
                          <circle
                            cx={item.x}
                            cy={item.y}
                            r={5.5}
                            className="chart-series__hover-dot"
                          />
                        </g>
                      ))}
                    </>
                  ) : null}

                  {/* Drag-to-Zoom Selection Band */}
                  {selectionRect && selectionRect.width > 2 ? (
                    <rect
                      x={selectionRect.x}
                      y={PAD_TOP}
                      width={selectionRect.width}
                      height={PLOT_H}
                      className="chart-brush"
                    />
                  ) : null}
                </g>
              </svg>

              {/* Floating Hover Tooltip (zero layout shift) */}
              {showTooltip && tooltipTimestampMs !== null ? (
                <div
                  className="chart-tooltip"
                  style={tooltipStyle}
                  role="status"
                  aria-live="off"
                >
                  <div className="pg-mono chart-tooltip__time">
                    {formatTooltipTime(tooltipTimestampMs, spanMs)}
                  </div>
                  <div className="chart-tooltip__list">
                    {hoveredReadouts.map((item) => (
                      <div key={item.key} className="chart-tooltip__row">
                        <span className="chart-tooltip__label">
                          <span
                            className={`chart-legend-dot chart-legend-dot--${item.tone}`}
                          />
                          <span className="chart-tooltip__name">
                            {item.label}
                          </span>
                        </span>
                        <strong className="chart-tooltip__value">
                          {formatNumber(item.value)}
                          {item.unit}
                        </strong>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </>
          )}
        </div>
      </div>

      {/* Legend & Summary Stats */}
      <div className="chart-footer">
        <div className="chart-legend">
          {orderedSeries.map((s) => {
            const key = `${s.deviceId}:${s.metric}`;
            const tone = seriesTones.get(key) ?? "accent";
            return (
              <span key={key} className="chart-legend-item">
                <span className={`chart-legend-dot chart-legend-dot--${tone}`} />
                <span>
                  {s.deviceName} · <code className="pg-mono">{s.metric}</code>
                </span>
                <strong className="pg-mono">
                  {formatNumber(s.stats.latest)}
                  {s.unit ?? ""}
                </strong>
              </span>
            );
          })}
        </div>

        {aggregateStats ? (
          <div className="chart-stats pg-mono" aria-label="Telemetry summary statistics">
            <span>
              Min {formatNumber(aggregateStats.min)}
              {aggregateStats.unit ?? ""}
            </span>
            <span>
              Avg {formatNumber(aggregateStats.avg)}
              {aggregateStats.unit ?? ""}
            </span>
            <span>
              Max {formatNumber(aggregateStats.max)}
              {aggregateStats.unit ?? ""}
            </span>
            <span>{aggregateStats.count} pts</span>
          </div>
        ) : null}
      </div>
    </div>
  );
}
