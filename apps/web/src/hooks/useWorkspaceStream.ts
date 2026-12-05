import { useEffect, useRef, useState } from "react";
import type { WorkspaceStreamEvent } from "@pulsegrid/shared";

export type StreamConnectionState =
  | "connecting"
  | "live"
  | "reconnecting"
  | "offline";

export function useWorkspaceStream(
  workspaceId: string | null | undefined,
  onEvent: (event: WorkspaceStreamEvent) => void,
): {
  connectionState: StreamConnectionState;
  lastEventAt: string | null;
} {
  const onEventRef = useRef(onEvent);
  useEffect(() => {
    onEventRef.current = onEvent;
  }, [onEvent]);

  const [streamState, setStreamState] = useState<{
    workspaceId: string | null;
    state: StreamConnectionState;
    lastEventAt: string | null;
  }>({
    workspaceId: null,
    state: "connecting",
    lastEventAt: null,
  });

  const canConnect =
    Boolean(workspaceId) && typeof EventSource !== "undefined";

  useEffect(() => {
    if (!workspaceId || typeof EventSource === "undefined") {
      return;
    }

    const url = `/api/v1/stream?workspaceId=${encodeURIComponent(workspaceId)}`;
    const source = new EventSource(url, { withCredentials: true });

    source.onopen = () => {
      setStreamState((prev) => ({
        workspaceId,
        state: "live",
        lastEventAt: prev.workspaceId === workspaceId ? prev.lastEventAt : null,
      }));
    };

    source.onmessage = (message) => {
      try {
        const parsed = JSON.parse(message.data) as WorkspaceStreamEvent;
        if (parsed && typeof parsed === "object" && "type" in parsed) {
          setStreamState({
            workspaceId,
            state: "live",
            lastEventAt: new Date().toISOString(),
          });
          onEventRef.current(parsed);
        }
      } catch {
        // Ignore malformed SSE frames
      }
    };

    source.onerror = () => {
      setStreamState((prev) => ({
        workspaceId,
        state:
          source.readyState === EventSource.CLOSED ? "offline" : "reconnecting",
        lastEventAt: prev.workspaceId === workspaceId ? prev.lastEventAt : null,
      }));
    };

    return () => {
      source.close();
    };
  }, [workspaceId]);

  if (!canConnect) {
    return { connectionState: "offline", lastEventAt: null };
  }

  if (streamState.workspaceId !== workspaceId) {
    return { connectionState: "connecting", lastEventAt: null };
  }

  return {
    connectionState: streamState.state,
    lastEventAt: streamState.lastEventAt,
  };
}
