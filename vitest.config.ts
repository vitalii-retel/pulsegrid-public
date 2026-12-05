import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "node:path";
import { fileURLToPath } from "node:url";

const currentDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@pulsegrid/shared": path.resolve(
        currentDir,
        "packages/shared/src/index.ts",
      ),
      "@pulsegrid/design-system/styles.css": path.resolve(
        currentDir,
        "packages/design-system/styles/index.css",
      ),
      "@pulsegrid/design-system": path.resolve(
        currentDir,
        "packages/design-system/src/index.ts",
      ),
    },
  },
  test: {
    globals: false,
    environment: "jsdom",
    setupFiles: ["./vitest.setup.ts"],
    include: [
      "packages/*/src/**/*.test.{ts,tsx}",
      "apps/*/src/**/*.test.{ts,tsx}",
    ],
  },
});
