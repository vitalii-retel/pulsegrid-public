import {
  forwardRef,
  useId,
  type InputHTMLAttributes,
  type ReactNode,
} from "react";
import { cn } from "../utils/cn.js";

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  hint?: string;
  error?: string;
  prefixNode?: ReactNode;
  suffixNode?: ReactNode;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  {
    id,
    label,
    hint,
    error,
    prefixNode,
    suffixNode,
    disabled,
    className,
    "aria-describedby": ariaDescribedBy,
    ...props
  },
  ref,
) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const hintId = !error && hint ? `${inputId}-hint` : undefined;
  const errorId = error ? `${inputId}-error` : undefined;
  const describedBy =
    [ariaDescribedBy, errorId, hintId].filter(Boolean).join(" ") || undefined;

  return (
    <div className={cn("pg-field", className)}>
      {label ? (
        <label className="pg-field__label" htmlFor={inputId}>
          {label}
        </label>
      ) : null}

      <div
        className={cn(
          "pg-input-wrap",
          Boolean(error) && "pg-input-wrap--invalid",
          disabled && "pg-input-wrap--disabled",
        )}
      >
        {prefixNode ? (
          <span className="pg-input-wrap__affix" aria-hidden="true">
            {prefixNode}
          </span>
        ) : null}
        <input
          ref={ref}
          id={inputId}
          disabled={disabled}
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={describedBy}
          className="pg-input"
          {...props}
        />
        {suffixNode ? (
          <span className="pg-input-wrap__affix" aria-hidden="true">
            {suffixNode}
          </span>
        ) : null}
      </div>

      {error ? (
        <p id={errorId} className="pg-field__error" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p id={hintId} className="pg-field__hint">
          {hint}
        </p>
      ) : null}
    </div>
  );
});
