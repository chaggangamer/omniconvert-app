// Real-browser verification of the built site. Starts a static server on
// 127.0.0.1, drives the page at 360x800 and 1280x800, and saves screenshots
// to docs/screens/. Run: node scripts/browser-check.mjs
// Requires PLAYWRIGHT_BROWSERS_PATH pointing at .build/browsers.
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname } from "node:path";
import { chromium } from "playwright";

const ROOT = ".build/web";
const SCREENS = "docs/screens";
const PORT = 4173;

const MIME = {
  ".html": "text/html", ".js": "text/javascript", ".css": "text/css",
  ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json", ".json": "application/json",
};

const server = createServer(async (req, res) => {
  const url = req.url.split("?")[0];
  const path = url === "/" ? "/index.html" : url;
  try {
    const body = await readFile(join(ROOT, path));
    res.writeHead(200, { "content-type": MIME[extname(path)] ?? "application/octet-stream" });
    res.end(body);
  } catch {
    // SPA: anything unknown gets the shell (hash routing handles the rest).
    const body = await readFile(join(ROOT, "index.html"));
    res.writeHead(200, { "content-type": "text/html" });
    res.end(body);
  }
});

const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
};

mkdirSync(SCREENS, { recursive: true });

await new Promise((resolve) => server.listen(PORT, "127.0.0.1", resolve));

