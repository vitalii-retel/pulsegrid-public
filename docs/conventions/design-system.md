# Design System & Theming Conventions

PulseGrid treats its Design System as a first-class reusable package (`packages/design-system`) showcased publicly at `/design-system`.

## 1. Three-Layer Token Architecture

All visual styling is expressed through CSS custom properties split into three layers:

1. **Primitive tokens** (`--pg-raw-*`): raw palette scales (slate, cyan, emerald, amber, rose), font families (`Inter`, `JetBrains Mono`), spacing scale, radii, shadows. Never used directly inside app feature CSS.
2. **Semantic tokens** (`--pg-bg-canvas`, `--pg-bg-surface`, `--pg-bg-elevated`, `--pg-border-subtle`, `--pg-text-primary`, `--pg-text-muted`, `--pg-accent-primary`, `--pg-status-ok`, `--pg-status-warn`, `--pg-status-error`, `--pg-focus-ring`): map intent to primitives per active theme.
3. **Component tokens** (`--pg-btn-bg`, `--pg-card-radius`, `--pg-badge-warn-bg`, etc.): optional component-level overrides backed by semantic tokens.

## 2. Extensible Theme Engine

- Initial themes: **`light`**, **`dark`**, and **`system`** (resolves via `prefers-color-scheme` and reacts to OS changes live).
- Themes activate via a root attribute: `document.documentElement.dataset.theme = "dark" | "light"` (stored cleanly in `localStorage` with zero flash-of-wrong-theme via an inline bootstrap script).
- **Extensibility rule:** Adding a new theme later (e.g., `cyber`, `high-contrast`, `nord`) requires only:
  1. Adding a `[data-theme="<id>"]` semantic token block in `packages/design-system`.
  2. Registering `<id>` in the theme registry array.
  No component CSS or React JSX changes should be required.

## 3. Public `/design-system` Showcase Page

- Accessible without authentication at `/design-system` (and linked from the main navigation).
- Displays live theme switching, semantic color swatches with token names, typography scale, spacing/radius reference, and interactive component specimens (Buttons, Badges, Cards, Inputs, Status indicators, Sparklines, Alerts, Toast).
- Serves as both living documentation for engineers/AI agents and a portfolio demonstration of design-system architecture.

## 4. Shared Parity with MCP Chat Widgets

`apps/mcp-ui` widgets import the same CSS token stylesheets and lightweight primitives from `packages/design-system`, synchronizing their active theme with the host AI chat client's color scheme so embedded widgets look native in both light and dark chat UIs.

## 5. Accessibility & Motion

- Target WCAG AA contrast (`>= 4.5:1` normal text, `>= 3:1` UI graphics/large text) in every shipped theme.
- Visible `:focus-visible` outlines using `--pg-focus-ring`.
- Respect `prefers-reduced-motion: reduce` for pulsing status LEDs, chart animations, and transitions.
- Support desktop and mobile (`< 768px`) viewports without horizontal overflow.
