import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  MCP_APP_MIME_TYPE,
  MCP_UI_DEVICE_CARD_URI,
  MCP_UI_FLEET_STATUS_URI,
  type McpWidgetDescriptor,
} from "@pulsegrid/shared";
import { APP_CONFIG_TOKEN, type AppConfig } from "../config/env.js";

export type PulseGridWidgetId = "fleet-status" | "device-card";

const WIDGET_FILENAMES: Record<PulseGridWidgetId, string> = {
  "fleet-status": "fleet-status.html",
  "device-card": "device-card.html",
};

export const PULSEGRID_WIDGETS: readonly McpWidgetDescriptor[] = [
  {
    id: "fleet-status",
    uri: MCP_UI_FLEET_STATUS_URI,
    name: "PulseGrid Fleet Status Card",
    description:
      "Compact interactive workspace summary with online/degraded/offline counts, simulator control, and click-to-inspect device telemetry.",
    defaultTool: "list_devices",
    mimeType: MCP_APP_MIME_TYPE,
  },
  {
    id: "device-card",
    uri: MCP_UI_DEVICE_CARD_URI,
    name: "PulseGrid Device Telemetry & Action Card",
    description:
      "Live device metrics, threshold spark chart, active alert Acknowledge/Resolve controls, and remote Reboot/Ping dispatch.",
    defaultTool: "get_device_telemetry",
    mimeType: MCP_APP_MIME_TYPE,
  },
];

@Injectable()
export class McpWidgetsService {
  private readonly distDirCandidates: string[];

  constructor(
    @Inject(APP_CONFIG_TOKEN) private readonly config: AppConfig,
  ) {
    const currentDir = path.dirname(fileURLToPath(import.meta.url));
    this.distDirCandidates = [
      ...(this.config.mcpUiDistDir ? [this.config.mcpUiDistDir] : []),
      // From apps/api/src/mcp -> apps/mcp-ui/dist
      path.resolve(currentDir, "../../../mcp-ui/dist"),
      // From apps/api/dist/mcp -> apps/mcp-ui/dist
      path.resolve(currentDir, "../../../../apps/mcp-ui/dist"),
      // From repo root cwd
      path.resolve(process.cwd(), "apps/mcp-ui/dist"),
      path.resolve(process.cwd(), "../mcp-ui/dist"),
    ];
  }

  listWidgets(): McpWidgetDescriptor[] {
    return [...PULSEGRID_WIDGETS];
  }

  getWidgetHtml(widgetId: PulseGridWidgetId): string {
    const filename = WIDGET_FILENAMES[widgetId];
    if (!filename) {
      throw new NotFoundException(`Unknown MCP App widget: ${widgetId}`);
    }

    for (const dir of this.distDirCandidates) {
      const fullPath = path.join(dir, filename);
      if (existsSync(fullPath)) {
        return readFileSync(fullPath, "utf8");
      }
    }

    throw new NotFoundException(
      `Built MCP App bundle '${filename}' not found. Run 'npm run build --workspace=@pulsegrid/mcp-ui'.`,
    );
  }
}
