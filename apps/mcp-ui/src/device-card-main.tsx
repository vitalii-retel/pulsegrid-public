import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@pulsegrid/design-system/styles.css";
import "./styles/widgets.css";
import { DeviceCardWidget } from "./components/DeviceCardWidget.js";

const rootEl = document.getElementById("root");
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <DeviceCardWidget />
    </StrictMode>,
  );
}