const browser = await chromium.launch();
try {
  for (const [label, width, height] of [["mobile", 360, 800], ["desktop", 1280, 800]]) {
    const context = await browser.newContext({ viewport: { width, height } });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });

    await page.goto(`http://127.0.0.1:${PORT}/#/`, { waitUntil: "networkidle" });
    check(`${label}: home renders the drop zone`, await page.getByText("Drop files here").isVisible());
    check(`${label}: no console errors on load`, errors.length === 0, errors.join(" | ").slice(0, 200));
    await page.screenshot({ path: `${SCREENS}/home-${label}.png`, fullPage: false });

    // Keyboard first, while this tab has no focus history to restore from.
    await page.evaluate(() => document.activeElement?.blur());
    await page.keyboard.press("Tab");
    const focusInfo = await page.evaluate(() => ({
      active: document.activeElement?.className ?? "",
    }));
    check(`${label}: keyboard reaches the skip link first`, focusInfo.active.includes("skip-link"), focusInfo.active);

    // Command palette via Ctrl+K.
    await page.keyboard.press("ControlOrMeta+k");
    await page.getByPlaceholder("Search tools").fill("json");
    await page.keyboard.press("Enter");
    await page.waitForURL(/tool\/json-format/);
    check(`${label}: Ctrl+K opens the palette and opens a tool`, page.url().includes("json-format"));

    // A ready tool actually runs (live): type JSON, wait past the debounce.
    await page.locator("textarea").first().fill('{"b":1,"a":2}');
    const output = await page.locator(".output-text").first().waitFor({ timeout: 4000 })
      .then(() => page.locator(".output-text").first().textContent())
      .catch(() => null);
    check(`${label}: json-format runs live`, (output ?? "").includes('"a"'), (output ?? "").slice(0, 60));

    // Theme switch.
    await page.getByRole("button", { name: /Switch to (light|dark) theme/ }).click();
    const theme = await page.evaluate(() => document.documentElement.dataset.theme);
    check(`${label}: theme toggles`, theme === "light" || theme === "dark", `data-theme=${theme}`);

    // Hindi switch: the button shows the language you would switch TO.
    await page.locator(".lang-button").click();
    check(`${label}: Hindi applies`, await page.locator(".home-title, .tool-title").first().evaluate(
      (node) => /[\u0900-\u097F]/.test(node.textContent ?? "")));
    await page.screenshot({ path: `${SCREENS}/hindi-${label}.png` });
    await page.locator(".lang-button").click();

    // One tool per ready category via the palette.
    for (const [query, urlPart] of [
      ["hash file", "hash-file"], ["pdf merge", "pdf-merge"], ["zip create", "zip-create"],
      ["timestamp", "timestamp"], ["regex", "regex-test"],
    ]) {
      await page.keyboard.press("ControlOrMeta+k");
      await page.getByPlaceholder("Search tools").fill(query);
      await page.keyboard.press("Enter");
      const ok = page.waitForURL(new RegExp(urlPart), { timeout: 3000 })
        .then(() => true).catch(() => false);
      check(`${label}: palette routes to ${urlPart}`, await ok);
    }

    // File-drop routing with setInputFiles (same pipeline as drag-drop).
    const png = Uint8Array.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 73, 72, 68, 82,
      0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 31, 21, 196, 137, 0, 0, 0, 13, 73, 68,
      65, 84, 120, 156, 98, 0, 1, 0, 0, 5, 0, 1, 13, 10, 45, 180, 0, 0, 0, 0, 73, 69,
      78, 68, 174, 66, 96, 130,
    ]);
    // The drop zone lives on the home page; return there first.
    await page.goto(`http://127.0.0.1:${PORT}/#/`, { waitUntil: "networkidle" });
    const chooser = page.waitForEvent("filechooser");
    await page.locator(".dropzone").click();
    await (await chooser).setFiles([{ name: "dot.png", mimeType: "image/png", buffer: Buffer.from(png) }]);
    check(`${label}: dropped PNG routes to a tool page`, await page.waitForURL(/#\/tool\//, { timeout: 3000 }).then(() => true).catch(() => false), page.url().split("#")[1] ?? "");

    await context.close();
  }

  // The 300 MB hash with progress and cancel, in its own context.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    await page.goto(`http://127.0.0.1:${PORT}/#/tool/hash-file`, { waitUntil: "networkidle" });
    const big = Buffer.alloc(300 * 1024 * 1024);
    big.write("checksum-me", 0);
    const bigPath = join(".build", "big.bin");
    writeFileSync(bigPath, big);
    await page.locator('input[type="file"]').first().setInputFiles(bigPath);
    await page.getByRole("button", { name: "Run" }).click();
    const sawProgress = await page.locator(".tool-progress").waitFor({ timeout: 5000 }).then(() => true).catch(() => false);
    check("hash: progress indicator appears", sawProgress);
    await page.getByRole("button", { name: "Cancel" }).click();
    const stopped = await page.getByText("Stopped. Nothing was written.").waitFor({ timeout: 3000 }).then(() => true).catch(() => false);
    check("hash: cancel shows the stopped state", stopped);

    // Let it finish this time and check a digest comes out.
    await page.getByRole("button", { name: "Run" }).click();
    const digest = await page.locator(".output-text").waitFor({ timeout: 30000 }).then(() => true).catch(() => false);
    check("hash: completes with a digest", digest);
    await page.screenshot({ path: `${SCREENS}/hash.png` });
    await context.close();
  }

  // Offline reload after the service worker installs.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    await page.goto(`http://127.0.0.1:${PORT}/#/`, { waitUntil: "networkidle" });
    const installed = await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.ready;
      return registration.active !== null;
    });
    check("offline: service worker installs", installed);
    await context.setOffline(true);
    await page.reload({ waitUntil: "domcontentloaded" });
    check("offline: reload renders the shell", await page.getByText("Drop files here").isVisible());
    await page.screenshot({ path: `${SCREENS}/offline.png` });
    await context.setOffline(false);
    await context.close();
  }
} finally {
  await browser.close();
  server.close();
}

const failed = results.filter((item) => !item.ok);
writeFileSync(join(SCREENS, "results.json"), JSON.stringify(results, null, 2));
console.log(`\n${results.length - failed.length}/${results.length} checks passed${failed.length ? `, ${failed.length} FAILED` : ""}`);
process.exit(failed.length === 0 ? 0 : 1);
