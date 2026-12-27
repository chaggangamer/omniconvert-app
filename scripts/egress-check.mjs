// Zero-egress proof: serves .build/web on 127.0.0.1, records or blocks every
// request the page makes, then drives every ready browser tool with a tiny
// fixture and asserts it reaches its success or honest error state without
// one single request leaving the machine.
//
// Allowed traffic: the local test server (127.0.0.1/localhost on the chosen
// port) and blob:/data: URLs. Anything else is aborted, recorded as a
// violation and fails the run. Console CSP refusals that name a remote URL
// also count (a request blocked by the policy never reaches the network
// layer, so the route interceptor alone cannot see the attempt).
//
// Run: npm run build (if .build/web is missing), then
//   PLAYWRIGHT_BROWSERS_PATH=C:/dev/OmniConvert/.build/browsers node scripts/egress-check.mjs
//
// Exit codes: 0 clean, 1 egress violation, 2 a tool could not be driven
// (missing fixture engine, timeout) or the app failed to load.
import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { join, extname } from "node:path";
import { chromium } from "playwright";
import { zipSync, strToU8 } from "fflate";

const ROOT = ".build/web";
const TMP = ".build/tmp/egress";
const PORT = 4199;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const DEFAULT_TIMEOUT = 10_000;
// OCR initializes a wasm engine and video encodes frames: give them room.
const SLOW = { "image-ocr": 30_000, "pdf-ocr": 30_000, "video-convert-browser": 30_000 };

const MIME = {
  ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css",
  ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json", ".json": "application/json",
  ".wasm": "application/wasm", ".traineddata": "application/octet-stream",
};

// ---- fixtures -------------------------------------------------------------

function makeWav() {
  const rate = 8000;
  const count = Math.floor(rate * 0.2);
  const data = Buffer.alloc(44 + count * 2);
  data.write("RIFF", 0); data.writeUInt32LE(36 + count * 2, 4); data.write("WAVE", 8);
  data.write("fmt ", 12); data.writeUInt32LE(16, 16); data.writeUInt16LE(1, 20);
  data.writeUInt16LE(1, 22); data.writeUInt32LE(rate, 24); data.writeUInt32LE(rate * 2, 28);
  data.writeUInt16LE(2, 32); data.writeUInt16LE(16, 34);
  data.write("data", 36); data.writeUInt32LE(count * 2, 40);
  for (let i = 0; i < count; i += 1) {
    data.writeInt16LE(Math.round(6000 * Math.sin((2 * Math.PI * 440 * i) / rate)), 44 + i * 2);
  }
  return data;
}

async function makePdf() {
  // Two pages with text and a real form field, so pdf-forms has work to do
  // and pdf-delete can drop one page without emptying the document.
  const mod = await import("pdf-lib");
  const { PDFDocument, StandardFonts } = mod.default ?? mod;
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const first = doc.addPage([200, 200]);
  first.drawText("Hello OmniConvert", { x: 20, y: 150, font, size: 12 });
  const second = doc.addPage([200, 200]);
  second.drawText("Page two", { x: 20, y: 150, font, size: 12 });
  const field = doc.getForm().createTextField("name");
  field.setText("Ada");
  field.addToPage(first);
  return Buffer.from(await doc.save());
}

async function makeXlsx() {
  const ExcelJS = (await import("exceljs")).default;
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("Sheet1");
  sheet.addRow(["name", "value"]);
  sheet.addRow(["a", 1]);
  return Buffer.from(await book.xlsx.writeBuffer());
}

function makeMp4() {
  try {
    execFileSync("ffmpeg", [
      "-y", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc=duration=1:size=320x240:rate=10",
      "-pix_fmt", "yuv420p", join(TMP, "tiny.mp4"),
    ], { stdio: "pipe" });
    return true;
  } catch {
    return false;
  }
}

