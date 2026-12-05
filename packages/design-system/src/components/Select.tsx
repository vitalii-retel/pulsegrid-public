import { forwardRef, useId, type SelectHTMLAttributes } from "react";
import { cn } from "../utils/cn.js";

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  hint?: string;
  error?: string;
  options?: readonly SelectOption[];
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(
  function Select(
    {
      id,
      label,
      hint,
      error,
      options,
      className,
      children,
      "aria-describedby": ariaDescribedBy,
      ...props
    },
    ref,
  ) {
    const generatedId = useId();
    const selectId = id ?? generatedId;
    const hintId = !error && hint ? `${selectId}-hint` : undefined;
    const errorId = error ? `${selectId}-error` : undefined;
    const describedBy =
      [ariaDescribedBy, errorId, hintId].filter(Boolean).join(" ") ||
      undefined;

    return (
      <div className={cn("pg-field", className)}>
        {label ? (
          <label className="pg-field__label" htmlFor={selectId}>
            {label}
          </label>
        ) : null}

        <div className="pg-select-wrap">
          <select
            ref={ref}
            id={selectId}
            aria-invalid={Boolean(error) || undefined}
            aria-describedby={describedBy}
            className={cn("pg-select", Boolean(error) && "pg-select--invalid")}
            {...props}
          >
            {options
              ? options.map((opt) => (
                  <option
                    key={opt.value}
                    value={opt.value}
                    disabled={opt.disabled}
                  >
                    {opt.label}
                  </option>
                ))
              : children}
          </select>
          <svg
            className="pg-select-wrap__chevron"
            width="16"
            height="16"
            viewBox="0 0 16 16"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M4 6L8 10L12 6"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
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
  },
);
