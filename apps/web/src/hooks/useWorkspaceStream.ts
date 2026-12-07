import { useEffect, useRef, useState } from "react";
import type { WorkspaceStreamEvent } from "@pulsegrid/shared";
import { refreshAuthSession } from "../lib/api.js";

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

  const [reconnectTick, setReconnectTick] = useState(0);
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

    let cancelled = false;
    let triedAuthRefresh = false;

    const url = `/api/v1/stream?workspaceId=${encodeURIComponent(workspaceId)}`;
    const source = new EventSource(url, { withCredentials: true });

    source.onopen = () => {
      triedAuthRefresh = false;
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
      const closed = source.readyState === EventSource.CLOSED;
      setStreamState((prev) => ({
        workspaceId,
        state: closed ? "offline" : "reconnecting",
        lastEventAt: prev.workspaceId === workspaceId ? prev.lastEventAt : null,
      }));

      if (!triedAuthRefresh) {
        triedAuthRefresh = true;
        void refreshAuthSession().then((refreshed) => {
          if (cancelled || !refreshed) {
            return;
          }
          if (source.readyState === EventSource.CLOSED) {
            setReconnectTick((tick) => tick + 1);
          }
        });
      }
    };

    return () => {
      cancelled = true;
      source.close();
    };
  }, [workspaceId, reconnectTick]);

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