// Sample text by field id; tools reuse ids, so one table covers most fields.
const TEXT_SAMPLES = {
  text: "Hello world example",
  message: "hello world",
  schema: '{"type":"object","properties":{"name":{"type":"string"}},"required":["name"]}',
  data: '{"name":"Ada"}',
  left: "alpha\nbeta",
  right: "alpha\ngamma",
  find: "beta",
  replace: "gamma",
  pattern: "wor.d",
  pages: "1",
  colors: "#ff0000\n#00ff00\n#0000ff",
  color: "#3366ff",
  expression: "*/5 * * * *",
  when: "2026-01-15T10:30:00Z",
  key: "shared-secret",
  password: "correct horse battery staple",
  hash: "",
  prefix: "sk",
  name: "omniconvert",
  description: "A local-first file toolbox.",
  features: "- Runs offline\n- No accounts",
  install: "npm install",
  usage: "npx omniconvert",
  licence: "MIT",
  subject: "add egress check",
  body: "- checks every tool",
  breakingText: "",
  items: "1, Widget, 19.99",
  from: "2026-01-01",
  to: "2026-02-01",
  first: "#ffffff",
  second: "#000000",
  values: "name=Ada",
};

// Per-tool text on top of the field table, for ids several tools share.
const TOOL_TEXT = {
  "json-format": { text: '{"b":1,"a":[1,2,3]}' },
  "json-csv": { text: '{"b":1,"a":[1,2,3]}' },
  "json-xlsx": { text: '{"b":1,"a":[1,2,3]}' },
  "json-types": { text: '{"b":1,"a":[1,2,3]}' },
  "json-toml": { text: '{"b":1,"a":[1,2,3]}' },
  "json-yaml": { text: '{"b":1,"a":[1,2,3]}' },
  "toml-format": { text: 'title = "demo"\nport = 8080\n' },
  "toml-json": { text: 'title = "demo"\nport = 8080\n' },
  "xml-format": { text: '<root><item id="1">alpha</item><item>beta</item></root>' },
  "xml-json": { text: '<root><item id="1">alpha</item><item>beta</item></root>' },
  "csv-json": { text: "name,age\nAda,36" },
  "js-minify": { text: "const answer = 42;\nfunction twice(x) { return x * 2; }" },
  "css-format": { text: "body { margin: 0; padding: 4px; }" },
  "jwt-decode": { text: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJhZGEifQ.sig" },
  "jwt-sign": { header: '{"alg":"HS256","typ":"JWT"}', payload: '{"sub":"ada"}' },
  "css-gradient": { from: "#ff0000", to: "#0000ff" },
  "statistics": { text: "4 8 15 16 23 42" },
  "base-convert": { value: "255" },
  // lane-4 parity tools: give every textarea/text field a working sample.
  "calc": { text: "(2+3)*4" },
  "url-parse": { text: "https://example.com/a?x=1&y=2" },
  "git-explain": { text: "git push --force origin main" },
  "token-estimate": { text: "one two three four five" },
  "query-json": { text: '{"items":[{"price":5},{"price":15}]}', path: "$.items[*].price" },
  "subnet": { text: "192.168.1.130/26" },
  "number-words": { value: "1234567" },
  "roman": { text: "2026" },
  "chmod": { text: "755" },
  "badge": { label: "build", value: "passing" },
  "layout-fixer": { text: "ghbdtn vbh" },
  "translit": { text: "नमस्ते" },
  "type-scale": { base: 16 },
  "privacy-policy": { name: "OmniConvert", contact: "me@example.com", files: true },
  "palette": { file: ["tiny.png"] },
  "audio-wave": { file: ["tiny.wav"] },
  "meta-tags": { title: "My page", description: "A local-first toolbox" },
  "licence-picker": { year: "2026", holder: "Ada Lovelace" },
  "random": { items: "alpha\nbeta\ngamma" },
  "headers-parse": { text: "Content-Type: text/html\nSet-Cookie: a=1;" },
  "md-table": { text: "| a | b |\n| --- | --- |\n| 1 | 2 |" },
  "csv-analyze": { text: "name,age\nAda,36\nGrace,45" },
  "table-csv": { text: "<table><tr><td>a</td><td>b</td></tr></table>" },
  "json-view": { text: '{"a":{"b":[1,2]}}' },
  "file-detect": { hex: "25 50 44 46 2d 31 2e 34" },
  // The array-of-object converters want a top-level array.
  "json-csv": { text: '[{"name":"Ada","age":36},{"name":"Grace","age":45}]' },
  "json-xlsx": { text: '[{"name":"Ada","age":36},{"name":"Grace","age":45}]' },
  // Two-page fixture: drop page 2, the tool refuses deleting every page.
  "pdf-delete": { pages: "2" },
};

// Numbers that start empty and would leave a tool unable to do real work.
const TOOL_NUMBERS = {
  "image-crop": { left: 0, top: 0, width: 96, height: 96 },
  "audio-trim": { start: 0, end: 0.15 },
  "audio-convert": { start: 0, end: 0.15 },
  "video-convert-browser": { start: 0, duration: 1, bitrate: 1 },
  "pdf-crop": { left: 10, top: 10, right: 180, bottom: 180 },
  "base-convert": { from: 10, to: 16 },
};

// Select overrides by option label (the listbox is a custom component).
const TOOL_SELECTS = {
  // The headline OCR case: combined English + Hindi language data.
  "image-ocr": { lang: "English + Hindi" },
  // Default mode extracts; pack mode proves the tar builder too.
  "tar-gzip": { mode: "Pack into .tar" },
};

// File overrides where one fixture is not enough.
const TOOL_FILES = {
  "pdf-merge": { file: ["tiny.pdf", "tiny.pdf"] },
};

// Toggle overrides by field id, for tools whose defaults all switch off.
const TOOL_TOGGLES = {
  "gitignore": ["node"],
};

async function buildFixtures(page) {
  mkdirSync(TMP, { recursive: true });
  const put = (name, data) => writeFileSync(join(TMP, name), data);
  put("tiny.json", '{"b":1,"a":[1,2,3],"s":"hi"}');
  put("tiny.csv", "name,age\nAda,36\nGrace,45");
  put("tiny.yaml", "name: ada\nvalues:\n  - 1\n  - 2\n");
  put("tiny.toml", 'name = "ada"\nport = 8080\n');
  put("tiny.xml", "<root><item id=\"1\">alpha</item><item>beta</item></root>");
  put("tiny.html", "<h1>Hello</h1><p>World of <b>tools</b>.</p>");
  put("tiny.svg", '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="#3366ff"/></svg>');
  put("note.txt", "pack me\n");
  put("tiny.zip", zipSync({ "a.txt": strToU8("hello"), "dir/b.txt": strToU8("there") }));
  put("tiny.epub", zipSync({
    mimetype: strToU8("application/epub+zip"),
    "META-INF/container.xml": strToU8('<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/chapter.xhtml" media-type="application/xhtml+xml"/></rootfiles></container>'),
    "OEBPS/chapter.xhtml": strToU8("<html><body><h1>Chapter</h1><p>Once upon a time.</p></body></html>"),
  }));
  put("tiny.wav", makeWav());
  put("tiny.pdf", await makePdf());
  put("tiny.xlsx", await makeXlsx());
  const mp4ok = makeMp4();
  // The OCR target is drawn in the browser: white page, dark text.
  const dataUrl = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 320; canvas.height = 96;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, 320, 96);
    ctx.fillStyle = "#111111"; ctx.font = "bold 32px sans-serif";
    ctx.fillText("HELLO 123", 20, 60);
    return canvas.toDataURL("image/png");
  });
  put("tiny.png", Buffer.from(dataUrl.replace(/^data:image\/png;base64,/, ""), "base64"));
  return { mp4ok };
}

