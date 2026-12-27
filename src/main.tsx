import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import { APP_NAME } from "./appname.ts";
import { inDesktop } from "./lib/env.ts";
// Self-hosted Space Grotesk (latin); Hindi falls back to Nirmala UI via the
// font stack in shared/tokens.css. No remote font requests.
import "@fontsource/space-grotesk/latin-400.css";
import "@fontsource/space-grotesk/latin-500.css";
import "@fontsource/space-grotesk/latin-700.css";
import "./styles.css";
import "./ui/shell.css";

document.title = APP_NAME;

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Offline support for the static site. The desktop shell serves its own
// assets and must not register a service worker.
if (import.meta.env.PROD && !inDesktop() && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {
      // Offline support is optional; the site works without it.
    });
  });
}
