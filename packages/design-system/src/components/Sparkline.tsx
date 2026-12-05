import { useId } from "react";

export type SparklineTone = "accent" | "ok" | "warn" | "error";

export interface SparklineProps {
  data: readonly number[];
  tone?: SparklineTone;
  threshold?: number;
  height?: number;
  width?: number;
  showArea?: boolean;
  showBaseline?: boolean;
  ariaLabel?: string;
  className?: string;
}

export function Sparkline({
  data,
  tone = "accent",
  threshold,
  height = 48,
  width = 220,
  showArea = true,
  showBaseline = true,
  ariaLabel,
  className = "",
}: SparklineProps) {
  const gradientId = useId();
  const padX = 4;
  const padY = 5;
  const innerW = Math.max(1, width - padX * 2);
  const innerH = Math.max(1, height - padY * 2);

  if (data.length === 0) {
    return (
      <svg
        role="img"
        aria-label={ariaLabel ?? "Empty telemetry sparkline"}
        viewBox={`0 0 ${width} ${height}`}
        className={`pg-sparkline pg-sparkline--${tone} ${className}`.trim()}
        style={{ height }}
      >
        <line
          className="pg-sparkline__baseline"
          x1={padX}
          x2={width - padX}
          y1={height / 2}
          y2={height / 2}
        />
      </svg>
    );
  }

  const allValues = threshold !== undefined ? [...data, threshold] : data;
  const min = Math.min(...allValues);
  const max = Math.max(...allValues);
  const range = max - min || 1;
  const stepX = data.length > 1 ? innerW / (data.length - 1) : 0;

  const toY = (value: number) =>
    Number((padY + (1 - (value - min) / range) * innerH).toFixed(2));

  const coords = data.map((value, idx) => ({
    x: Number((padX + idx * stepX).toFixed(2)),
    y: toY(value),
  }));

  const linePath = coords
    .map((pt, i) => `${i === 0 ? "M" : "L"} ${pt.x} ${pt.y}`)
    .join(" ");

  const first = coords[0]!;
  const last = coords[coords.length - 1]!;
  const baselineY = height - padY;
  const areaPath = `${linePath} L ${last.x} ${baselineY} L ${first.x} ${baselineY} Z`;
  const thresholdY = threshold !== undefined ? toY(threshold) : null;

  const dataMin = Math.min(...data);
  const dataMax = Math.max(...data);
  const latest = data[data.length - 1]!;
  const computedLabel =
    ariaLabel ??
    `Telemetry sparkline with ${data.length} points, min ${dataMin}, max ${dataMax}, latest ${latest}${threshold !== undefined ? `, threshold ${threshold}` : ""}`;

  return (
    <svg
      role="img"
      aria-label={computedLabel}
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      className={`pg-sparkline pg-sparkline--${tone} ${className}`.trim()}
      style={{ height }}
    >
      {showArea && data.length > 1 ? (
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="currentColor" stopOpacity="0.22" />
            <stop offset="100%" stopColor="currentColor" stopOpacity="0.02" />
          </linearGradient>
        </defs>
      ) : null}
      {showBaseline ? (
        <line
          className="pg-sparkline__baseline"
          x1={padX}
          x2={width - padX}
          y1={baselineY}
          y2={baselineY}
        />
      ) : null}
      {thresholdY !== null ? (
        <line
          className="pg-sparkline__threshold"
          x1={padX}
          x2={width - padX}
          y1={thresholdY}
          y2={thresholdY}
        />
      ) : null}
      {showArea && data.length > 1 ? (
        <path d={areaPath} fill={`url(#${gradientId})`} />
      ) : null}
      <path className="pg-sparkline__line" d={linePath} />
      <circle
        className="pg-sparkline__dot"
        cx={last.x}
        cy={last.y}
        r={3.5}
      />
    </svg>
  );
}
