import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "node:path";
import { fileURLToPath } from "node:url";

const currentDir = path.dirname(fileURLToPath(import.meta.url));

const sharedAliases = {
  "@pulsegrid/shared": path.resolve(currentDir, "packages/shared/src/index.ts"),
  "@pulsegrid/design-system/styles.css": path.resolve(
    currentDir,
    "packages/design-system/styles/index.css",
  ),
  "@pulsegrid/design-system": path.resolve(
    currentDir,
    "packages/design-system/src/index.ts",
  ),
};

export default defineConfig({
  test: {
    projects: [
      {
        plugins: [react()],
        resolve: {
          alias: sharedAliases,
        },
        test: {
          name: "web",
          globals: false,
          environment: "jsdom",
          testTimeout: 15_000,
          setupFiles: ["./vitest.setup.ts"],
          include: [
            "packages/*/src/**/*.test.{ts,tsx}",
            "apps/web/src/**/*.test.{ts,tsx}",
            "apps/mcp-ui/src/**/*.test.{ts,tsx}",
          ],
        },
      },
      {
        resolve: {
          alias: {
            "@pulsegrid/shared": sharedAliases["@pulsegrid/shared"],
          },
        },
        test: {
          name: "api",
          globals: false,
          environment: "node",
          fileParallelism: false,
          hookTimeout: 30_000,
          testTimeout: 30_000,
          include: ["apps/api/src/**/*.test.ts"],
        },
      },
    ],
  },
});
