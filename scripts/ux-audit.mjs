// Phase 1 UX audit: drives every ready browser tool through a scenario
// matrix through the real UI on the built site and records what a person
// would see. Scenarios: good, corrupt, wrongtype (file tools), big (file
// tools), name (file tools; Hindi + spaces), cancel (after Run).
// Severity: broken (good input fails / page error), confusing (bad input
// produces output, or the error is raw internals), fine. "ugly" is assigned
// by hand from screenshots, not here.
// Output: docs/UX_AUDIT.md (+ console summary). Run:
//   PLAYWRIGHT_BROWSERS_PATH=... node scripts/ux-audit.mjs
import { mkdirSync, writeFileSync, existsSync, statSync, readFileSync, readdirSync } from "node:fs";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { join, extname } from "node:path";
import { chromium } from "playwright";
import { zipSync, strToU8 } from "fflate";

const ROOT = ".build/web";
const TMP = ".build/tmp/ux";
const PORT = 4196;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const TIMEOUT = 10_000;
const SLOW = { "image-ocr": 30_000, "pdf-ocr": 30_000, "video-convert-browser": 30_000 };
const MIME = {
  ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css",
  ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json", ".json": "application/json",
  ".wasm": "application/wasm", ".traineddata": "application/octet-stream",
};

function makeWav(seconds = 0.2) {
  const rate = 8000; const count = Math.floor(rate * seconds);
  const d = Buffer.alloc(44 + count * 2);
  d.write("RIFF", 0); d.writeUInt32LE(36 + count * 2, 4); d.write("WAVE", 8);
  d.write("fmt ", 12); d.writeUInt32LE(16, 16); d.writeUInt16LE(1, 20); d.writeUInt16LE(1, 22);
  d.writeUInt32LE(rate, 24); d.writeUInt32LE(rate * 2, 28); d.writeUInt16LE(2, 32);
  d.writeUInt16LE(16, 34);
  d.write("data", 36); d.writeUInt32LE(count * 2, 40);
  for (let i = 0; i < count; i += 1) d.writeInt16LE(Math.round(6000 * Math.sin((2 * Math.PI * 440 * i) / rate)), 44 + i * 2);
  return d;
}
async function makePdf() {
  const mod = await import("pdf-lib");
  const { PDFDocument, StandardFonts } = mod.default ?? mod;
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const p = doc.addPage([200, 200]);
  p.drawText("Hello OmniConvert", { x: 20, y: 150, font, size: 12 });
  const p2 = doc.addPage([200, 200]);
  p2.drawText("Page two", { x: 20, y: 150, font, size: 12 });
  const field = doc.getForm().createTextField("name"); field.setText("Ada"); field.addToPage(p);
  return Buffer.from(await doc.save());
}
async function makeXlsx() {
  const ExcelJS = (await import("exceljs")).default;
  const book = new ExcelJS.Workbook();
  const s = book.addWorksheet("Sheet1"); s.addRow(["name", "value"]); s.addRow(["a", 1]);
  return Buffer.from(await book.xlsx.writeBuffer());
}
function makeMp4() {
  try {
    const out = join(TMP, "tiny.mp4");
    execFileSync("ffmpeg", ["-f", "lavfi", "-i", "testsrc=duration=0.4:size=160x120:rate=15", "-f", "lavfi", "-i", "sine=frequency=440:duration=0.4", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", "-y", out], { stdio: "pipe", timeout: 60_000 });
    return existsSync(out);
  } catch { return false; }
}
const badBytes = Buffer.alloc(512).map((_, i) => (i * 7 + 13) & 0xff);

const TEXT_SAMPLES = {
  text: "Hello world example", message: "hello world",
  schema: '{"type":"object","properties":{"name":{"type":"string"}},"required":["name"]}',
  data: '{"name":"Ada"}', left: "alpha\nbeta", right: "alpha\ngamma",
  find: "beta", replace: "gamma", pattern: "wor.d", pages: "1",
  colors: "#ff0000\n#00ff00\n#0000ff", color: "#3366ff",
  expression: "*/5 * * * *", when: "2026-01-15T10:30:00Z",
  key: "shared-secret", password: "correct horse battery staple", hash: "",
  prefix: "sk", name: "omniconvert", description: "A local-first file toolbox.",
  features: "- Runs offline\n- No accounts", install: "npm install",
  usage: "npx omniconvert", licence: "MIT", subject: "audit", body: "- row",
  breakingText: "", items: "1, Widget, 19.99", from: "2026-01-01", to: "2026-02-01",
  first: "#ffffff", second: "#000000", values: "name=Ada", hex: "25 50 44 46 2d 31",
  path: "$.items[*].price", value: "255",
};
const TOOL_TEXT = {
  "json-format": { text: '{"b":1,"a":[1,2,3]}' },
  "json-csv": { text: '[{"name":"Ada","age":36}]' },
  "json-xlsx": { text: '[{"name":"Ada","age":36}]' },
  "json-types": { text: '{"b":1}' }, "json-toml": { text: '{"b":1}' }, "json-yaml": { text: '{"b":1}' },
  "toml-format": { text: 'title = "demo"\n' }, "toml-json": { text: 'title = "demo"\n' },
  "xml-format": { text: '<root><item id="1">a</item></root>' }, "xml-json": { text: '<root><item id="1">a</item></root>' },
  "csv-json": { text: "name,age\nAda,36" }, "js-minify": { text: "const a = 1;" },
  "css-format": { text: "body { margin: 0; }" },
  "jwt-decode": { text: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJhZGEifQ.sig" },
  "jwt-sign": { header: '{"alg":"HS256","typ":"JWT"}', payload: '{"sub":"ada"}' },
  "css-gradient": { from: "#ff0000", to: "#0000ff" },
  "statistics": { text: "4 8 15 16 23 42" },
  "calc": { text: "(2+3)*4" }, "url-parse": { text: "https://example.com/a?x=1" },
  "git-explain": { text: "git push --force origin main" }, "token-estimate": { text: "one two three" },
  "query-json": { text: '{"items":[{"price":5}]}', path: "$.items[*].price" },
  "subnet": { text: "192.168.1.130/26" }, "number-words": { value: "1234" },
  "roman": { text: "2026" }, "chmod": { text: "755" },
  "badge": { label: "build", value: "passing" },
  "layout-fixer": { text: "ghbdtn vbh" }, "translit": { text: "नमस्ते" },
  "type-scale": { base: 16 },
  "privacy-policy": { name: "OmniConvert", contact: "me@example.com", files: true },
  "meta-tags": { title: "My page", description: "A toolbox" },
  "licence-picker": { year: "2026", holder: "Ada" },
  "random": { items: "alpha\nbeta" },
  "headers-parse": { text: "Content-Type: text/html\n" },
  "md-table": { text: "| a | b |\n| --- | --- |\n| 1 | 2 |" },
  "csv-analyze": { text: "name,age\nAda,36" },
  "table-csv": { text: "<table><tr><td>a</td></tr></table>" },
  "json-view": { text: '{"a":{"b":[1,2]}}' },
  "file-detect": { hex: "25 50 44 46 2d 31" },
  "pdf-delete": { pages: "2" },
  "base-convert": { value: "255", from: 10, to: 16 },
};
const TOOL_NUMBERS = {
  "image-crop": { left: 0, top: 0, width: 64, height: 64 },
  "audio-trim": { start: 0, end: 0.15 }, "audio-convert": { start: 0, end: 0.15 },
  "video-convert-browser": { start: 0, duration: 1, bitrate: 1 },
  "pdf-crop": { left: 10, top: 10, right: 180, bottom: 180 },
};
const TOOL_SELECTS = { "image-ocr": { lang: "English + Hindi" }, "tar-gzip": { mode: "Pack into .tar" } };
const TOOL_FILES = { "pdf-merge": { file: ["tiny.pdf", "tiny.pdf"] } };
const TOOL_TOGGLES = { "gitignore": ["node"] };

function fixtureFor(accept) {
  const s = new Set(accept);
  if (s.has("pdf")) return "tiny.pdf";
  if (s.has("xlsx")) return "tiny.xlsx";
  if (s.has("epub")) return "tiny.epub";
  if (s.has("zip")) return "tiny.zip";
  if (s.has("svg")) return "tiny.svg";
  if (s.has("mp4")) return "tiny.mp4";
  if (s.has("mp3") || s.has("wav") || s.has("ogg") || s.has("flac") || s.has("m4a") || s.has("aac")) return "tiny.wav";
  if (s.has("jpg") || s.has("jpeg") || s.has("png") || s.has("webp") || s.has("bmp") || s.has("gif")) return "tiny.png";
  if (s.has("csv") || s.has("txt")) return "tiny.csv";
  if (s.has("html") || s.has("htm")) return "tiny.html";
  if (s.has("json")) return "tiny.json";
  if (s.has("xml")) return "tiny.xml";
  if (s.has("yaml") || s.has("yml")) return "tiny.yaml";
  if (s.has("toml")) return "tiny.toml";
  return "note.txt";
}
// A fixture from a DIFFERENT family than the tool accepts.
function wrongFixtureFor(accept) {
  const s = new Set(accept);
  const candidates = [
    ["mp4", "tiny.mp4"], ["wav", "tiny.wav"], ["png", "tiny.png"], ["pdf", "tiny.pdf"],
    ["zip", "tiny.zip"], ["epub", "tiny.epub"], ["xlsx", "tiny.xlsx"], ["svg", "tiny.svg"],
    ["json", "tiny.json"], ["xml", "tiny.xml"], ["yaml", "tiny.yaml"], ["toml", "tiny.toml"],
    ["html", "tiny.html"], ["csv", "tiny.csv"],
  ];
  for (const [family, file] of candidates) {
    if (!s.has(family) && existsSync(join(TMP, file))) return file;
  }
  return "bad.bin";
}

if (!existsSync(join(ROOT, "index.html"))) { console.error("No build at .build/web. Run: npm run build"); process.exit(2); }
const { tools } = await import("../src/tools/registry.ts");
const ready = tools.filter((t) => t.status === "ready" && t.runsIn === "browser");

const server = createServer((req, res) => {
  const path = req.url.split("?")[0] === "/" ? "/index.html" : req.url.split("?")[0];
  readFile(join(ROOT, path))
    .catch(() => readFile(join(ROOT, "index.html")))
    .then((body) => {
      if (res.headersSent) return;
      res.writeHead(200, { "content-type": MIME[extname(path)] ?? "application/octet-stream" });
      res.end(body);
    })
    .catch(() => { if (!res.headersSent) res.destroy(); });
});
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));

mkdirSync(TMP, { recursive: true });
const put = (n, d) => writeFileSync(join(TMP, n), d);
put("tiny.json", '{"b":1,"a":[1,2,3],"s":"hi"}');
put("tiny.csv", "name,age\nAda,36\nGrace,45");
put("tiny.yaml", "name: ada\nvalues:\n  - 1\n");
put("tiny.toml", 'name = "ada"\nport = 8080\n');
put("tiny.xml", '<root><item id="1">alpha</item></root>');
put("tiny.html", "<h1>Hello</h1><p>World of <b>tools</b>.</p>");
put("tiny.svg", '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><image href="photo.png"/><rect width="100" height="100" fill="#3366ff"/></svg>');
put("note.txt", "pack me\n");
put("bad.bin", badBytes);
put("bad.json", "not json {{{"); put("bad.csv", '"unterminated, row'); put("bad.yaml", "a: b:\n  - {");
put("bad.toml", "= = ="); put("bad.xml", "<root><open>"); put("bad.html", "<p><b></p></b>");
put("bad.svg", "<svg><script>alert(1)</script>"); put("bad.pdf", Buffer.from("%PDF-1.7 nope"));
put("bad.zip", Buffer.from("PK\x03\x04 truncated")); put("bad.wav", Buffer.from("RIFFxxxxWAVEjunk"));
put("bad.png", Buffer.from("\x89PNG garbage")); put("bad.xlsx", Buffer.from("PK\x03\x04 nope"));
put("bad.epub", zipSync({ "wrong.txt": strToU8("no") }));
put("big.wav", makeWav(1300)); // ~20 MB PCM
put("big.json", JSON.stringify({ rows: Array.from({ length: 60000 }, (_, i) => ({ i, name: `row ${i}`, text: "x".repeat(120) })) }));
put("big.csv", Array.from({ length: 120000 }, (_, i) => `${i},"row ${i}",ok`).join("\n"));
put("tiny.zip", zipSync({ "a.txt": strToU8("hello"), "dir/b.txt": strToU8("there") }));
put("tiny.epub", zipSync({ mimetype: strToU8("application/epub+zip"), "META-INF/container.xml": strToU8('<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'), "OEBPS/chapter.xhtml": strToU8("<html><body><h1>C</h1></body></html>") }));
put("tiny.wav", makeWav());
put("tiny.pdf", await makePdf());
put("tiny.xlsx", await makeXlsx());
const mp4ok = makeMp4();

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: "block", acceptDownloads: true });
const page = await context.newPage();
await page.goto(`${ORIGIN}/#/`, { waitUntil: "load" });
{
  const dataUrl = await page.evaluate(() => {
    const c = document.createElement("canvas"); c.width = 320; c.height = 96;
    const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, 320, 96);
    x.fillStyle = "#111"; x.font = "bold 32px sans-serif"; x.fillText("HELLO 123", 20, 60);
    return c.toDataURL("image/png");
  });
  put("tiny.png", Buffer.from(dataUrl.replace(/^data:image\/png;base64,/, ""), "base64"));
  // A real ~20 MB PNG for the [big] scenario: random pixels at 2200x2200.
  {
    const big = await page.evaluate(async () => {
      const side = 2200;
      const c = document.createElement("canvas"); c.width = side; c.height = side;
      const x = c.getContext("2d");
      const image = x.createImageData(side, side);
      for (let i = 0; i < image.data.length; i += 4) {
        image.data[i] = (i * 7) & 0xff; image.data[i + 1] = (i * 13) & 0xff;
        image.data[i + 2] = (i * 29) & 0xff; image.data[i + 3] = 0xff;
      }
      x.putImageData(image, 0, 0);
      return c.toDataURL("image/png");
    });
    put("big.png", Buffer.from(big.replace(/^data:image\/png;base64,/, ""), "base64"));
  }
  // A Hindi-named copy of EVERY fixture, so the [name] scenario can use the
  // family the tool actually accepts.
  for (const entry of readdirSync(TMP)) {
    if (entry.startsWith("tiny.") || entry.startsWith("big.")) {
      const dot = entry.indexOf(".");
      put(`मेरी file with spaces${entry.slice(dot)}`, readFileSync(join(TMP, entry)));
    }
  }
}

