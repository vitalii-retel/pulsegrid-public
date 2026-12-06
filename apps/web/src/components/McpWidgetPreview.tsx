import { useEffect, useRef, useState } from "react";
import {
  AppBridge,
  PostMessageTransport,
} from "@modelcontextprotocol/ext-apps/app-bridge";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Select,
  useTheme,
} from "@pulsegrid/design-system";
import type { DeviceDetail } from "@pulsegrid/shared";
import { pulseGridApi } from "../lib/api.js";

export interface McpWidgetPreviewProps {
  workspaceId: string;
  devices: readonly DeviceDetail[];
}

type PreviewWidgetId = "fleet-status" | "device-card";

export function McpWidgetPreview({
  workspaceId,
  devices,
}: McpWidgetPreviewProps) {
  const { resolvedTheme } = useTheme();
  const [widgetId, setWidgetId] = useState<PreviewWidgetId>("device-card");
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>("");
  const [hostTheme, setHostTheme] = useState<"light" | "dark">(
    resolvedTheme === "dark" ? "dark" : "light",
  );
  const [loadedBundle, setLoadedBundle] = useState<{
    key: string;
    html: string;
  } | null>(null);
  const [iframeHeight, setIframeHeight] = useState<number>(420);
  const [error, setError] = useState<string | null>(null);
  const [bridgeStatus, setBridgeStatus] = useState<string>("Connecting…");

  const bundleKey = `${workspaceId}:${widgetId}`;
  const widgetHtml =
    loadedBundle?.key === bundleKey ? loadedBundle.html : null;
  const loading = widgetHtml === null && error === null;

  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const bridgeRef = useRef<AppBridge | null>(null);

  const effectiveDeviceId =
    selectedDeviceId && devices.some((d) => d.id === selectedDeviceId)
      ? selectedDeviceId
      : (devices.find((d) => d.status === "DEGRADED")?.id ??
        devices[0]?.id ??
        "");

  // Fetch self-contained single-file HTML bundle from API
  useEffect(() => {
    let cancelled = false;

    void pulseGridApi
      .getMcpWidgetHtml(workspaceId, widgetId)
      .then((html) => {
        if (!cancelled) {
          setLoadedBundle({ key: bundleKey, html });
          setError(null);
          setBridgeStatus("Connecting…");
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : "Failed to load MCP App widget bundle.",
          );
        }
      });

    return () => {
      cancelled = true;
    };
  }, [workspaceId, widgetId, bundleKey]);

  // Connect official SEP-1865 AppBridge when iframe loads
  const handleIframeLoad = () => {
    const iframe = iframeRef.current;
    const contentWindow = iframe?.contentWindow;
    if (!contentWindow) return;

    if (bridgeRef.current) {
      void bridgeRef.current.close().catch(() => undefined);
      bridgeRef.current = null;
    }

    const bridge = new AppBridge(
      null,
      { name: "PulseGrid In-App Host Preview", version: "0.1.0" },
      { serverTools: {} },
      {
        hostContext: {
          theme: hostTheme,
          displayMode: "inline",
          platform: "web",
        },
      },
    );
    bridgeRef.current = bridge;

    bridge.onsizechange = ({ height }) => {
      if (typeof height === "number" && height > 120) {
        setIframeHeight(Math.min(760, Math.ceil(height) + 12));
      }
    };

    bridge.oncalltool = async (params) => {
      const result = await pulseGridApi.previewCallMcpTool(
        workspaceId,
        params.name,
        (params.arguments ?? {}) as Record<string, unknown>,
      );
      return result;
    };

    bridge.oninitialized = () => {
      setBridgeStatus("Connected via SEP-1865 postMessage");
      const toolName =
        widgetId === "fleet-status" ? "list_devices" : "get_device_telemetry";
      const toolArgs: Record<string, unknown> =
        widgetId === "device-card" && effectiveDeviceId
          ? { deviceId: effectiveDeviceId, window: "6h" }
          : {};

      void bridge
        .sendToolInput({ arguments: toolArgs })
        .then(() =>
          pulseGridApi.previewCallMcpTool(workspaceId, toolName, toolArgs),
        )
        .then((result) => bridge.sendToolResult(result))
        .catch((err) => {
          setError(
            err instanceof Error
              ? err.message
              : "Failed to deliver tool payload to widget.",
          );
        });
    };

    const transport = new PostMessageTransport(contentWindow, contentWindow);
    void bridge.connect(transport).catch((err) => {
      setError(
        err instanceof Error ? err.message : "Failed to initialize AppBridge.",
      );
    });
  };

  // Re-send live host theme whenever Light/Dark preview toggle changes
  useEffect(() => {
    const bridge = bridgeRef.current;
    if (!bridge) return;
    bridge.setHostContext({
      theme: hostTheme,
      displayMode: "inline",
      platform: "web",
    });
  }, [hostTheme]);

  // Re-query device when user selects a different device while previewing device-card
  useEffect(() => {
    const bridge = bridgeRef.current;
    if (!bridge || widgetId !== "device-card" || !effectiveDeviceId) return;
    const args = { deviceId: effectiveDeviceId, window: "6h" };
    void pulseGridApi
      .previewCallMcpTool(workspaceId, "get_device_telemetry", args)
      .then((result) => bridge.sendToolResult(result))
      .catch(() => undefined);
  }, [workspaceId, widgetId, effectiveDeviceId]);

  useEffect(() => {
    return () => {
      if (bridgeRef.current) {
        void bridgeRef.current.close().catch(() => undefined);
        bridgeRef.current = null;
      }
    };
  }, []);

  const deviceOptions = devices.map((d) => ({
    value: d.id,
    label: `${d.name} (${d.status})`,
  }));

  return (
    <Card>
      <CardHeader
        action={
          <div className="mcp-preview-controls">
            <Badge tone="accent" size="sm">
              {bridgeStatus}
            </Badge>
          </div>
        }
      >
        <CardTitle>Live MCP App Widget Sandbox</CardTitle>
        <CardDescription>
          Renders the exact bundled{" "}
          <span className="pg-mono">ui://pulsegrid/*</span> single-file HTML
          widgets in an isolated{" "}
          <span className="pg-mono">sandbox=&quot;allow-scripts&quot;</span>{" "}
          iframe wired to live workspace tools via{" "}
          <span className="pg-mono">@modelcontextprotocol/ext-apps</span>.
          Actions taken here (Acknowledge Alert, Send Reboot, Start Simulator)
          sync live to the console via SSE.
        </CardDescription>
      </CardHeader>
      <CardContent className="mcp-preview-body">
        <div className="mcp-preview-toolbar">
          <div className="mcp-preview-toolbar__group">
            <Button
              size="sm"
              variant={widgetId === "device-card" ? "primary" : "secondary"}
              onClick={() => setWidgetId("device-card")}
            >
              Device Telemetry &amp; Action Card
            </Button>
            <Button
              size="sm"
              variant={widgetId === "fleet-status" ? "primary" : "secondary"}
              onClick={() => setWidgetId("fleet-status")}
            >
              Fleet Status Card
            </Button>
          </div>

          <div className="mcp-preview-toolbar__group">
            {widgetId === "device-card" && deviceOptions.length > 0 ? (
              <div className="mcp-preview-device-select">
                <Select
                  label="Preview device"
                  options={deviceOptions}
                  value={effectiveDeviceId}
                  onChange={(e) => setSelectedDeviceId(e.target.value)}
                />
              </div>
            ) : null}
            <div
              className="mcp-theme-toggle"
              role="group"
              aria-label="Simulated chat host theme"
            >
              <Button
                size="sm"
                variant={hostTheme === "light" ? "primary" : "ghost"}
                onClick={() => setHostTheme("light")}
              >
                Host Light
              </Button>
              <Button
                size="sm"
                variant={hostTheme === "dark" ? "primary" : "ghost"}
                onClick={() => setHostTheme("dark")}
              >
                Host Dark
              </Button>
            </div>
          </div>
        </div>

        {error ? (
          <Alert tone="error" title="Widget preview error" description={error} />
        ) : null}

        <div
          className={`mcp-preview-stage mcp-preview-stage--${hostTheme}`}
          data-testid="mcp-widget-preview-stage"
        >
          {loading || !widgetHtml ? (
            <div className="mcp-preview-loading">
              Loading self-contained MCP App widget bundle…
            </div>
          ) : (
            <iframe
              key={`${widgetId}-${workspaceId}`}
              ref={iframeRef}
              title={`PulseGrid MCP App Preview: ${widgetId}`}
              srcDoc={widgetHtml}
              sandbox="allow-scripts"
              onLoad={handleIframeLoad}
              className="mcp-preview-iframe"
              style={{ height: `${iframeHeight}px` }}
            />
          )}
        </div>
      </CardContent>
    </Card>
  );
}
