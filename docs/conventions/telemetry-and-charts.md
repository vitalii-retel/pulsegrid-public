# Time-Series Queries & Charting Conventions

Engineering guardrails for telemetry queries, live SSE merging, and interactive charts across `apps/api`, `apps/web`, and `apps/mcp-ui`.

## 1. Multi-Series Time-Range Queries (`apps/api`)

- **Never truncate historical spans with a global `ORDER BY recordedAt DESC LIMIT N`:** When multiple series share a single row cap, dense recent bursts push older history out of the response (causing single-zone queries to show full history while All-Zones queries appear truncated).
- **Preserve `[from, to]` coverage per series:** Fetch raw rows within `[from, to]` up to a generous safety ceiling, compute exact `stats` / `summary` (`min`, `max`, `avg`, `latest`, `count`) on the full raw dataset, and apply fair per-series downsampling (preserving first/last readings, sparse history, and min/max extrema inside dense clusters) whenever total rows exceed the response limit.
- **Deterministic response ordering:** Sort `series` by `(deviceSlug, metric)` and `summary` by `metric` so clients never see order jitter between requests.
- **Unified multi-device tick timestamps:** When a simulator or batch job emits readings across multiple devices for the same tick, stamp all devices in that tick with one shared `recordedAt` timestamp.

## 2. Client-Side Live SSE Merging (`apps/web`, `apps/mcp-ui`)

- **Retention caps must exceed API query limits:** Never slice merged client series to a smaller cap than the API response limit — otherwise the first live SSE update will abruptly chop off historical points that the query just returned.
- **Prune by sliding time window, not arbitrary point counts:** For preset windows (`15m`, `1h`, `6h`, `24h`, `7d`), advance `from` alongside `to` (`nextTo - windowSpanMs`) and drop only points that genuinely age past `from`.
- **Deterministic merge ordering:** Sort merged points by `(recordedAt, id)` and sort rebuilt `series` by `(deviceSlug, metric)` so SSE merges match API query ordering 1:1.

## 3. SVG Chart Rendering & Interaction (`apps/web`, `apps/mcp-ui`)

- **1:1 container-width SVG sizing:** Measure the plot container with `ResizeObserver` and set `viewBox` width equal to the measured CSS pixel width at a fixed height. Never combine a fixed `viewBox` with CSS `max-height`, which causes left/right SVG letterboxing and breaks pointer-to-data math.
- **Accurate pointer coordinates:** Map pointer `clientX` into SVG user space via `svg.getScreenCTM()` (with a `getBoundingClientRect()` fallback for non-browser test environments like JSDOM).
- **Identity-bound series colors:** Never assign line/legend colors solely by array index (`idx % N`), which causes devices to swap colors when series enter, leave, or reorder. Bind each `(deviceId, metric)` stream to a sticky, collision-minimizing semantic `--pg-*` tone.
- **Zero-layout-shift hover tooltips:** Render hover details as a floating overlay (`position: absolute; pointer-events: none`) inside the chart stage, flipping left/right near edges and hiding while drag-brushing. Never mount hover bars in document flow below or above the chart.
- **Proximity-gated, single-timestamp tooltips:** Only display the hover tooltip when the pointer is close to an actual on-screen point (e.g., within `20px`). Snap to that single anchor timestamp and include **only** series that actually have a reading at that timestamp (`±1s`) — never mix values from minutes-away timestamps under one header.
