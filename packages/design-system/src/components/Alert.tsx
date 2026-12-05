import type { HTMLAttributes, ReactNode } from "react";

export type AlertTone = "info" | "ok" | "warn" | "error";

export interface AlertProps extends HTMLAttributes<HTMLDivElement> {
  tone?: AlertTone;
  title: string;
  description?: string;
  action?: ReactNode;
}

export function ToneIcon({
  tone,
  className = "pg-icon pg-icon--md",
}: {
  tone: AlertTone;
  className?: string;
}) {
  if (tone === "ok") {
    return (
      <svg className={className} viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="1.5" />
        <path
          d="M5.5 8.2 7.2 9.9 10.7 6.3"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (tone === "warn") {
    return (
      <svg className={className} viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path
          d="M8 2.4 14 13H2L8 2.4Z"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        <path
          d="M8 6.2v3M8 11.2h.01"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  if (tone === "error") {
    return (
      <svg className={className} viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="1.5" />
        <path
          d="M5.8 5.8 10.2 10.2M10.2 5.8 5.8 10.2"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  return (
    <svg className={className} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="M8 7.2v3.6M8 5.2h.01"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function Alert({
  tone = "info",
  title,
  description,
  action,
  className = "",
  ...rest
}: AlertProps) {
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={`pg-alert pg-alert--${tone} ${className}`.trim()}
      {...rest}
    >
      <div className="pg-alert__leading">
        <ToneIcon tone={tone} className="pg-icon pg-icon--md pg-alert__icon" />
        <div className="pg-alert__body">
          <span className="pg-alert__title">{title}</span>
          {description ? (
            <span className="pg-alert__desc">{description}</span>
          ) : null}
        </div>
      </div>
      {action ? <div>{action}</div> : null}
    </div>
  );
}
