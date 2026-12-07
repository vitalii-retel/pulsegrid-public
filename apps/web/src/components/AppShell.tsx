import { useEffect, useRef } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { Badge, Button, ThemeSwitch, useToast } from "@pulsegrid/design-system";
import { useAuth } from "../auth/AuthContext.js";

export function AppShell() {
  const navigate = useNavigate();
  const { pathname, hash } = useLocation();
  const { notify } = useToast();
  const { status, user, activeWorkspace, logout } = useAuth();

  const prevPathnameRef = useRef(pathname);
  useEffect(() => {
    if (prevPathnameRef.current !== pathname) {
      prevPathnameRef.current = pathname;
      if (!hash && typeof window.scrollTo === "function") {
        window.scrollTo(0, 0);
      }
    }
  }, [pathname, hash]);

  const handleLogout = async () => {
    await logout();
    notify({
      tone: "info",
      title: "Signed out",
      description: "Session cookies cleared.",
    });
    navigate("/");
  };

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
              {status === "authenticated" ? (
                <>
                  <NavLink
                    to="/alerts"
                    className={({ isActive }) =>
                      `app-nav__link${isActive ? " app-nav__link--active" : ""}`
                    }
                  >
                    Alerts
                  </NavLink>
                  <NavLink
                    to="/commands"
                    className={({ isActive }) =>
                      `app-nav__link${isActive ? " app-nav__link--active" : ""}`
                    }
                  >
                    Commands
                  </NavLink>
                  <NavLink
                    to="/mcp-setup"
                    className={({ isActive }) =>
                      `app-nav__link${isActive ? " app-nav__link--active" : ""}`
                    }
                  >
                    MCP / API
                  </NavLink>
                </>
              ) : null}
              {status !== "authenticated" ? (
                <NavLink
                  to="/login"
                  className={({ isActive }) =>
                    `app-nav__link${isActive ? " app-nav__link--active" : ""}`
                  }
                >
                  Sign In
                </NavLink>
              ) : null}
            </nav>
          </div>

          <div className="app-header__right">
            {status === "authenticated" && user ? (
              <div className="header-session">
                {activeWorkspace ? (
                  <Badge tone={activeWorkspace.isDemo ? "accent" : "neutral"} size="sm">
                    {activeWorkspace.role}
                  </Badge>
                ) : null}
                <span className="header-session__email pg-mono">
                  {user.email}
                </span>
                <Button variant="ghost" size="sm" onClick={handleLogout}>
                  Sign Out
                </Button>
              </div>
            ) : (
              <Badge tone="accent" size="sm">
                Live Telemetry
              </Badge>
            )}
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
          <div className="app-footer__meta">
            <span className="pg-mono">
              3-layer tokens · Dual REST + MCP architecture
            </span>
            <span className="app-footer__sep" aria-hidden="true">
              ·
            </span>
            <NavLink
              to="/design-system"
              className={({ isActive }) =>
                `app-footer__link${isActive ? " app-footer__link--active" : ""}`
              }
            >
              Design System
            </NavLink>
          </div>
        </div>
      </footer>
    </div>
  );
}
