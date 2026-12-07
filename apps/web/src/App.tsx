import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
} from "react-router-dom";
import { ThemeProvider, ToastProvider } from "@pulsegrid/design-system";
import { AuthProvider } from "./auth/AuthContext.js";
import { AppShell } from "./components/AppShell.js";
import { AlertsPage } from "./pages/AlertsPage.js";
import { CommandsPage } from "./pages/CommandsPage.js";
import { DesignSystemPage } from "./pages/DesignSystemPage.js";
import { DeviceDetailPage } from "./pages/DeviceDetailPage.js";
import { LoginPage } from "./pages/LoginPage.js";
import { McpSetupPage } from "./pages/McpSetupPage.js";
import { OAuthAuthorizePage } from "./pages/OAuthAuthorizePage.js";
import { OverviewPage } from "./pages/OverviewPage.js";

export function AppRoutes() {
  const location = useLocation();
  const isPublicShowcaseOnly = location.pathname === "/design-system";

  return (
    <AuthProvider skipInitialFetch={isPublicShowcaseOnly}>
      <Routes>
        <Route element={<AppShell />}>
          <Route path="/" element={<OverviewPage />} />
          <Route path="/alerts" element={<AlertsPage />} />
          <Route path="/commands" element={<CommandsPage />} />
          <Route path="/mcp-setup" element={<McpSetupPage />} />
          <Route path="/oauth/authorize" element={<OAuthAuthorizePage />} />
          <Route path="/devices/:deviceId" element={<DeviceDetailPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/design-system" element={<DesignSystemPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </AuthProvider>
  );
}

export function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <BrowserRouter>
          <AppRoutes />
        </BrowserRouter>
      </ToastProvider>
    </ThemeProvider>
  );
}
