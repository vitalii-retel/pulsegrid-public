import { Link, NavLink, Outlet } from "react-router-dom";
import { Badge, ThemeSwitch } from "@pulsegrid/design-system";

export function AppShell() {
  return (
    <div className="app-shell">
      <a href="#main-content" className="pg-skip-link">
        Skip to main content
      </a>
      <header className="app-header">
        <div className="app-header__inner">
          <div className="specimen-row">
            <Link to="/" className="app-brand">
              <span className="app-brand__mark" aria-hidden="true">
                PG
              </span>
              <span>PulseGrid</span>
            </Link>
            <nav className="app-nav" aria-label="Primary">
              <NavLink
                to="/"
                end
                className={({ isActive }) =>
                  `app-nav__link${isActive ? " app-nav__link--active" : ""}`
                }
              >
                Overview
              </NavLink>
              <NavLink
                to="/design-system"
                className={({ isActive }) =>
                  `app-nav__link${isActive ? " app-nav__link--active" : ""}`
                }
              >
                Design System
              </NavLink>
            </nav>
          </div>

          <div className="app-header__right">
            <Badge tone="accent" size="sm">
              Phase 1
            </Badge>
            <ThemeSwitch />
          </div>
        </div>
      </header>

      <main id="main-content" className="app-main" tabIndex={-1}>
        <Outlet />
      </main>

      <footer className="app-footer">
        <div className="app-footer__inner">
          <span>PulseGrid · IoT, Edge &amp; Homelab Telemetry Console</span>
          <span className="pg-mono">
            3-layer tokens · Dual REST + MCP architecture
          </span>
        </div>
      </footer>
    </div>
  );
}
