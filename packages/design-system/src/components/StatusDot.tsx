import type { HTMLAttributes } from "react";
import { cn } from "../utils/cn.js";

export type StatusDotTone = "ok" | "warn" | "error" | "offline" | "accent";

export interface StatusDotProps extends HTMLAttributes<HTMLSpanElement> {
  status: StatusDotTone;
  label?: string;
  pulse?: boolean;
}

export function StatusDot({
  status,
  label,
  pulse = false,
  className,
  ...props
}: StatusDotProps) {
  return (
    <span className={cn("pg-status", className)} {...props}>
      <span
        className={cn(
          "pg-status__dot",
          `pg-status__dot--${status}`,
          pulse && "pg-status__dot--pulse",
        )}
        aria-hidden="true"
      />
      {label ? <span>{label}</span> : null}
    </span>
  );
}
