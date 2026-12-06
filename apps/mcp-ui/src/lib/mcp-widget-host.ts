import { useCallback, useEffect, useRef, useState } from "react";
import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
  type McpUiHostContext,
} from "@modelcontextprotocol/ext-apps";
import type { CallToolResult } from "@modelcontextprotocol/client";

export type WidgetToolInvoker = (
  name: string,
  args?: Record<string, unknown>,
) => Promise<CallToolResult>;

export function applyPulseGridHostTheme(ctx?: McpUiHostContext | null): "light" | "dark" {
  const theme = ctx?.theme === "dark" ? "dark" : "light";
  if (typeof document !== "undefined") {
    document.documentElement.setAttribute("data-theme", theme);
    applyDocumentTheme(theme);
    if (ctx?.styles?.variables) {
      applyHostStyleVariables(ctx.styles.variables);
    }
  }
  return theme;
}

export function extractStructuredPayload<T>(
  result: CallToolResult | undefined | null,
  expectedKind?: string,
): T | null {
  if (!result || result.isError) {
    return null;
  }
  const structured = result.structuredContent;
  if (
    structured &&
    typeof structured === "object" &&
    (!expectedKind ||
      (structured as Record<string, unknown>).kind === expectedKind)
  ) {
    return structured as T;
  }
  return null;
}

export function extractTextMessage(result: CallToolResult | undefined | null): string {
  if (!result || !Array.isArray(result.content)) {
    return "";
  }
  return result.content
    .filter(
      (block): block is { type: "text"; text: string } =>
        block.type === "text" && typeof block.text === "string",
    )
    .map((block) => block.text)
    .join(" ")
    .trim();
}

export interface UsePulseGridWidgetResult<T> {
  payload: T | null;
  setPayload: React.Dispatch<React.SetStateAction<T | null>>;
  isConnected: boolean;
  isLoading: boolean;
  hostTheme: "light" | "dark";
  error: string | null;
  callServerTool: WidgetToolInvoker;
}

export function usePulseGridWidget<T>(options: {
  appName: string;
  expectedKind: string;
  initialPayload?: T | null;
  customInvoker?: WidgetToolInvoker;
}): UsePulseGridWidgetResult<T> {
  const { appName, expectedKind, initialPayload = null, customInvoker } = options;
  const [payload, setPayload] = useState<T | null>(initialPayload);
  const [isConnected, setIsConnected] = useState<boolean>(Boolean(customInvoker));
  const [isLoading, setIsLoading] = useState<boolean>(!initialPayload && !customInvoker);
  const [hostTheme, setHostTheme] = useState<"light" | "dark">("light");
  const [error, setError] = useState<string | null>(null);
  const appRef = useRef<App | null>(null);

  useEffect(() => {
    if (customInvoker) {
      return;
    }

    let cancelled = false;
    const app = new App(
      { name: appName, version: "0.1.0" },
      {},
      { autoResize: true },
    );
    appRef.current = app;

    // Register handlers BEFORE connect() so no initial host notifications are missed.
    app.ontoolinput = () => {
      if (!cancelled) {
        setIsLoading(true);
      }
    };

    app.ontoolresult = (result) => {
      if (cancelled) return;
      setIsLoading(false);
      if (result.isError) {
        setError(extractTextMessage(result) || "Tool call returned an error.");
        return;
      }
      const next = extractStructuredPayload<T>(result, expectedKind);
      if (next) {
        setPayload(next);
        setError(null);
      }
    };

    app.ontoolcancelled = () => {
      if (!cancelled) {
        setIsLoading(false);
      }
    };

    app.onhostcontextchanged = (ctx) => {
      if (!cancelled) {
        setHostTheme(applyPulseGridHostTheme(ctx));
      }
    };

    void app
      .connect()
      .then(() => {
        if (cancelled) return;
        setIsConnected(true);
        const ctx = app.getHostContext();
        setHostTheme(applyPulseGridHostTheme(ctx));
      })
      .catch((err) => {
        if (!cancelled) {
          setIsLoading(false);
          setError(
            err instanceof Error
              ? err.message
              : "Unable to connect to MCP App host",
          );
        }
      });

    return () => {
      cancelled = true;
      appRef.current = null;
    };
  }, [appName, customInvoker, expectedKind]);

  const callServerTool: WidgetToolInvoker = useCallback(
    async (name, args = {}) => {
      if (customInvoker) {
        return customInvoker(name, args);
      }
      const app = appRef.current;
      if (!app) {
        throw new Error("MCP App host is not connected.");
      }
      return app.callServerTool({ name, arguments: args });
    },
    [customInvoker],
  );

  return {
    payload,
    setPayload,
    isConnected,
    isLoading,
    hostTheme,
    error,
    callServerTool,
  };
}
