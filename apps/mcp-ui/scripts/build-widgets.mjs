import { build } from "vite";
import react from "@vitejs/plugin-react";
import { viteSingleFile } from "vite-plugin-singlefile";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { rmSync } from "node:fs";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(currentDir, "..");
const outDir = path.resolve(appRoot, "dist");

const entries = ["fleet-status.html", "device-card.html"];

rmSync(outDir, { recursive: true, force: true });

for (const entry of entries) {
  await build({
    root: appRoot,
    plugins: [react(), viteSingleFile()],
    resolve: {
      alias: {
        "@pulsegrid/shared": path.resolve(
          appRoot,
          "../../packages/shared/src/index.ts",
        ),
        "@pulsegrid/design-system/styles.css": path.resolve(
          appRoot,
          "../../packages/design-system/styles/index.css",
        ),
        "@pulsegrid/design-system": path.resolve(
          appRoot,
          "../../packages/design-system/src/index.ts",
        ),
      },
    },
    build: {
      outDir,
      emptyOutDir: false,
      assetsInlineLimit: 100_000_000,
      cssCodeSplit: false,
      rollupOptions: {
        input: path.resolve(appRoot, entry),
      },
    },
    logLevel: "info",
  });
}