function fixtureFor(accept) {
  const set = new Set(accept);
  if (set.has("pdf")) return "tiny.pdf";
  if (set.has("xlsx")) return "tiny.xlsx";
  if (set.has("epub")) return "tiny.epub";
  if (set.has("zip")) return "tiny.zip";
  if (set.has("svg")) return "tiny.svg";
  if (set.has("mp4")) return "tiny.mp4";
  if (set.has("mp3") || set.has("wav") || set.has("ogg") || set.has("flac") || set.has("m4a") || set.has("aac")) return "tiny.wav";
  if (set.has("jpg") || set.has("jpeg") || set.has("png") || set.has("webp") || set.has("bmp") || set.has("gif")) return "tiny.png";
  if (set.has("csv") || set.has("txt")) return "tiny.csv";
  if (set.has("html") || set.has("htm")) return "tiny.html";
  if (set.has("json")) return "tiny.json";
  if (set.has("xml")) return "tiny.xml";
  if (set.has("yaml") || set.has("yml")) return "tiny.yaml";
  if (set.has("toml")) return "tiny.toml";
  return "note.txt";
}

// ---- the check ------------------------------------------------------------

if (!existsSync(join(ROOT, "index.html"))) {
  console.error(`No build at ${ROOT}. Run: npm run build`);
  process.exit(2);
}

