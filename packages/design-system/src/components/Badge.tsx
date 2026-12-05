import type { HTMLAttributes } from "react";
import { cn } from "../utils/cn.js";

export type BadgeTone = "neutral" | "accent" | "ok" | "warn" | "error";
export type BadgeSize = "sm" | "md";

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
  size?: BadgeSize;
  dot?: boolean;
}

export function Badge({
  tone = "neutral",
  size = "md",
  dot = false,
  className,
  children,
  ...props
}: BadgeProps) {
  return (
    <span
      className={cn(
        "pg-badge",
        `pg-badge--${tone}`,
        `pg-badge--${size}`,
        className,
      )}
      {...props}
    >
      {dot && (
        <span
          className={cn(
            "pg-status__dot",
            tone === "neutral"
              ? "pg-status__dot--offline"
              : `pg-status__dot--${tone}`,
          )}
          aria-hidden="true"
        />
      )}
      {children}
    </span>
  );
}
