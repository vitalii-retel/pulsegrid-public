import { useTheme } from "../theme/ThemeProvider.js";

export interface ThemeSwitchProps {
  className?: string;
  ariaLabel?: string;
}

function ThemeIcon({ themeId }: { themeId: string }) {
  if (themeId === "light") {
    return (
      <svg
        className="pg-icon"
        viewBox="0 0 16 16"
        fill="none"
        aria-hidden="true"
      >
        <circle
          cx="8"
          cy="8"
          r="3"
          stroke="currentColor"
          strokeWidth="1.5"
        />
        <path
          d="M8 1.75v1.5M8 12.75v1.5M1.75 8h1.5M12.75 8h1.5M3.6 3.6l1.05 1.05M11.35 11.35l1.05 1.05M12.4 3.6l-1.05 1.05M4.65 11.35L3.6 12.4"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  if (themeId === "dark") {
    return (
      <svg
        className="pg-icon"
        viewBox="0 0 16 16"
        fill="none"
        aria-hidden="true"
      >
        <path
          d="M13.2 9.8A5.5 5.5 0 0 1 6.2 2.8a5.5 5.5 0 1 0 7 7Z"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (themeId === "system") {
    return (
      <svg
        className="pg-icon"
        viewBox="0 0 16 16"
        fill="none"
        aria-hidden="true"
      >
        <rect
          x="2"
          y="2.75"
          width="12"
          height="8.5"
          rx="1.5"
          stroke="currentColor"
          strokeWidth="1.5"
        />
        <path
          d="M5.5 13.5h5M8 11.25v2.25"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  return (
    <svg
      className="pg-icon"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
    >
      <circle cx="8" cy="8" r="5.5" stroke="currentColor" strokeWidth="1.5" />
      <path d="M8 2.5v11" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

export function ThemeSwitch({
  className = "",
  ariaLabel = "Color theme",
}: ThemeSwitchProps) {
  const { preference, themes, setPreference } = useTheme();

  const options = [
    ...themes.map((t) => ({ id: t.id, label: t.label })),
    { id: "system", label: "System" },
  ];

  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={`pg-theme-switch ${className}`.trim()}
    >
      {options.map((opt) => {
        const active = preference === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            className="pg-theme-switch__btn"
            aria-pressed={active}
            onClick={() => setPreference(opt.id)}
          >
            <ThemeIcon themeId={opt.id} />
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}
