// Performance measurements for Part 4 of the final run. Mirrors the desktop
// app's own engine arguments (src-tauri/src/engine/args/{ffmpeg,qpdf}.rs):
//   1. a ~500 MB MP4 -> MP4 conversion (libx264 bitrate path, faststart),
//   2. a 100-file PDF merge via `qpdf --empty --pages in1 1-z ... -- out`.
// Wall time is the spawn-to-exit duration; peak memory samples the child's
// working set every 500 ms. Results print to stdout; nothing else is written.
// Run: node scripts/perf-check.mjs
import { execFileSync, spawn } from "node:child_process";
import { existsSync, statSync, mkdirSync, rmSync, writeFileSync, copyFileSync } from "node:fs";
import { join } from "node:path";

const TMP = ".build/tmp/perf";
mkdirSync(TMP, { recursive: true });
const TARGET_BYTES = 500 * 1024 * 1024;

const spawnInfo = (name, args) => {
  const t0 = performance.now();
  const child = spawn(name, args, { stdio: ["ignore", "pipe", "pipe"], shell: process.platform === "win32" });
  let peak = 0;
  const pid = child.pid;
  const sampler = setInterval(() => {
    try {
      const out = execFileSync("powershell", [
        "-NoProfile", "-Command",
        `(Get-Process -Id ${pid} -ErrorAction SilentlyContinue).WorkingSet64`,
      ], { encoding: "utf8", timeout: 5_000 });
      const bytes = Number(out.trim());
      if (Number.isFinite(bytes) && bytes > peak) peak = bytes;
    } catch { /* process gone; ignore */ }
  }, 400);
  return new Promise((resolve) => {
    let stderr = "";
    child.stderr.on("data", (d) => { stderr += d; if (stderr.length > 8000) stderr = stderr.slice(-4000); });
    child.on("close", (code) => {
      clearInterval(sampler);
      resolve({ code, seconds: (performance.now() - t0) / 1000, peakMB: peak / 1048576, stderr: stderr.slice(-600) });
    });
  });
};

const fmt = (r) => `exit=${r.code} time=${r.seconds.toFixed(1)}s peak=${r.peakMB.toFixed(0)}MB`;

// ---- 1. generate a ~500 MB MP4 ---------------------------------------------
const big = join(TMP, "big-500m.mp4");
if (!existsSync(big) || statSync(big).size < TARGET_BYTES * 0.95) {
  console.log("generating a ~500 MB source MP4 with ffmpeg (testsrc2 + sine) ...");
  const gen = await spawnInfo("ffmpeg", [
    "-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=30",
    "-f", "lavfi", "-i", "sine=frequency=440",
    "-t", "1500",
    "-c:v", "libx264", "-preset", "ultrafast", "-b:v", "2400k",
    "-c:a", "aac", "-b:a", "128k",
    "-y", big,
  ]);
  console.log("generate:", fmt(gen), "size:", (statSync(big).size / 1048576).toFixed(1), "MB");
  if (gen.code !== 0) { console.error(gen.stderr); process.exit(2); }
}

// ---- 2. convert it the way the desktop app does ----------------------------
console.log("\n[perf] ~500 MB video conversion (app argument shape) ...");
const outV = join(TMP, "big-out.mp4");
rmSync(outV, { force: true });
const conv = await spawnInfo("ffmpeg", [
  "-i", big,
  "-c:v", "libx264", "-preset", "veryfast", "-b:v", "1500k", "-maxrate", "1500k", "-bufsize", "3000k",
  "-c:a", "aac", "-b:a", "128k",
  "-movflags", "+faststart",
  "-y", outV,
]);
console.log("video convert:", fmt(conv),
  existsSync(outV) ? `output ${(statSync(outV).size / 1048576).toFixed(1)} MB` : conv.stderr);

// ---- 3. 100 one-page PDFs merged the way plan_pdf_merge does ---------------
const onesDir = join(TMP, "ones");
mkdirSync(onesDir, { recursive: true });
const one = join(onesDir, "one.pdf");
if (!existsSync(one)) {
  const { PDFDocument, StandardFonts } = await import("pdf-lib");
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([595, 842]);
  page.drawText("OmniConvert perf one-pager", { x: 60, y: 760, font, size: 14 });
  writeFileSync(one, Buffer.from(await doc.save()));
}
const hundred = Array.from({ length: 100 }, (_, i) => join(onesDir, `p${i}.pdf`));
hundred.forEach((p) => copyFileSync(one, p));

console.log("\n[perf] 100-file PDF merge (qpdf --empty --pages, app argument shape) ...");
const merged = join(TMP, "merged-100.pdf");
rmSync(merged, { force: true });
const merge = await spawnInfo("qpdf", [
  "--empty", "--pages",
  ...hundred.flatMap((p) => [p, "1-z"]),
  "--", merged,
]);
console.log("pdf merge:", fmt(merge),
  existsSync(merged) ? `output ${(statSync(merged).size / 1024).toFixed(0)} KB` : merge.stderr);

console.log("\n=== performance summary ===");
console.log(`source video:    ${(statSync(big).size / 1048576).toFixed(1)} MB`);
console.log(`video convert:   ${fmt(conv)} -> ${existsSync(outV) ? (statSync(outV).size / 1048576).toFixed(1) + " MB" : "FAILED"}`);
console.log(`pdf merge x100:  ${fmt(merge)} -> ${existsSync(merged) ? (statSync(merged).size / 1024).toFixed(0) + " KB" : "FAILED"}`);
