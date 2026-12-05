import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ThemeProvider, ToastProvider } from "@pulsegrid/design-system";
import { AppRoutes } from "../App.js";

describe("Public /design-system showcase page", () => {
  beforeEach(() => {
    window.localStorage.clear();
    delete document.documentElement.dataset.theme;
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: vi.fn(() => ({
        matches: false,
        media: "(prefers-color-scheme: dark)",
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
      })),
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("TEST-ds-showcase-page: renders unauthenticated /design-system with live theme switching, token swatches, typography, and interactive primitives", async () => {
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    const user = userEvent.setup();

    render(
      <ThemeProvider>
        <ToastProvider>
          <MemoryRouter initialEntries={["/design-system"]}>
            <AppRoutes />
          </MemoryRouter>
        </ToastProvider>
      </ThemeProvider>,
    );

    // Accessible without authentication
    expect(
      screen.getByRole("heading", { name: "PulseGrid Design System" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Public Showcase")).toBeInTheDocument();

    // Design System link lives in the footer rather than primary header nav
    const primaryNav = screen.getByRole("navigation", { name: "Primary" });
    expect(primaryNav).not.toHaveTextContent("Design System");
    const footer = screen.getByRole("contentinfo");
    const footerLink = screen.getByRole("link", { name: "Design System" });
    expect(footer).toContainElement(footerLink);
    expect(footerLink).toHaveAttribute("href", "/design-system");

    // Live theme switching updates root data-theme attribute
    const darkButtons = screen.getAllByRole("button", { name: "Dark" });
    await user.click(darkButtons[0]!);
    expect(document.documentElement.dataset.theme).toBe("dark");

    const lightButtons = screen.getAllByRole("button", { name: "Light" });
    await user.click(lightButtons[0]!);
    expect(document.documentElement.dataset.theme).toBe("light");

    // Semantic color token swatches and typography specimens present
    expect(screen.getByText("--pg-bg-canvas")).toBeInTheDocument();
    expect(screen.getByText("--pg-accent-primary")).toBeInTheDocument();
    expect(screen.getByText("--pg-status-ok")).toBeInTheDocument();
    expect(screen.getByText("Edge Fleet Telemetry Console")).toBeInTheDocument();

    // Interactive form controls (Input + Select + error preview)
    const slugInput = screen.getByLabelText("Device Slug");
    await user.click(screen.getByRole("button", { name: "Simulate Error" }));
    expect(slugInput).toHaveAttribute("aria-invalid", "true");

    const metricSelect = screen.getByLabelText("Alert Rule Metric");
    await user.selectOptions(metricSelect, "rack_humidity_pct");
    expect(metricSelect).toHaveValue("rack_humidity_pct");

    // Interactive accessible Tabs
    const mcpTab = screen.getByRole("tab", { name: "MCP Widget Parity" });
    await user.click(mcpTab);
    expect(mcpTab).toHaveAttribute("aria-selected", "true");
    expect(
      screen.getByText(/Embedded MCP App widgets import the exact same/i),
    ).toBeInTheDocument();

    // Interactive Toast & Telemetry Sparklines
    await user.click(
      screen.getByRole("button", { name: "Simulate Sample Tick" }),
    );
    expect(screen.getByText("Telemetry tick applied")).toBeInTheDocument();
    expect(
      screen.getByRole("img", { name: "proxmox-node-01 CPU Package sparkline" }),
    ).toBeInTheDocument();

    // Zero hardcoded raw hex colors in apps/web CSS
    const currentDir = path.dirname(fileURLToPath(import.meta.url));
    const appCss = readFileSync(
      path.resolve(currentDir, "../styles/app.css"),
      "utf8",
    );
    expect(appCss).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);

    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });
});