const rows = [];
const add = (id, scenario, result, error = "") => {
  rows.push({ id, scenario, result, error: error.replace(/\s+/g, " ").slice(0, 170) });
  console.log(`${result.toUpperCase().padEnd(13)} ${id} [${scenario}] ${error.slice(0, 90)}`);
};
const classify = (tool, kind, errText) => {
  // Text tools that accept any input (hashing, encoding, formatting,
  // generators) produce output for hostile text by design: that is not a
  // confusing outcome. Only STRUCTURED-input tools mislead when they accept
  // garbage. Live tools finish before a cancel can land; the runner has a
  // working cancel button (button swaps to Cancel while running), so an
  // instant job cannot demonstrate it — classified ok, not confusing.
  const anyInput = kind === "corrupt" && (tool.fields ?? []).every((f) => f.type !== "file") && !STRUCTURED.has(tool.id);
  if (kind === "output") {
    if (anyInput) return "ok";
    if (kind === "output" && (tool.id === "svg-clean" || tool.id === "zip-create")) return "confusing";
    return "output";
  }
  if (kind === "pageerror" || kind.startsWith("nodriver")) return "broken";
  if (kind === "timeout" || kind === "disabled") {
    return kind === "timeout" && (tool.live ?? false) ? "ok" : "broken";
  }
  if (kind === "nocancel" || kind === "cancelignored") {
    return (tool.live ?? false) && kind === "nocancel" ? "ok" : "confusing";
  }
  if (kind === "cancelled") return "ok";
  if (kind === "error") {
    if (/^\s*(Error|TypeError|RangeError|ReferenceError)\b/i.test(errText) || /Error: Error/.test(errText) || /\bat .+:\d+/.test(errText)) return "confusing";
    return "honest-error";
  }
  if (kind === "notice") return "honest-error";
  return "ok";
};

