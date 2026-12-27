// Real-browser OCR verification: runs `npm run build` (skip with
// OCR_CHECK_NO_BUILD=1), serves .build/web, generates an English + Hindi
// sample image in-page on a canvas (Nirmala UI is a Windows system font and
// covers Devanagari), then recognises it.
//
// Two paths, because the app renders the tool runner only for status
// "ready" (src/App.tsx). While image-ocr is gated the tool page has no file
// input, so the script drives the real UI when the runner exists, and while
// it does not, it confirms the gate and runs recognition in the same browser
// with the exact options from src/lib/ocr.ts, loading tesseract.js and the
// worker, cores and traineddata from the site's own /ocr/ folder. The client
// library is served from this check server under a same-origin path so the
// site's real Content-Security-Policy stays in force.
//
// Run: node scripts/ocr-browser-check.mjs
// Playwright browsers live in .build/browsers (or the main checkout's when
// run from a worktree); the script points there when PLAYWRIGHT_BROWSERS_PATH
// is unset.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = ".build/web";
const FIXTURE_DIR = ".build/fixtures";
const PORT = 4174;
const OCR_CLIENT = "/__ocr-client__/tesseract.min.js";
const repoRoot = fileURLToPath(new URL("..", import.meta.url));

if (!process.env.PLAYWRIGHT_BROWSERS_PATH) {
  // Browsers may sit in this checkout's .build/browsers or, from a worktree,
  // in the main checkout two levels up; use whichever exists.
  for (const candidate of [
    join(repoRoot, ".build", "browsers"),
    join(repoRoot, "..", "..", ".build", "browsers"),
  ]) {
    if (existsSync(candidate)) {
      process.env.PLAYWRIGHT_BROWSERS_PATH = candidate;
      break;
    }
  }
}
const { chromium } = await import("playwright");

if (!process.env.OCR_CHECK_NO_BUILD) {
  console.log("building (npm run build) ...");
  const build = spawnSync("npm run build", {
    cwd: repoRoot, stdio: "inherit", shell: process.platform === "win32",
  });
  if (build.status !== 0) {
    console.log("FAIL npm run build exited with", build.status);
    process.exit(1);
  }
}

const MIME = {
  ".html": "text/html", ".js": "text/javascript", ".css": "text/css",
  ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json", ".json": "application/json",
  ".traineddata": "application/octet-stream", ".wasm": "application/wasm",
};

// The tesseract.js client served same-origin, so the page's CSP allows it.
const clientBody = readFile(join(repoRoot, "node_modules", "tesseract.js", "dist", "tesseract.min.js"));

const server = createServer(async (req, res) => {
  const url = req.url.split("?")[0];
  if (url === OCR_CLIENT) {
    res.writeHead(200, { "content-type": MIME[".js"] });
    res.end(await clientBody);
    return;
  }
  const path = url === "/" ? "/index.html" : url;
  try {
    const body = await readFile(join(ROOT, path));
    res.writeHead(200, { "content-type": MIME[extname(path)] ?? "application/octet-stream" });
    res.end(body);
  } catch {
    const body = await readFile(join(ROOT, "index.html"));
    res.writeHead(200, { "content-type": "text/html" });
    res.end(body);
  }
});

await new Promise((resolve) => server.listen(PORT, "127.0.0.1", resolve));

