export type ColorScheme = "light" | "dark";

export interface ThemeDefinition {
  id: string;
  label: string;
  colorScheme: ColorScheme;
  description?: string;
}

export type ThemePreference = "system" | (string & {});

export const THEME_STORAGE_KEY = "pulsegrid.theme";

export const DEFAULT_THEMES: readonly ThemeDefinition[] = Object.freeze([
  {
    id: "light",
    label: "Light",
    colorScheme: "light",
    description: "Crisp daylight surfaces tuned for bright environments",
  },
  {
    id: "dark",
    label: "Dark",
    colorScheme: "dark",
    description: "Low-glare obsidian telemetry console",
  },
]);

type RegistryListener = () => void;

const registeredThemes: ThemeDefinition[] = [...DEFAULT_THEMES];
const listeners = new Set<RegistryListener>();

function emitRegistryChange(): void {
  for (const listener of listeners) {
    listener();
  }
}

export function getRegisteredThemes(): readonly ThemeDefinition[] {
  return [...registeredThemes];
}

export function registerTheme(definition: ThemeDefinition): void {
  const idx = registeredThemes.findIndex((t) => t.id === definition.id);
  if (idx >= 0) {
    registeredThemes[idx] = definition;
  } else {
    registeredThemes.push(definition);
  }
  emitRegistryChange();
}

export function unregisterTheme(themeId: string): void {
  if (themeId === "light" || themeId === "dark") {
    return;
  }
  const idx = registeredThemes.findIndex((t) => t.id === themeId);
  if (idx >= 0) {
    registeredThemes.splice(idx, 1);
    emitRegistryChange();
  }
}

export function resetThemeRegistry(): void {
  registeredThemes.splice(0, registeredThemes.length, ...DEFAULT_THEMES);
  emitRegistryChange();
}

export function subscribeThemeRegistry(listener: RegistryListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function resolveThemeId(
  preference: ThemePreference,
  osPrefersDark: boolean,
  themes: readonly ThemeDefinition[] = registeredThemes,
): string {
  if (preference === "system") {
    const targetScheme: ColorScheme = osPrefersDark ? "dark" : "light";
    const exact = themes.find((t) => t.id === targetScheme);
    if (exact) return exact.id;
    const byScheme = themes.find((t) => t.colorScheme === targetScheme);
    if (byScheme) return byScheme.id;
    return themes[0]?.id ?? targetScheme;
  }

  const matched = themes.find((t) => t.id === preference);
  if (matched) return matched.id;

  return themes.find((t) => t.id === "light")?.id ?? themes[0]?.id ?? "light";
}

export function applyThemeToElement(
  resolvedThemeId: string,
  preference: ThemePreference,
  themes: readonly ThemeDefinition[],
  element: HTMLElement | null = typeof document !== "undefined"
    ? document.documentElement
    : null,
): void {
  if (!element) return;
  const def = themes.find((t) => t.id === resolvedThemeId);
  element.dataset.theme = resolvedThemeId;
  element.dataset.themePreference = preference;
  if (def) {
    element.style.colorScheme = def.colorScheme;
  }
}

export function readStoredThemePreference(
  storageKey: string = THEME_STORAGE_KEY,
  fallback: ThemePreference = "system",
): ThemePreference {
  if (typeof window === "undefined") return fallback;
  try {
    const stored = window.localStorage.getItem(storageKey);
    if (stored && stored.trim().length > 0) {
      return stored;
    }
  } catch {
    // Storage may be unavailable in restricted contexts
  }
  return fallback;
}

export function writeStoredThemePreference(
  preference: ThemePreference,
  storageKey: string = THEME_STORAGE_KEY,
): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(storageKey, preference);
  } catch {
    // Ignore storage write errors
  }
}

export function getSystemPrefersDark(): boolean {
  if (
    typeof window === "undefined" ||
    typeof window.matchMedia !== "function"
  ) {
    return false;
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

/**
 * Generates a compact, synchronous inline script for <head> so the stored or
 * OS-resolved theme applies to document.documentElement before first paint.
 */
export function buildThemeBootstrapScript(
  storageKey: string = THEME_STORAGE_KEY,
): string {
  const key = JSON.stringify(storageKey);
  return `(function(){try{var p=localStorage.getItem(${key})||"system";var d=window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches;var r=p==="system"?(d?"dark":"light"):p;document.documentElement.dataset.theme=r;document.documentElement.dataset.themePreference=p;}catch(e){}})();`;
}
