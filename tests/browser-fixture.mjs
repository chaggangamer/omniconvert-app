import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { once } from "node:events";
import { chromium } from "playwright";

const types = {
  html: "text/html", js: "text/javascript", css: "text/css",
  svg: "image/svg+xml", png: "image/png", ico: "image/x-icon", webmanifest: "application/manifest+json", wasm: "application/wasm",
};

export async function startBrowser(test, directory, prefix = "/", overrides = {}) {
  const server = createServer(async (request, response) => {
    const path = new URL(request.url, "http://localhost").pathname;
    const name = path.slice(prefix.length) || "index.html";
    const type = types[name.split(".").at(-1)];
    if (!path.startsWith(prefix) || !/^[\w/-]+\.[\w.-]+$/.test(name) || !type) {
      response.writeHead(404).end();
      return;
    }
    try {
      const bytes = overrides[name] ?? await readFile(new URL(`../${directory}/${name}`, import.meta.url));
      response.writeHead(200, { "Content-Type": type }).end(bytes);
    } catch (error) {
      response.writeHead(error.code === "ENOENT" ? 404 : 500).end();
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  test.after(() => server.close());
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined });
  test.after(() => browser.close());
  return { browser, url: `http://127.0.0.1:${server.address().port}${prefix}` };
}

export async function mockDesktop(context, setup = {}) {
  await context.addInitScript(({ outputDir, files, folders, jobs, formats, delays }) => {
    const callbacks = new Map();
    const listeners = new Map();
    let nextCallback = 0;
    let settings = { outputDir: localStorage.getItem("test-output") ?? outputDir, theme: localStorage.getItem("test-theme") ?? "system" };
    window.desktopTest = {
      requests: [],
      drop: (...paths) => {
        for (const { event, handler } of listeners.values()) {
          if (event === "tauri://drag-drop") callbacks.get(handler)({ payload: { paths, position: { x: 200, y: 230 } } });
        }
      },
      listening: () => [...listeners.values()].some(({ event }) => event === "tauri://drag-drop"),
    };
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main" } },
      transformCallback: (handler) => { callbacks.set(++nextCallback, handler); return nextCallback; },
      async invoke(command, args) {
        if (delays[command]) await new Promise((resolve) => setTimeout(resolve, delays[command]));
        switch (command) {
          case "plugin:event|listen": listeners.set(args.handler, args); return args.handler;
          case "plugin:event|unlisten": listeners.delete(args.eventId); return;
          case "plugin:dialog|open": return args.options.directory ? folders.shift() : files.shift();
          case "get_settings": return settings;
          case "save_settings":
            settings = args.settings;
            localStorage.setItem("test-output", settings.outputDir);
            localStorage.setItem("test-theme", settings.theme);
            return settings;
          case "get_diagnostics": return { dataDir: "Test data", engineDir: "Test engines", platform: "Test", version: "test" };
          case "list_jobs": return jobs;
          case "list_dependencies": return [];
          case "watch_rule": return null;
          case "inspect_files": return args.paths.map((path) => ({ path, name: path.split("/").at(-1), kind: "image", format: "png" }));
          case "conversion_capabilities":
            return { formats, hardwareFormats: [], defaults: [], operations: ["convert"], error: null };
          case "enqueue": window.desktopTest.requests.push(args.request); return jobs[0];
          case "open_output_folder":
          case "open_result":
          case "retry_job":
          case "cancel_job": window.desktopTest.requests.push({ command, ...args }); return;
          default: throw new Error(`Unexpected command ${command}`);
        }
      },
    };
  }, { outputDir: "C:/Converted", files: [], folders: [], jobs: [], formats: ["png", "jpeg", "webp"], delays: {}, ...setup });
}
