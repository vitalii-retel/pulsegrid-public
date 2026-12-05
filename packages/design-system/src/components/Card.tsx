import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "../utils/cn.js";

export type CardVariant = "default" | "elevated" | "subtle";

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  variant?: CardVariant;
}

export function Card({
  variant = "default",
  className,
  ...props
}: CardProps) {
  return (
    <div
      className={cn(
        "pg-card",
        variant !== "default" && `pg-card--${variant}`,
        className,
      )}
      {...props}
    />
  );
}

export interface CardHeaderProps extends HTMLAttributes<HTMLDivElement> {
  action?: ReactNode;
}

export function CardHeader({
  action,
  className,
  children,
  ...props
}: CardHeaderProps) {
  return (
    <div className={cn("pg-card__header", className)} {...props}>
      <div className="pg-card__heading">{children}</div>
      {action ? <div>{action}</div> : null}
    </div>
  );
}

export function CardTitle({
  className,
  ...props
}: HTMLAttributes<HTMLHeadingElement>) {
  return <h3 className={cn("pg-card__title", className)} {...props} />;
}

export function CardDescription({
  className,
  ...props
}: HTMLAttributes<HTMLParagraphElement>) {
  return <p className={cn("pg-card__description", className)} {...props} />;
}

export function CardContent({
  className,
  ...props
}: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("pg-card__content", className)} {...props} />;
}

export function CardFooter({
  className,
  ...props
}: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("pg-card__footer", className)} {...props} />;
}
