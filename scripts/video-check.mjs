// Real-browser video verification: converts a generated 3-second clip with
// the video-convert-browser tool in the installed Edge (H.264 encode needs a
// channel browser, not the bundled Chromium), then checks the output with
// ffprobe. Run: node scripts/video-check.mjs
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname } from "node:path";
import { chromium } from "playwright";

const ROOT = ".build/web";
const WORK = ".build/video-check";
const PORT = 4174;

const MIME = {
  ".html": "text/html", ".js": "text/javascript", ".css": "text/css",
  ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json", ".json": "application/json",
};

const fail = (message) => { console.error(`FAIL  ${message}`); process.exitCode = 1; };

// 1. A deterministic 3-second test clip WITH an audio track (440 Hz tone),
// so the check proves the tool keeps audio rather than dropping it.
mkdirSync(WORK, { recursive: true });
const clip = join(WORK, "input.mp4");
execFileSync("ffmpeg", ["-y", "-f", "lavfi", "-i", "testsrc2=size=640x360:rate=30:duration=3",
  "-f", "lavfi", "-i", "sine=frequency=440:duration=3",
  "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", clip], { stdio: "pipe" });
{
  const pre = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-print_format", "json",
    "-show_streams", clip]).toString());
  const preAudio = pre.streams.find((stream) => stream.codec_type === "audio");
  console.log(`${preAudio ? "PASS" : "FAIL"}  ffmpeg generated the 3s test clip with audio (${clip}, audio: ${preAudio?.codec_name ?? "none"})`);
  if (!preAudio) process.exitCode = 1;
}

// 2. Static server for the built site.
const server = createServer(async (req, res) => {
  const path = req.url.split("?")[0] === "/" ? "/index.html" : req.url.split("?")[0];
  try {
    res.writeHead(200, { "content-type": MIME[extname(path)] ?? "application/octet-stream" });
    res.end(await readFile(join(ROOT, path)));
  } catch {
    res.writeHead(200, { "content-type": "text/html" });
    res.end(await readFile(join(ROOT, "index.html")));
  }
});
await new Promise((resolve) => server.listen(PORT, "127.0.0.1", resolve));

// 3. Drive the tool in the installed Edge.
const browser = await chromium.launch({ channel: "msedge", headless: true });
const output = join(WORK, "output.mp4");
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.goto(`http://127.0.0.1:${PORT}/#/tool/video-convert-browser`, { waitUntil: "networkidle" });
  const title = await page.getByText("Video convert (browser)").first().isVisible().catch(() => false);
  if (!title) fail("the video tool page did not render");
  await page.locator('input[type="file"]').first().setInputFiles(clip);
  await page.getByRole("button", { name: /Run|चलाएँ/ }).click();
  // The run finishes when the output's download button appears; click it to
  // capture the converted file.
  const downloadButton = page.getByRole("button", { name: /Download|डाउनलोड/ }).first();
  await downloadButton.waitFor({ state: "visible", timeout: 180_000 });
  const download = page.waitForEvent("download", { timeout: 60_000 });
  await downloadButton.click();
  const file = await download;
  await file.saveAs(output);
  if (errors.length > 0) fail(`page errors during conversion: ${errors.join(" | ").slice(0, 300)}`);
  console.log(`PASS  Edge converted the clip; output saved (${output})`);
} catch (error) {
  fail(`conversion in Edge did not complete: ${String(error).slice(0, 400)}`);
} finally {
  await browser.close();
  server.close();
}

// 4. ffprobe the result: video stream, resolution (source kept, no upscale),
// duration, and — the point of this check — an audio stream with sound.
if (process.exitCode === undefined) {
  const probe = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-print_format", "json",
    "-show_streams", "-show_format", output]).toString());
  const video = probe.streams.find((stream) => stream.codec_type === "video");
  const audio = probe.streams.find((stream) => stream.codec_type === "audio");
  // "Has sound": measure loudness with ffmpeg's volumedetect; a muted or
  // empty track would report mean_volume near -91 dB or no samples.
  // volumedetect writes its stats to stderr and ffmpeg exits non-zero for
  // `-f null -` on some builds, so capture through spawnSync and parse both.
  let meanVolume = null;
  {
    const probe = spawnSync("ffmpeg", ["-i", output, "-af", "volumedetect", "-f", "null", "-"],
      { encoding: "utf8", timeout: 60_000 });
    const text = `${probe.stdout ?? ""}\n${probe.stderr ?? ""}`;
    const match = /mean_volume:\s*(-?[\d.]+) dB/.exec(text);
    meanVolume = match ? Number(match[1]) : null;
  }
  const checks = [
    [`video codec is h264 (${video?.codec_name})`, video?.codec_name === "h264"],
    [`resolution keeps the source, no upscale (${video?.width}x${video?.height})`,
      video?.width === 640 && video?.height === 360],
    [`duration about 3s (${Number(probe.format?.duration).toFixed(2)})`,
      Math.abs(Number(probe.format?.duration) - 3) < 0.5],
    [`has an audio track (${audio ? `${audio.codec_name} ${audio.sample_rate} Hz ${audio.channels}ch` : "NONE"})`,
      audio != null && audio.codec_name === "aac"],
    [`audio has sound (mean volume ${meanVolume ?? "?"} dB)`,
      meanVolume !== null && meanVolume > -60],
  ];
  for (const [name, ok] of checks) console.log(`${ok ? "PASS" : "FAIL"}  ${name}`);
  if (checks.some(([, ok]) => !ok)) process.exitCode = 1;
}
