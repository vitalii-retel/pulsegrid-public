import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { TelemetrySeries } from "@pulsegrid/shared";
import { TelemetryChart } from "./TelemetryChart.js";

describe("TelemetryChart user interactions", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  function buildMixedDensitySeries(): {
    fromIso: string;
    toIso: string;
    series: TelemetrySeries[];
  } {
    // 6-hour span: 12:00 -> 18:00
    const fromMs = Date.parse("2026-12-05T12:00:00.000Z");
    const toMs = Date.parse("2026-12-05T18:00:00.000Z");
    const sharedTs = new Date(Date.parse("2026-12-05T13:00:00.000Z")).toISOString();
    const denseOnlyTs = new Date(Date.parse("2026-12-05T17:30:00.000Z")).toISOString();

    const series: TelemetrySeries[] = [
      {
        deviceId: "dev_dense",
        deviceSlug: "esp32-dense",
        deviceName: "esp32-dense",
        location: "Bench",
        metric: "temperature_c",
        unit: "°C",
        stats: {
          metric: "temperature_c",
          unit: "°C",
          count: 2,
          min: 62,
          max: 81.5,
          avg: 71.75,
          latest: 81.5,
          latestAt: denseOnlyTs,
        },
        points: [
          {
            id: "d1",
            workspaceId: "ws_1",
            deviceId: "dev_dense",
            deviceSlug: "esp32-dense",
            deviceName: "esp32-dense",
            location: "Bench",
            metric: "temperature_c",
            value: 62,
            unit: "°C",
            recordedAt: sharedTs,
          },
          {
            id: "d2",
            workspaceId: "ws_1",
            deviceId: "dev_dense",
            deviceSlug: "esp32-dense",
            deviceName: "esp32-dense",
            location: "Bench",
            metric: "temperature_c",
            value: 81.5,
            unit: "°C",
            recordedAt: denseOnlyTs,
          },
        ],
      },
      {
        deviceId: "dev_sparse",
        deviceSlug: "edge-sparse",
        deviceName: "edge-sparse",
        location: "EU Edge",
        metric: "rtt_ms",
        unit: "ms",
        stats: {
          metric: "rtt_ms",
          unit: "ms",
          count: 1,
          min: 14.2,
          max: 14.2,
          avg: 14.2,
          latest: 14.2,
          latestAt: sharedTs,
        },
        points: [
          {
            id: "s1",
            workspaceId: "ws_1",
            deviceId: "dev_sparse",
            deviceSlug: "edge-sparse",
            deviceName: "edge-sparse",
            location: "EU Edge",
            metric: "rtt_ms",
            value: 14.2,
            unit: "ms",
            recordedAt: sharedTs,
          },
        ],
      },
    ];

    return {
      fromIso: new Date(fromMs).toISOString(),
      toIso: new Date(toMs).toISOString(),
      series,
    };
  }

  it("hides tooltip in empty gaps, shows only matching-timestamp series on mixed-density data, and switches windows as a user", async () => {
    const { fromIso, toIso, series } = buildMixedDensitySeries();
    const onWindowChange = vi.fn();
    const onZoomRangeChange = vi.fn();

    render(
      <TelemetryChart
        title="Workspace Fleet Telemetry"
        series={series}
        window="6h"
        onWindowChange={onWindowChange}
        zoomRange={null}
        onZoomRangeChange={onZoomRangeChange}
        fromIso={fromIso}
        toIso={toIso}
      />,
    );

    const svg = screen.getByRole("img", {
      name: /Workspace Fleet Telemetry time-series chart/i,
    });

    // Mock 1:1 SVG bounding box matching default 800x260 viewBox
    vi.spyOn(svg, "getBoundingClientRect").mockReturnValue({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 800,
      bottom: 260,
      width: 800,
      height: 260,
      toJSON: () => ({}),
    });

    // Helper: compute exact x pixel for a timestamp in [12:00, 18:00] with PAD_LEFT=58, PAD_RIGHT=16 (plotWidth=726)
    const fromMs = Date.parse(fromIso);
    const spanMs = Date.parse(toIso) - fromMs;
    const xFor = (iso: string) =>
      58 + ((Date.parse(iso) - fromMs) / spanMs) * 726;

    // 1. Hover in the empty 3-hour gap (15:00) -> NO tooltip appears
    fireEvent.pointerMove(svg, {
      clientX: xFor("2026-12-05T15:00:00.000Z"),
      clientY: 120,
    });
    expect(screen.queryByRole("status")).not.toBeInTheDocument();

    // 2. Hover at 17:30 where ONLY esp32-dense has a reading -> tooltip shows esp32-dense ONLY (excludes edge-sparse)
    fireEvent.pointerMove(svg, {
      clientX: xFor("2026-12-05T17:30:00.000Z"),
      clientY: 120,
    });
    const denseTooltip = screen.getByRole("status");
    expect(denseTooltip).toHaveTextContent("esp32-dense");
    expect(denseTooltip).toHaveTextContent("81.5°C");
    expect(denseTooltip).not.toHaveTextContent("edge-sparse");

    // 3. Hover at 13:00 where BOTH devices have a reading -> tooltip shows BOTH devices
    fireEvent.pointerMove(svg, {
      clientX: xFor("2026-12-05T13:00:00.000Z"),
      clientY: 120,
    });
    const sharedTooltip = screen.getByRole("status");
    expect(sharedTooltip).toHaveTextContent("esp32-dense");
    expect(sharedTooltip).toHaveTextContent("62.0°C");
    expect(sharedTooltip).toHaveTextContent("edge-sparse");
    expect(sharedTooltip).toHaveTextContent("14.2ms");

    // 4. Leaving the chart hides the tooltip
    fireEvent.pointerLeave(svg);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();

    // 5. Clicking time window button notifies parent
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "1h" }));
    expect(onZoomRangeChange).toHaveBeenCalledWith(null);
    expect(onWindowChange).toHaveBeenCalledWith("1h");
  });
});
