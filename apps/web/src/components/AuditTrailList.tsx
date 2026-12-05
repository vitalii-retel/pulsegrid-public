import { Badge } from "@pulsegrid/design-system";
import type { AuditLogEntry } from "@pulsegrid/shared";
import { formatRelativeTime } from "../lib/telemetry-utils.js";

export interface AuditTrailListProps {
  entries: readonly AuditLogEntry[];
  loading?: boolean;
  emptyText?: string;
}

function channelTone(
  channel: AuditLogEntry["channel"],
): "accent" | "neutral" | "ok" | "warn" {
  switch (channel) {
    case "mcp":
      return "accent";
    case "device":
      return "ok";
    case "system":
      return "neutral";
    case "web":
      return "warn";
  }
}

export function AuditTrailList({
  entries,
  loading = false,
  emptyText = "No audit log entries recorded yet.",
}: AuditTrailListProps) {
  if (loading) {
    return (
      <div className="audit-timeline audit-timeline--empty" role="status">
        Loading immutable audit trail...
      </div>
    );
  }

  if (entries.length === 0) {
    return (
      <div className="audit-timeline audit-timeline--empty">{emptyText}</div>
    );
  }

  return (
    <ol className="audit-timeline" aria-label="Immutable audit trail">
      {entries.map((entry) => {
        const prevStatus =
          typeof entry.metadata?.previousStatus === "string"
            ? entry.metadata.previousStatus
            : null;
        const nextStatus =
          typeof entry.metadata?.nextStatus === "string"
            ? entry.metadata.nextStatus
            : null;
        const note =
          typeof entry.metadata?.note === "string"
            ? entry.metadata.note
            : typeof entry.metadata?.message === "string"
              ? entry.metadata.message
              : null;
        const errorMessage =
          typeof entry.metadata?.errorMessage === "string"
            ? entry.metadata.errorMessage
            : null;

        const actorLabel = entry.actorName
          ? `${entry.actorName}${entry.actorEmail ? ` (${entry.actorEmail})` : ""}`
          : entry.actorDeviceSlug
            ? `device:${entry.actorDeviceSlug}`
            : "PulseGrid System";

        return (
          <li key={entry.id} className="audit-item">
            <div className="audit-item__top">
              <span className="audit-item__action pg-mono">{entry.action}</span>
              <div className="audit-item__badges">
                {nextStatus ? (
                  <span className="audit-transition pg-mono">
                    {prevStatus ? `${prevStatus} → ${nextStatus}` : nextStatus}
                  </span>
                ) : null}
                <Badge tone={channelTone(entry.channel)} size="sm">
                  {entry.channel}
                </Badge>
              </div>
            </div>
            <div className="audit-item__meta">
              <span>Actor: {actorLabel}</span>
              <span className="pg-mono" title={entry.createdAt}>
                {formatRelativeTime(entry.createdAt)} ·{" "}
                {new Date(entry.createdAt).toLocaleTimeString([], {
                  hour: "2-digit",
                  minute: "2-digit",
                  second: "2-digit",
                })}
              </span>
            </div>
            {note ? <div className="audit-item__note">“{note}”</div> : null}
            {errorMessage ? (
              <div className="audit-item__error pg-mono">{errorMessage}</div>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}
