# `packages/design-system`

`@pulsegrid/design-system` provides PulseGrid's 3-layer CSS custom property token system (`primitive → semantic → component`), extensible `[data-theme]` engine (`light`, `dark`, `system`, plus runtime registration for additional themes), and accessible React UI primitives shared across `apps/web` and `apps/mcp-ui`.

## Usage

Import the token and primitive stylesheet once at the app root:

```ts
import "@pulsegrid/design-system/styles.css";
```

Wrap your app in `ThemeProvider` and `ToastProvider`, and inline `buildThemeBootstrapScript()` in `index.html` to eliminate flash-of-wrong-theme.

## Extending Themes

To add a new theme (for example `high-contrast` or `nord`):
1. Define a `[data-theme="<id>"]` block overriding Layer 2 semantic `--pg-*` tokens.
2. Register the theme with `registerTheme({ id, label, colorScheme })`.

No component CSS or React JSX changes are required.
