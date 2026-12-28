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

// Phone keyboards: the on-screen keyboard shrinks the visual viewport, not
// the layout viewport, so the focused field can hide behind it. Scroll the
// focused element into the visual viewport whenever it moves.
{
  const viewport = typeof window !== "undefined" ? window.visualViewport : null;
  if (viewport) {
  viewport.addEventListener("resize", () => {
      const active = document.activeElement;
      if (active instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)) {
        active.scrollIntoView({ block: "nearest" });
      }
    });
  }
}

// Android hardware back: the APK shares the hash router, so the button must
// walk router history instead of leaving the app. Capacitor fires
// `backButton`; plain browsers already get this from history semantics.
{
  const wire = () => {
    const capacitor = (window as unknown as { Capacitor?: { Plugins?: { App?: { addListener?: (event: string, handler: () => void) => void } } } }).Capacitor;
    if (!capacitor) return;
    capacitor.Plugins?.App?.addListener?.("backButton", () => {
      if (window.history.length > 1) window.history.back();
      else window.location.hash = "#/";
    });
  };
  if (typeof window !== "undefined") {
    if ("Capacitor" in window) wire();
    else window.addEventListener("load", wire, { once: true });
  }
}

// Offline support for the static site. The desktop shell serves its own
// assets and must not register a service worker.
if (import.meta.env.PROD && !inDesktop() && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {
      // Offline support is optional; the site works without it.
    });
  });
}