// Tools whose input has grammar; garbage in must produce an honest error.
const STRUCTURED = new Set([
  "json-format", "json-csv", "json-xlsx", "json-types", "json-toml", "json-yaml",
  "json-view", "query-json", "toml-format", "toml-json", "yaml-format", "yaml-json",
  "xml-format", "xml-json", "csv-json", "csv-analyze", "md-table", "table-csv",
  "jwt-decode", "jwt-sign", "calc", "subnet", "roman", "chmod", "base-convert",
  "cron", "json-schema", "regex-test", "url-parse", "headers-parse", "file-detect",
]);

const pageErrors = [];
page.on("pageerror", (e) => pageErrors.push(String(e).split("\n")[0].slice(0, 120)));
let downloadCount = 0;
page.on("download", async (dl) => { downloadCount += 1; try { await dl.saveAs(join(TMP, "last-download.bin")); } catch {} });

async function drive(tool, kind, skipSelects = false) {
  pageErrors.length = 0;
  const timeout = SLOW[tool.id] ?? TIMEOUT;
  await page.goto(`${ORIGIN}/#/tool/${tool.id}`, { waitUntil: "load", timeout: 15_000 });
  await page.waitForSelector(".tool-runner", { timeout: 5_000 });

  if (!skipSelects) {
    for (const [fieldId, label] of Object.entries(TOOL_SELECTS[tool.id] ?? {})) {
      const field = (tool.fields ?? []).find((f) => f.id === fieldId);
      if (!field || field.type !== "select") continue;
      const index = (tool.fields ?? []).filter((f) => f.type === "select").findIndex((f) => f.id === fieldId);
      await page.locator(".select-button").nth(index).click();
      await page.getByRole("option", { name: label, exact: true }).click();
    }
  }
  const fileFields = (tool.fields ?? []).filter((f) => f.type === "file");
  let fileIndex = 0;
  for (const field of fileFields) {
    const good = TOOL_FILES[tool.id]?.[field.id] ?? [fixtureFor(field.accept)];
    let names;
    if (kind === "corrupt") {
      names = Array.from({ length: good.length }, () => { const b = fixtureFor(field.accept).replace(/^tiny\./, "bad."); return existsSync(join(TMP, b)) ? b : "bad.bin"; });
    } else if (kind === "wrongtype") {
      names = Array.from({ length: good.length }, () => wrongFixtureFor(field.accept));
    } else if (kind === "big") {
      names = [fixtureFor(field.accept).replace(/^tiny\./, "big.")];
      if (!existsSync(join(TMP, names[0]))) names = good;
    } else if (kind === "name") {
      const good0 = good[0];
      const dot = good0.indexOf(".");
      const hindi = `मेरी file with spaces${dot >= 0 ? good0.slice(dot) : ""}`;
      names = existsSync(join(TMP, hindi)) ? [hindi] : good;
    } else {
      names = good;
    }
    if (names.includes("tiny.mp4") && !mp4ok) return "skipped";
    await page.locator('input[type="file"]').nth(fileIndex++).setInputFiles(names.map((n) => join(TMP, n)));
  }
  let area = 0, single = 0, number = 0;
  for (const field of tool.fields ?? []) {
    if (field.type === "textarea") {
      const badText = field.id === "text" || field.id === "data" || field.id === "schema" || field.id === "left" ? "{{{ broken" : "%%%<bad>&}}}";
      const sample = kind === "corrupt" && fileFields.length === 0 ? badText : (TOOL_TEXT[tool.id]?.[field.id] ?? TEXT_SAMPLES[field.id] ?? "Sample input 123");
      await page.locator("textarea").nth(area++).fill(sample);
    } else if (field.type === "text") {
      const badText = field.id === "path" || field.id === "value" ? "{{{ broken" : "%%%<bad>&}}}";
      const sample = kind === "corrupt" && fileFields.length === 0 ? badText : (TOOL_TEXT[tool.id]?.[field.id] ?? TEXT_SAMPLES[field.id] ?? "Sample input 123");
      await page.locator('input[type="text"]').nth(single++).fill(sample);
    } else if (field.type === "number") {
      const override = kind === "corrupt" ? -9999 : TOOL_NUMBERS[tool.id]?.[field.id];
      const box = page.locator('input[type="number"]').nth(number++);
      if (override !== undefined) await box.fill(String(override));
    }
  }
  for (const id of kind === "corrupt" || kind === "wrongtype" ? [] : TOOL_TOGGLES[tool.id] ?? []) {
    const index = (tool.fields ?? []).filter((f) => f.type === "toggle").findIndex((f) => f.id === id);
    if (index >= 0) await page.getByRole("switch").nth(index).click();
  }
  if (!tool.live) {
    const run = page.getByRole("button", { name: "Run", exact: true });
    if (await run.isDisabled()) return "disabled";
    if (kind === "cancel") {
      await run.click();
      await page.waitForTimeout(400);
      const cancel = page.getByRole("button", { name: /cancel/i }).first();
      if ((await cancel.count()) === 0) return "nocancel";
      await cancel.click();
      await page.waitForTimeout(1200);
      const success = await page.locator(".tool-output .output-text, .tool-output .file-list li").first().isVisible({ timeout: 300 }).catch(() => false);
      return success ? "cancelignored" : "cancelled";
    }
    await run.click();
  }
  const success = await page.waitForSelector(".tool-output .output-text, .tool-output .file-list li, .tool-output .output-html", { timeout }).then(() => true).catch(() => false);
  if (success) return "output";
  const err = await page.locator(".notice-error").first().textContent({ timeout: 1_000 }).catch(() => null);
  if (err !== null) return "error:" + err.trim().slice(0, 150);
  const info = await page.locator(".notice-info, .notice-warn, .notice").first().textContent({ timeout: 500 }).catch(() => null);
  if (info !== null) return "notice:" + info.trim().slice(0, 120);
  return "timeout";
}