const browser = await chromium.launch();
let failed = false;
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  // Every /ocr/ file the page really fetches: the proof of which cores ship.
  const ocrFiles = new Set();
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith("/ocr/")) ocrFiles.add(pathname.slice("/ocr/".length));
  });
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });

  await page.goto(`http://127.0.0.1:${PORT}/#/tool/image-ocr`, { waitUntil: "networkidle" });

  // Draw the sample in the browser so the glyphs come from the real system
  // font stack, then save the bytes as the reusable fixture.
  const fontOk = await page.evaluate(() => document.fonts.check('52px "Nirmala UI"'));
  const dataUrl = await page.evaluate(async () => {
    await document.fonts.ready;
    const canvas = document.createElement("canvas");
    canvas.width = 900;
    canvas.height = 300;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#111111";
    ctx.textBaseline = "top";
    ctx.font = '52px "Nirmala UI", sans-serif';
    ctx.fillText("Hello OmniConvert", 40, 40);
    ctx.fillText("नमस्ते दुनिया", 40, 150);
    return canvas.toDataURL("image/png");
  });
  const png = Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64");
  mkdirSync(FIXTURE_DIR, { recursive: true });
  writeFileSync(join(FIXTURE_DIR, "ocr-sample.png"), png);
  console.log(`Nirmala UI available in-page: ${fontOk}`);
  console.log(`sample saved: .build/fixtures/ocr-sample.png (${png.length} bytes)`);

  // Pre-flight the language data exactly as src/lib/ocr.ts does.
  const headStatus = await page.evaluate(async () => {
    const out = {};
    for (const lang of ["eng", "hin"]) {
      try {
        const response = await fetch(`/ocr/${lang}.traineddata`, { method: "HEAD" });
        out[lang] = response.status;
      } catch {
        out[lang] = "fetch failed";
      }
    }
    return out;
  });
  console.log(`traineddata HEAD /ocr/eng: ${headStatus.eng}, /ocr/hin: ${headStatus.hin}`);

  let cleaned = "";
  const runnerVisible = await page.locator('input[type="file"]').first()
    .waitFor({ state: "attached", timeout: 3000 }).then(() => true).catch(() => false);

  if (runnerVisible) {
    // The tool is "ready": drive the real UI end to end.
    console.log("tool page renders the runner: driving the real UI");
    await page.setInputFiles('input[type="file"]', {
      name: "ocr-sample.png", mimeType: "image/png", buffer: png,
    });
    await page.locator(".tool-inputs .select-button").click();
    await page.getByRole("option", { name: "English + Hindi" }).click();
    await page.getByRole("button", { name: "Run" }).click();
    cleaned = (await page.locator(".output-text").textContent({ timeout: 120_000 })) ?? "";
  } else {
    // The tool is gated: src/App.tsx renders no runner for it. Confirm the
    // gate, then run recognition with the app's own options and assets so
    // the pipeline is still proven in a real browser under the real CSP.
    console.log("tool page renders no runner: image-ocr is gated (expected before the flip)");
    cleaned = await page.evaluate(async ({ clientUrl, image }) => {
      await import(clientUrl);
      const { createWorker } = window.Tesseract;
      const worker = await createWorker("eng+hin", 1, {
        workerPath: "/ocr/worker.min.js",
        corePath: "/ocr/",
        langPath: "/ocr/",
        gzip: false,
        workerBlobURL: false,
      });
      try {
        const result = await worker.recognize(image);
        return result.data.text;
      } finally {
        await worker.terminate();
      }
    }, { clientUrl: OCR_CLIENT, image: dataUrl });
  }

  cleaned = cleaned.trim();
  // The tesseract core prints harmless config notices through console.error
  // (the LSTM traineddata does not carry legacy parameters); those are not
  // page errors. The verdict is the recognised content itself.
  const fatalErrors = errors.filter((message) => !/Parameter not found/.test(message));
  const gotEnglish = cleaned.includes("OmniConvert");
  const gotHindi = /\p{Script=Devanagari}/u.test(cleaned);
  failed = !(gotEnglish && gotHindi) || fatalErrors.length > 0;
  console.log("ocr files requested:", [...ocrFiles].join(", ") || "(none)");
  console.log(failed ? "FAIL" : "PASS",
    `OCR returned ${cleaned.length} chars; English text ${gotEnglish ? "found" : "MISSING"}, Devanagari text ${gotHindi ? "found" : "MISSING"}`);
  console.log("--- recognised text ---");
  console.log(cleaned || "(empty)");
  console.log("--- end ---");
  if (errors.length > 0) console.log("console errors:", errors.join(" | ").slice(0, 300));
} catch (error) {
  failed = true;
  console.log("FAIL", String(error).slice(0, 400));
} finally {
  await browser.close();
  server.close();
}
process.exit(failed ? 1 : 0);
