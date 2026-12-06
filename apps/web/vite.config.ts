import { defineConfig } from "vite";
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
        "../../packages/shared/src/index.ts",
      ),
      "@pulsegrid/design-system/styles.css": path.resolve(
        currentDir,
        "../../packages/design-system/styles/index.css",
      ),
      "@pulsegrid/design-system": path.resolve(
        currentDir,
        "../../packages/design-system/src/index.ts",
      ),
    },
  },
  server: {
    port: 5173,
    strictPort: false,
    proxy: {
      "/api": {
        target: "http://localhost:3001",
        changeOrigin: true,
      },
      "/mcp": {
        target: "http://localhost:3001",
        changeOrigin: true,
      },
    },
  },
});
