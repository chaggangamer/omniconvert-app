import tailwind from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { APP_NAME } from "./src/appname.ts";

// Policy for the static site. It goes into built HTML only: the dev server
// and the React refresh plugin rely on inline scripts, and desktop builds
// take their policy from tauri.conf.json, which must also allow IPC.
const WEB_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "frame-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

function buildEnv(name: string): string | undefined {
  return (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.[name];
}

function siteHtml(): Plugin {
  let building = false;
  return {
    name: "omniconvert:site-html",
    apply(_config, env) {
      building = env.command === "build";
      return true;
    },
    transformIndexHtml(html) {
      // The name comes from src/appname.ts so a rename stays one edit.
      let out = html.replace("%APP_NAME%", APP_NAME);
      // The Tauri CLI sets this before running the build.
      if (building && !buildEnv("TAURI_ENV_PLATFORM")) {
        out = out.replace("<head>", `<head>\n    <meta http-equiv="Content-Security-Policy" content="${WEB_CSP}" />`);
      }
      return out;
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwind(), siteHtml()],
  // GitHub Pages serves the site under /OmniConvert/; set VITE_BASE for that
  // build (the desktop and local builds keep "/").
  base: buildEnv("VITE_BASE") ?? "/",
  publicDir: "brand",
  clearScreen: false,
  server: { host: "127.0.0.1", port: 1420, strictPort: true },
  build: { target: "chrome105", outDir: ".build/web" },
});
