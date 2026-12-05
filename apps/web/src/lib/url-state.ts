import { useCallback } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import type { ZoomRange } from "../components/TelemetryChart.js";

/**
 * Parse a query parameter against an explicit allow-list, falling back cleanly
 * when the param is absent or manually edited to an unsupported value.
 */
export function parseEnumParam<const T extends readonly string[]>(
  raw: string | null,
  allowed: T,
  fallback: T[number],
): T[number] {
  if (raw !== null && (allowed as readonly string[]).includes(raw)) {
    return raw as T[number];
  }
  return fallback;
}

/**
 * Parse a free-form string query parameter (e.g., device ID, zone, metric),
 * returning the fallback sentinel when absent or blank.
 */
export function parseStringParam(raw: string | null, fallback: string): string {
  const trimmed = raw?.trim();
  return trimmed ? trimmed : fallback;
}

/**
 * Parse a valid custom ISO time-range zoom (`from` < `to`) from URL params.
 */
export function parseZoomRangeParams(
  from: string | null,
  to: string | null,
): ZoomRange | null {
  if (!from || !to) return null;
  const fromMs = Date.parse(from);
  const toMs = Date.parse(to);
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || fromMs >= toMs) {
    return null;
  }
  return { from, to };
}

export interface SetQueryParamsOptions {
  /**
   * Use `false` (push) for major view transitions like switching tabs so
   * browser Back/Forward navigates between them; use `true` (replace) for
   * incremental filter/chart adjustments to avoid polluting history.
   */
  replace?: boolean;
}

/**
 * React Router helper that updates one or more URL search parameters while:
 * - keeping URLs clean by omitting null/undefined/empty values (defaults),
 * - preserving unrelated query parameters and URL hash fragments, and
 * - preventing unexpected scroll resets.
 */
export function useUrlState() {
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();

  const updateParams = useCallback(
    (
      updates: Record<string, string | null | undefined>,
      options: SetQueryParamsOptions = {},
    ) => {
      const next = new URLSearchParams(location.search);
      let changed = false;

      for (const [key, value] of Object.entries(updates)) {
        const current = next.get(key);
        if (value === null || value === undefined || value === "") {
          if (current !== null) {
            next.delete(key);
            changed = true;
          }
        } else if (current !== value) {
          next.set(key, value);
          changed = true;
        }
      }

      if (!changed) return;

      const nextSearch = next.toString();
      navigate(
        {
          pathname: location.pathname,
          search: nextSearch ? `?${nextSearch}` : "",
          hash: location.hash,
        },
        {
          replace: options.replace ?? true,
          preventScrollReset: true,
        },
      );
    },
    [location.hash, location.pathname, location.search, navigate],
  );

  return { searchParams, updateParams };
}