const { tools } = await import("../src/tools/registry.ts");
const ready = tools.filter((tool) => tool.status === "ready" && tool.runsIn === "browser");
console.log(`Driving ${ready.length} ready browser tools at ${ORIGIN} ...`);

const server = createServer(async (req, res) => {
  const path = req.url.split("?")[0] === "/" ? "/index.html" : req.url.split("?")[0];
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

const violations = [];
let current = { id: "(startup)" };
const allowed = (url) => {
  if (url.startsWith("blob:") || url.startsWith("data:")) return true;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return true;
    return (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost") && parsed.port === String(PORT);
  } catch {
    return false;
  }
};

const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width: 1280, height: 800 },
  // A service worker's fetches bypass route interception in Playwright, so
  // the SW is blocked: every request the app can make stays page-visible.
  serviceWorkers: "block",
});
context.route("**/*", (route) => {
  const url = route.request().url();
  if (allowed(url)) return route.continue();
  violations.push({ tool: current.id, url });
  return route.abort("blocked");
});

const crashes = [];
const page = await context.newPage();
page.on("console", (message) => {
  if (message.type() !== "error") return;
  const text = message.text();
  const remote = text.match(/https?:\/\/[^\s"']+/g)?.filter((url) => !allowed(url)) ?? [];
  if (/Refused to (load|connect|execute)/.test(text) && remote.length > 0) {
    for (const url of remote) violations.push({ tool: current.id, url, via: "CSP refusal" });
  }
});
page.on("pageerror", (error) => crashes.push({ tool: current.id, error: String(error).slice(0, 200) }));

const outcomes = [];
const record = (tool, state, detail = "") => {
  outcomes.push({ id: tool.id, state, detail });
  const mark = state === "output" ? "PASS" : state === "error" ? "PASS" : state.toUpperCase();
  console.log(`${mark.padEnd(8)} ${tool.id}${detail ? ` — ${detail}` : ""}`);
};

try {
  const { mp4ok } = await buildFixtures(page);
  for (const tool of ready) {
    current = { id: tool.id };
    const timeout = SLOW[tool.id] ?? DEFAULT_TIMEOUT;
    const skips = [];
    if (tool.id === "video-convert-browser" && !mp4ok) skips.push("no ffmpeg for the MP4 fixture");
    if (skips.length > 0) { record(tool, "skipped", skips.join("; ")); continue; }
    try {
      await page.goto(`${ORIGIN}/#/tool/${tool.id}`, { waitUntil: "load", timeout: 15_000 });
      await page.waitForSelector(".tool-runner", { timeout: 5_000 });
    } catch (error) {
      record(tool, "failed", `page did not load the tool: ${String(error).split("\n")[0]}`);
      continue;
    }

    // Select overrides (custom listbox: click the button, click the option).
    for (const [fieldId, label] of Object.entries(TOOL_SELECTS[tool.id] ?? {})) {
      const field = tool.fields?.find((item) => item.id === fieldId);
      if (!field || field.type !== "select") continue;
      const index = (tool.fields ?? []).filter((item) => item.type === "select").findIndex((item) => item.id === fieldId);
      await page.locator(".select-button").nth(index).click();
      await page.getByRole("option", { name: label, exact: true }).click();
    }

    // Files: the hidden inputs appear in field order.
    const fileFields = (tool.fields ?? []).filter((field) => field.type === "file");
    let fileIndex = 0;
    for (const field of fileFields) {
      const names = TOOL_FILES[tool.id]?.[field.id] ?? [fixtureFor(field.accept)];
      if (names.includes("tiny.mp4") && !mp4ok) { skips.push("MP4 fixture unavailable"); continue; }
      await page.locator('input[type="file"]').nth(fileIndex++)
        .setInputFiles(names.map((name) => join(TMP, name)));
    }

    // Text fields, in their own DOM order; number overrides in numeric order.
    let area = 0; let single = 0; let number = 0;
    for (const field of tool.fields ?? []) {
      if (field.type === "textarea") {
        const sample = TOOL_TEXT[tool.id]?.[field.id] ?? TEXT_SAMPLES[field.id] ?? "Sample input 123";
        await page.locator("textarea").nth(area++).fill(sample);
      } else if (field.type === "text") {
        const sample = TOOL_TEXT[tool.id]?.[field.id] ?? TEXT_SAMPLES[field.id] ?? "Sample input 123";
        await page.locator('input[type="text"]').nth(single++).fill(sample);
      } else if (field.type === "number") {
        const override = TOOL_NUMBERS[tool.id]?.[field.id];
        const box = page.locator('input[type="number"]').nth(number++);
        if (override !== undefined) await box.fill(String(override));
      }
    }

    // Toggle overrides, matched by their order among the switch fields.
    const toggles = (TOOL_TOGGLES[tool.id] ?? []);
    for (const id of toggles) {
      const index = (tool.fields ?? []).filter((field) => field.type === "toggle").findIndex((field) => field.id === id);
      if (index >= 0) await page.getByRole("switch").nth(index).click();
    }

    if (!tool.live) {
      const run = page.getByRole("button", { name: "Run", exact: true });
      if (await run.isDisabled()) { record(tool, "failed", "Run stayed disabled"); continue; }
      await run.click();
    }

    // Prefer the success state; only fall back to reading the error notice
    // after the success selectors had their whole timeout.
    const success = await page.waitForSelector(
      ".tool-output .output-text, .tool-output .file-list li, .tool-output .output-html",
      { timeout },
    ).then(() => true).catch(() => false);
    if (success) { record(tool, "output"); continue; }
    const error = await page.locator(".notice-error").first().textContent({ timeout: 1_000 }).catch(() => null);
    if (error !== null) { record(tool, "error", error.trim().slice(0, 120)); continue; }
    record(tool, "timeout", `${timeout / 1000}s with no output state`);
  }
} finally {
  current = { id: "(teardown)" };
  await browser.close();
  server.close();
}

// ---- summary --------------------------------------------------------------

const passed = outcomes.filter((item) => item.state === "output" || item.state === "error");
const timeouts = outcomes.filter((item) => item.state === "timeout");
const failed = outcomes.filter((item) => item.state === "failed");
const skipped = outcomes.filter((item) => item.state === "skipped");
console.log("\n--- egress summary ---");
console.log(`tools driven:        ${outcomes.length}`);
console.log(`  reached output:    ${outcomes.filter((item) => item.state === "output").length}`);
console.log(`  honest error:      ${outcomes.filter((item) => item.state === "error").length}`);
console.log(`  pass total:        ${passed.length}`);
console.log(`  timed out:         ${timeouts.length}${timeouts.length ? ` (${timeouts.map((item) => item.id).join(", ")})` : ""}`);
console.log(`  failed to drive:   ${failed.length}${failed.length ? ` (${failed.map((item) => item.id).join(", ")})` : ""}`);
console.log(`  skipped:           ${skipped.length}${skipped.length ? ` (${skipped.map((item) => item.id).join(", ")})` : ""}`);
console.log(`egress violations:   ${violations.length}`);
for (const item of violations) console.log(`  VIOLATION ${item.tool}: ${item.url}${item.via ? ` (${item.via})` : ""}`);
console.log(`page crashes:        ${crashes.length}`);
for (const item of crashes) console.log(`  CRASH ${item.tool}: ${item.error}`);

const lines = [
  "# Egress coverage",
  "",
  "Generated by scripts/egress-check.mjs. Every ready browser tool is driven",
  "with a small fixture while a Playwright interceptor aborts anything that is",
  "not the local test server or a blob:/data: URL; CSP console refusals that",
  `name a remote URL count too. Run of ${new Date().toISOString()}:`,
  "",
  `- tools driven: ${outcomes.length}, pass: ${passed.length} (${outcomes.filter((item) => item.state === "output").length} output + ${outcomes.filter((item) => item.state === "error").length} honest error), timeout: ${timeouts.length}, failed to drive: ${failed.length}, egress violations: ${violations.length}`,
  "",
  "| tool | outcome | detail |",
  "| ---- | ------- | ------ |",
  ...outcomes.map((item) => `| ${item.id} | ${item.state} | ${(item.detail ?? "").replace(/\|/g, "/").slice(0, 100)} |`),
  "",
];
writeFileSync("docs/EGRESS.md", lines.join("\n"));
console.log("\ntable written to docs/EGRESS.md");

if (violations.length > 0) process.exit(1);
if (timeouts.length > 0 || failed.length > 0 || crashes.length > 0) process.exit(2);
process.exit(0);
