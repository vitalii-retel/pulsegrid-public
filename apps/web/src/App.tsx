import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { ThemeProvider, ToastProvider } from "@pulsegrid/design-system";
import { AppShell } from "./components/AppShell.js";
import { OverviewPage } from "./pages/OverviewPage.js";
import { DesignSystemPage } from "./pages/DesignSystemPage.js";

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route path="/" element={<OverviewPage />} />
        <Route path="/design-system" element={<DesignSystemPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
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
