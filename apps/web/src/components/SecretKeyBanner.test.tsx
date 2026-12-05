import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@pulsegrid/design-system";
import { SecretKeyBanner } from "./SecretKeyBanner.js";

describe("SecretKeyBanner user copy flow", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("copies the generated device API key to the clipboard and confirms to the user", async () => {
    const user = userEvent.setup();

    render(
      <ToastProvider>
        <SecretKeyBanner plaintextKey="pg_dev_test1234567890abcdef" />
      </ToastProvider>,
    );

    expect(
      screen.getByText("pg_dev_test1234567890abcdef"),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Copy Key" }));

    expect(await navigator.clipboard.readText()).toBe(
      "pg_dev_test1234567890abcdef",
    );
    expect(
      await screen.findByRole("button", { name: "Copied!" }),
    ).toBeInTheDocument();
    expect(await screen.findByText("API key copied")).toBeInTheDocument();
  });
});
