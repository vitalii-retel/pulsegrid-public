import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import "@testing-library/jest-dom/vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  THEME_STORAGE_KEY,
  ThemeProvider,
  ThemeSwitch,
  buildThemeBootstrapScript,
  registerTheme,
  resetThemeRegistry,
  useTheme,
} from "../index.js";

type MatchMediaListener = (event: MediaQueryListEvent) => void;

function createMockMatchMedia(initialMatches: boolean) {
  let matches = initialMatches;
  const listeners = new Set<MatchMediaListener>();

  const mql = {
    get matches() {
      return matches;
    },
    media: "(prefers-color-scheme: dark)",
    onchange: null,
    addEventListener: vi.fn((_event: string, cb: MatchMediaListener) => {
      listeners.add(cb);
    }),
    removeEventListener: vi.fn((_event: string, cb: MatchMediaListener) => {
      listeners.delete(cb);
    }),
    addListener: vi.fn((cb: MatchMediaListener) => {
      listeners.add(cb);
    }),
    removeListener: vi.fn((cb: MatchMediaListener) => {
      listeners.delete(cb);
    }),
    dispatchEvent: vi.fn(),
  } as unknown as MediaQueryList;

  const setMatches = (next: boolean) => {
    matches = next;
    const event = { matches: next, media: mql.media } as MediaQueryListEvent;
    for (const cb of listeners) {
      cb(event);
    }
  };

  return { mql, setMatches };
}

function ThemeProbe() {
  const { preference, resolvedTheme } = useTheme();
  return (
    <div>
      <ThemeSwitch />
      <span data-testid="pref">{preference}</span>
      <span data-testid="resolved">{resolvedTheme}</span>
    </div>
  );
}

describe("Design System extensible theme engine", () => {
  beforeEach(() => {
    window.localStorage.clear();
    delete document.documentElement.dataset.theme;
    delete document.documentElement.dataset.themePreference;
    resetThemeRegistry();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    resetThemeRegistry();
  });

  it("supports light, dark, and system modes with persistence, pre-paint bootstrap, live OS reaction, and token-driven theme extensibility", async () => {
    const user = userEvent.setup();
    const { mql, setMatches } = createMockMatchMedia(false);
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: vi.fn(() => mql),
    });

    const { unmount } = render(
      <ThemeProvider>
        <ThemeProbe />
      </ThemeProvider>,
    );

    // Defaults to system -> light when OS prefers light
    expect(screen.getByTestId("pref")).toHaveTextContent("system");
    expect(screen.getByTestId("resolved")).toHaveTextContent("light");
    expect(document.documentElement.dataset.theme).toBe("light");

    // Reacts live to OS color-scheme change while in system mode
    act(() => {
      setMatches(true);
    });
    expect(screen.getByTestId("resolved")).toHaveTextContent("dark");
    expect(document.documentElement.dataset.theme).toBe("dark");

    // Switching to explicit dark persists across reloads
    await user.click(screen.getByRole("button", { name: "Dark" }));
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
    expect(document.documentElement.dataset.theme).toBe("dark");

    // Simulate reload: reset DOM attribute, run inline pre-paint bootstrap script before React mounts
    unmount();
    delete document.documentElement.dataset.theme;
    delete document.documentElement.dataset.themePreference;

    const bootstrapScript = buildThemeBootstrapScript();
    new Function(bootstrapScript)();
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(document.documentElement.dataset.themePreference).toBe("dark");

    // Remount picks up persisted preference immediately
    render(
      <ThemeProvider>
        <ThemeProbe />
      </ThemeProvider>,
    );
    expect(screen.getByTestId("pref")).toHaveTextContent("dark");
    expect(screen.getByTestId("resolved")).toHaveTextContent("dark");

    // Extensibility: registering a new theme surfaces it in ThemeSwitch and activates [data-theme] without component edits
    act(() => {
      registerTheme({
        id: "high-contrast",
        label: "High Contrast",
        colorScheme: "dark",
      });
    });

    const customThemeBtn = screen.getByRole("button", {
      name: "High Contrast",
    });
    await user.click(customThemeBtn);
    expect(screen.getByTestId("pref")).toHaveTextContent("high-contrast");
    expect(screen.getByTestId("resolved")).toHaveTextContent("high-contrast");
    expect(document.documentElement.dataset.theme).toBe("high-contrast");
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe(
      "high-contrast",
    );

    // Guardrail: semantic, component, and UI stylesheets contain zero raw hex color values
    const currentDir = path.dirname(fileURLToPath(import.meta.url));
    const stylesDir = path.resolve(currentDir, "../../styles");
    const hexPattern = /#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/;
    for (const file of ["semantic.css", "components.css", "primitives-ui.css"]) {
      const css = readFileSync(path.join(stylesDir, file), "utf8");
      expect(css, `${file} must not hardcode raw hex colors`).not.toMatch(
        hexPattern,
      );
    }
  });
});
