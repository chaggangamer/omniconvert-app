// Deploys check: build with VITE_BASE=/OmniConvert/ and verify the site works
// from a subfolder — home, a live tool, service-worker install and offline
// reload. Run: PLAYWRIGHT_BROWSERS_PATH=.build/browsers node scripts/browser-check-subpath.mjs
import { rmSync } from "node:fs";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname, normalize } from "node:path";
import { build } from "vite";
import { chromium } from "playwright";

const OUT = ".build/web-subpath";
const BASE = "/OmniConvert/";
const PORT = 4175;
const SCREENS = "docs/screens";

const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
};

rmSync(OUT, { recursive: true, force: true });
await build({ logLevel: "error", base: BASE, build: { outDir: OUT, emptyOutDir: true } });
check("build with base=/OmniConvert/ succeeds", true);

const MIME = {
  ".html": "text/html", ".js": "text/javascript", ".css": "text/css",
  ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json", ".json": "application/json",
};

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  if (!url.pathname.startsWith(`${BASE.slice(0, -1)}`)) {
    res.writeHead(404).end("not found");
    return;
  }
  const rel = url.pathname.slice(BASE.length - 1) || "/";
  const path = rel === "/" ? "/index.html" : rel;
  try {
    const body = await readFile(join(OUT, normalize(path)));
    res.writeHead(200, { "content-type": MIME[extname(path)] ?? "application/octet-stream" });
    res.end(body);
  } catch {
    res.writeHead(404).end("missing");
  }
});
await new Promise((resolve) => server.listen(PORT, "127.0.0.1", resolve));

const browser = await chromium.launch();
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  await page.goto(`http://127.0.0.1:${PORT}${BASE}`, { waitUntil: "networkidle" });
  check("subpath: home renders", await page.getByText("Drop files here").isVisible());
  check("subpath: base is applied to assets", await page.evaluate(() =>
    [...document.scripts].every((script) => !script.src.includes("/assets/") || script.src.includes("/OmniConvert/"))));

  // A live tool run from the subpath.
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByPlaceholder("Search tools").fill("json");
  await page.keyboard.press("Enter");
  await page.locator("textarea").first().fill('{"a":1}');
  const output = await page.locator(".output-text").first().waitFor({ timeout: 4000 })
    .then(() => page.locator(".output-text").first().textContent()).catch(() => null);
  check("subpath: json tool runs", (output ?? "").includes('"a"'));
  await page.screenshot({ path: `${SCREENS}/subpath-tool.png` });

  // Back home, service worker installs and an offline reload renders.
  await page.goto(`http://127.0.0.1:${PORT}${BASE}`, { waitUntil: "networkidle" });
  const installed = await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    return registration.active !== null && registration.scope.includes("/OmniConvert/");
  });
  check("subpath: service worker installs with the right scope", installed);
  await context.setOffline(true);
  await page.reload({ waitUntil: "domcontentloaded" });
  check("subpath: offline reload renders", await page.getByText("Drop files here").isVisible());
  await page.screenshot({ path: `${SCREENS}/subpath-offline.png` });
  await context.setOffline(false);
  await context.close();
} finally {
  await browser.close();
  server.close();
}

const failed = results.filter((item) => !item.ok);
console.log(`\n${results.length - failed.length}/${results.length} subpath checks passed${failed.length ? `, ${failed.length} FAILED` : ""}`);
process.exit(failed.length === 0 ? 0 : 1);
