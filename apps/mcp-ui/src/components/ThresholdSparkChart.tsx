import type { AlertRuleSummary, TelemetrySeries } from "@pulsegrid/shared";

export interface ThresholdSparkChartProps {
  series: TelemetrySeries;
  rules: readonly AlertRuleSummary[];
}

function formatVal(value: number, unit: string | null): string {
  const num = Number.isInteger(value) ? String(value) : value.toFixed(1);
  return unit ? `${num}${unit}` : num;
}

export function ThresholdSparkChart({
  series,
  rules,
}: ThresholdSparkChartProps) {
  const points = series.points;
  const matchingRules = rules.filter(
    (r) => r.enabled && r.metric === series.metric,
  );

  if (points.length === 0) {
    return (
      <div className="pg-widget-empty">
        No telemetry readings in this window for{" "}
        <span className="pg-mono">{series.metric}</span>.
      </div>
    );
  }

  const width = 440;
  const height = 110;
  const padX = 8;
  const padY = 12;

  const values = points.map((p) => p.value);
  const ruleValues = matchingRules.map((r) => r.threshold);
  const allValues = [...values, ...ruleValues];
  let minVal = Math.min(...allValues);
  let maxVal = Math.max(...allValues);
  if (minVal === maxVal) {
    minVal -= 1;
    maxVal += 1;
  } else {
    const pad = (maxVal - minVal) * 0.1;
    minVal -= pad;
    maxVal += pad;
  }

  const xFor = (idx: number) =>
    points.length === 1
      ? width / 2
      : padX + (idx / (points.length - 1)) * (width - padX * 2);
  const yFor = (val: number) =>
    height - padY - ((val - minVal) / (maxVal - minVal)) * (height - padY * 2);

  const linePath = points
    .map((pt, idx) => `${idx === 0 ? "M" : "L"}${xFor(idx).toFixed(1)},${yFor(pt.value).toFixed(1)}`)
    .join(" ");

  const areaPath = `${linePath} L${xFor(points.length - 1).toFixed(1)},${(height - padY).toFixed(1)} L${xFor(0).toFixed(1)},${(height - padY).toFixed(1)} Z`;

  const lastPt = points[points.length - 1]!;
  const isBreaching = matchingRules.some((rule) => {
    switch (rule.operator) {
      case "GT":
        return lastPt.value > rule.threshold;
      case "GTE":
        return lastPt.value >= rule.threshold;
      case "LT":
        return lastPt.value < rule.threshold;
      case "LTE":
        return lastPt.value <= rule.threshold;
    }
  });

  const strokeColor = isBreaching
    ? "var(--pg-status-error)"
    : "var(--pg-accent-primary)";

  return (
    <div className="pg-widget-chart-box" data-testid="widget-threshold-chart">
      <div className="pg-widget-chart-meta">
        <span className="pg-mono">
          {series.metric}
          {series.unit ? ` (${series.unit})` : ""}
        </span>
        <span className="pg-mono">
          min {formatVal(series.stats.min, series.unit)} · avg{" "}
          {formatVal(series.stats.avg, series.unit)} · max{" "}
          {formatVal(series.stats.max, series.unit)}
        </span>
      </div>

      {matchingRules.length > 0 ? (
        <div className="pg-widget-chart-meta">
          {matchingRules.map((rule) => (
            <span
              key={rule.id}
              className="pg-mono"
              style={{
                color:
                  rule.severity === "CRITICAL"
                    ? "var(--pg-status-error)"
                    : "var(--pg-status-warn)",
              }}
            >
              --- {rule.name} ({rule.threshold}
              {series.unit ?? ""})
            </span>
          ))}
        </div>
      ) : null}

      <svg
        className="pg-widget-chart-svg"
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={`${series.metric} telemetry trend chart with latest reading ${formatVal(series.stats.latest, series.unit)}`}
      >
        <path d={areaPath} fill={strokeColor} fillOpacity="0.12" />

        {matchingRules.map((rule) => {
          const y = yFor(rule.threshold);
          const ruleColor =
            rule.severity === "CRITICAL"
              ? "var(--pg-status-error)"
              : "var(--pg-status-warn)";
          return (
            <line
              key={rule.id}
              x1={padX}
              x2={width - padX}
              y1={y}
              y2={y}
              stroke={ruleColor}
              strokeWidth="1.25"
              strokeDasharray="4 4"
              vectorEffect="non-scaling-stroke"
            />
          );
        })}

        <path
          d={linePath}
          fill="none"
          stroke={strokeColor}
          strokeWidth="2.2"
          strokeLinejoin="round"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />

        <circle
          cx={xFor(points.length - 1)}
          cy={yFor(lastPt.value)}
          r="3.8"
          fill={strokeColor}
        />
      </svg>
    </div>
  );
}