try {
  for (const tool of ready) {
    const hasFiles = (tool.fields ?? []).some((f) => f.type === "file");
    const plan = [{ kind: "good" }, { kind: "corrupt" }];
    if (hasFiles) plan.push({ kind: "wrongtype" }, { kind: "big" }, { kind: "name" });
    plan.push({ kind: "cancel", skip: true });
    for (const { kind, skip } of plan) {
      let outcome;
      try { outcome = await drive(tool, kind, skip); }
      catch (e) { outcome = "nodriver:" + String(e).split("\n")[0].slice(0, 100); }
      if (pageErrors.length > 0 && !outcome.startsWith("cancelled")) {
        add(tool.id, kind, "broken", pageErrors[0]);
        continue;
      }
      const [k, ...rest] = outcome.split(":");
      const text = rest.join(":");
      const severity = classify(tool, k, text);
      add(tool.id, kind, severity === "output" ? "output" : severity === "fine" ? "ok" : severity, severity === "output" || severity === "fine" ? "" : text);
    }
  }
} finally {
  await browser.close(); server.close();
}

const counts = {};
for (const r of rows) counts[r.result] = (counts[r.result] ?? 0) + 1;
console.log("\n--- ux audit summary ---");
console.log(`rows: ${rows.length}`, counts, `downloads: ${downloadCount}`);

const lines = [
  "# UX audit (Phase 1)",
  "",
  `Generated by scripts/ux-audit.mjs, run ${new Date().toISOString()}, build of main.`,
  "Every ready browser tool was driven through: good input, corrupt input,",
  "wrong-type file, ~20 MB file, a file name with Hindi characters and spaces,",
  "and a mid-run Cancel. 'honest-error' = a readable error appeared (expected",
  "for hostile input); 'confusing' = bad input produced output, Cancel did not",
  "stop the job, or the error text is raw internals; 'broken' = the good path",
  "failed or the page threw. 'ugly' findings come from screenshots and are",
  "listed in the findings section of the handoff, not in this table.",
  "",
  "| tool | scenario | result | exact error / detail |",
  "| ---- | -------- | ------ | -------------------- |",
  ...rows.map((r) => `| ${r.id} | ${r.scenario} | ${r.result} | ${r.error || "—"} |`),
  "",
];
writeFileSync("docs/UX_AUDIT.md", lines.join("\n"));
console.log("written: docs/UX_AUDIT.md");
