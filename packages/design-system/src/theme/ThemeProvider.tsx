import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  THEME_STORAGE_KEY,
  applyThemeToElement,
  getRegisteredThemes,
  getSystemPrefersDark,
  readStoredThemePreference,
  registerTheme as registerGlobalTheme,
  resolveThemeId,
  subscribeThemeRegistry,
  writeStoredThemePreference,
  type ThemeDefinition,
  type ThemePreference,
} from "./registry.js";

export interface ThemeContextValue {
  preference: ThemePreference;
  resolvedTheme: string;
  themes: readonly ThemeDefinition[];
  setPreference: (next: ThemePreference) => void;
  registerTheme: (definition: ThemeDefinition) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export interface ThemeProviderProps {
  children: ReactNode;
  defaultPreference?: ThemePreference;
  storageKey?: string;
  extraThemes?: readonly ThemeDefinition[];
}

export function ThemeProvider({
  children,
  defaultPreference = "system",
  storageKey = THEME_STORAGE_KEY,
  extraThemes,
}: ThemeProviderProps) {
  const [registrySnapshot, setRegistrySnapshot] = useState<
    readonly ThemeDefinition[]
  >(() => getRegisteredThemes());

  useEffect(() => {
    return subscribeThemeRegistry(() => {
      setRegistrySnapshot(getRegisteredThemes());
    });
  }, []);

  const themes = useMemo<readonly ThemeDefinition[]>(() => {
    if (!extraThemes || extraThemes.length === 0) {
      return registrySnapshot;
    }
    const merged = [...registrySnapshot];
    for (const extra of extraThemes) {
      const existing = merged.findIndex((t) => t.id === extra.id);
      if (existing >= 0) {
        merged[existing] = extra;
      } else {
        merged.push(extra);
      }
    }
    return merged;
  }, [registrySnapshot, extraThemes]);

  const [preference, setPreferenceState] = useState<ThemePreference>(() =>
    readStoredThemePreference(storageKey, defaultPreference),
  );

  const [osPrefersDark, setOsPrefersDark] = useState<boolean>(() =>
    getSystemPrefersDark(),
  );

  useEffect(() => {
    if (
      typeof window === "undefined" ||
      typeof window.matchMedia !== "function"
    ) {
      return;
    }
    const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
    const handleChange = (event: MediaQueryListEvent) => {
      setOsPrefersDark(event.matches);
    };

    if (typeof mediaQuery.addEventListener === "function") {
      mediaQuery.addEventListener("change", handleChange);
      return () => mediaQuery.removeEventListener("change", handleChange);
    }
    mediaQuery.addListener(handleChange);
    return () => mediaQuery.removeListener(handleChange);
  }, []);

  const resolvedTheme = useMemo(
    () => resolveThemeId(preference, osPrefersDark, themes),
    [preference, osPrefersDark, themes],
  );

  const useIsomorphicLayoutEffect =
    typeof window !== "undefined" ? useLayoutEffect : useEffect;

  useIsomorphicLayoutEffect(() => {
    applyThemeToElement(resolvedTheme, preference, themes);
  }, [resolvedTheme, preference, themes]);

  const setPreference = useCallback(
    (next: ThemePreference) => {
      setPreferenceState(next);
      writeStoredThemePreference(next, storageKey);
    },
    [storageKey],
  );

  const registerTheme = useCallback((definition: ThemeDefinition) => {
    registerGlobalTheme(definition);
  }, []);

  const value = useMemo<ThemeContextValue>(
    () => ({
      preference,
      resolvedTheme,
      themes,
      setPreference,
      registerTheme,
    }),
    [preference, resolvedTheme, themes, setPreference, registerTheme],
  );

  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error("useTheme must be used within a ThemeProvider");
  }
  return ctx;
}
