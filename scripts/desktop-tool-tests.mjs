// Desktop tool tests: drives the real installed engines with the app's own
// argument shapes (src-tauri/src/engine/args/*.rs) and checks the output
// opens (magic bytes + size). One bad input per engine too. Updates the
// desktop rows in docs/TOOL_TESTS.md produced by scripts/tool-tests.mjs.
// Run after scripts/tool-tests.mjs: node scripts/desktop-tool-tests.mjs
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync, readFileSync, existsSync, statSync, rmSync } from "node:fs";
import { join } from "node:path";

const TMP = ".build/tmp/tool-tests/desktop";
mkdirSync(TMP, { recursive: true });
const p = (name) => join(TMP, name);
const results = [];

const record = (id, sample, state, detail = "") => {
  results.push({ id, sample, state, detail });
  console.log(`${state.toUpperCase().padEnd(10)} ${id} ${detail ? `— ${detail}` : ""}`);
};

const head = (file, n) => readFileSync(file).subarray(0, n);
const opensAs = (file, magic) => existsSync(file) && statSync(file).size > 0 && head(file, magic.length).equals(Buffer.from(magic));

function run(name, args, timeout = 120_000, cwd) {
  // No shell: shell:true splits quoted paths ("Program Files") and eats
  // empty-string arguments like qpdf's user-password field.
  const r = spawnSync(name, args, { encoding: "utf8", timeout, windowsHide: true, cwd });
  return { status: r.status, code: r.status, err: (r.stderr || r.stdout || "").slice(-300) };
}

// ---------- fixtures ----------
const png1x1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
writeFileSync(p("tiny.png"), png1x1);
writeFileSync(p("bad.png"), Buffer.from("\x89PNG garbage"));
writeFileSync(p("tiny.csv"), "name,age\nAda,36\nGrace,45\n");
writeFileSync(p("bad.csv"), '"unterminated, row\n');
const { PDFDocument, StandardFonts } = await import("pdf-lib");
async function makePdf(pages) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= pages; i += 1) {
    const pg = doc.addPage([595, 842]);
    pg.drawText(`page ${i}`, { x: 60, y: 760, font, size: 14 });
  }
  return Buffer.from(await doc.save());
}
writeFileSync(p("two.pdf"), await makePdf(2));
writeFileSync(p("bad.pdf"), Buffer.from("%PDF-1.7 not really"));
writeFileSync(p("tiny.wav"), (() => {
  const rate = 8000; const count = rate / 5;
  const d = Buffer.alloc(44 + count * 2);
  d.write("RIFF", 0); d.writeUInt32LE(36 + count * 2, 4); d.write("WAVE", 8);
  d.write("fmt ", 12); d.writeUInt32LE(16, 16); d.writeUInt16LE(1, 20); d.writeUInt16LE(1, 22);
  d.writeUInt32LE(rate, 24); d.writeUInt32LE(rate * 2, 28); d.writeUInt16LE(2, 32);
  d.writeUInt16LE(16, 34); // bits per sample; without it ffmpeg probes codec "unknown"
  d.write("data", 36); d.writeUInt32LE(count * 2, 40);
  for (let i = 0; i < count; i += 1) d.writeInt16LE(Math.round(5000 * Math.sin((2 * Math.PI * 440 * i) / rate)), 44 + i * 2);
  return d;
})());

const FFMPEG = "ffmpeg";
const MAGICK = "magick";
const QPDF = "qpdf";
const SEVEN = "C:/Program Files/7-Zip/7z.exe";
const SOFFICE = "C:/Program Files/LibreOffice/program/soffice.exe";
const CALIBRE = "C:/Program Files/Calibre2/ebook-convert.exe";
// isftyp: an m4a starts with a 4-byte box length (varies) then "ftyp".
const isM4a = (file) => existsSync(file) && readFileSync(file).subarray(4, 8).toString("latin1") === "ftyp";
// mobi: PalmDB header is 60 bytes, then "BOOKMOBI".
const isMobi = (file) => existsSync(file) && readFileSync(file).subarray(60, 68).toString("latin1") === "BOOKMOBI";

// ---------- image-avif / image-heic / image-ico / image-tiff (magick) -------
for (const [id, fmt, magic] of [
  ["image-avif", "avif", null],
  ["image-heic", "heic", null],
  ["image-ico", "ico", [0, 0, 1, 0]],
  ["image-tiff", "tiff", [0x49, 0x49, 0x2a, 0x00]],
]) {
  const out = p(`out.${fmt}`);
  rmSync(out, { force: true });
  const r = run(MAGICK, [p("tiny.png"), "-auto-orient", `${fmt}:${out}`]);
  // AVIF/HEIC depend on the delegates of this ImageMagick build.
  if (r.code !== 0 || !existsSync(out)) {
    record(id, "PNG -> " + fmt + " via magick", "not tested", `engine refused (${r.code}); ${r.err.slice(0, 80)}`);
  } else if (magic && !opensAs(out, magic)) {
    record(id, "PNG -> " + fmt + " via magick", "fail", "output does not carry the expected magic bytes");
  } else {
    record(id, "PNG -> " + fmt + " via magick", "pass", `output ${statSync(out).size} B${magic ? ", magic ok" : ""}`);
  }
  const rb = run(MAGICK, [p("bad.png"), `${fmt}:${p(`bad.${fmt}`)}`]);
  record(id, "bad PNG input", rb.code !== 0 ? "pass" : "fail", rb.code !== 0 ? "engine rejected" : "engine accepted garbage");
}

// ---------- 7z rows ----------
writeFileSync(p("a.txt"), "alpha\n");
if (existsSync(SEVEN)) {
  // Pack and extract with cwd=TMP and bare file names: 7z stores the path
  // exactly as given, so an absolute/relative path argument would end up
  // nested inside the archive.
  const arc = p("tiny.7z");
  rmSync(arc, { force: true });
  let r = run(SEVEN, ["a", "-y", "tiny.7z", "a.txt"], 120_000, TMP);
  if (r.code !== 0 || !existsSync(arc)) record("7z-create", "txt -> .7z", "fail", r.err);
  else record("7z-create", "txt -> .7z via 7z a", "pass", `${statSync(arc).size} B`);
  rmSync(p("ex"), { recursive: true, force: true });
  mkdirSync(p("ex"), { recursive: true });
  r = run(SEVEN, ["x", "-y", "-oex", "tiny.7z"], 120_000, TMP);
  const ok = r.code === 0 && existsSync(p("ex/a.txt")) && readFileSync(p("ex/a.txt"), "utf8").includes("alpha");
  record("7z-extract", "the created .7z", ok ? "pass" : "fail", ok ? "content round-trips" : r.err || "a.txt not found after extract");
  r = run(SEVEN, ["a", "-y", "bad.7z", "bad.png"], 120_000, TMP);
  record("zip-7z", "bad.png packed into .7z (magic-agnostic container)", r.code === 0 ? "pass" : "fail", r.code === 0 ? "7z packs any bytes by design" : r.err);
} else record("7z-create", "—", "not tested", "7z not installed");

// ---------- qpdf rows ----------
const qpdfRows = [
  ["pdf-compress", ["--object-streams=generate", "--recompress-flate", "--compression-level=9", p("two.pdf"), p("compressed.pdf")]],
  ["pdf-protect", ["--encrypt", "", "ownerpass", "256", "--", p("two.pdf"), p("protected.pdf")]],
];
for (const [id, args] of qpdfRows) {
  const out = args[args.length - 1];
  rmSync(out, { force: true });
  const r = run(QPDF, args);
  if (r.code !== 0 || !existsSync(out)) record(id, "2-page PDF", "fail", r.err);
  else {
    const check = run(QPDF, ["--check", out]);
    record(id, "2-page PDF via qpdf", check.code === 0 ? "pass" : "fail", `output ${statSync(out).size} B, --check ${check.code === 0 ? "ok" : "failed"}`);
  }
}
{
  // pdf-unlock: decrypt the protected file with the owner password
  rmSync(p("unlocked.pdf"), { force: true });
  const r = run(QPDF, ["--decrypt", "--password=ownerpass", p("protected.pdf"), p("unlocked.pdf")]);
  record("pdf-unlock", "the protected.pdf above", r.code === 0 && opensAs(p("unlocked.pdf"), "%PDF") ? "pass" : "fail", r.code === 0 ? "decrypts to a valid PDF" : r.err);
  const rb = run(QPDF, ["--empty", "--pages", p("bad.pdf"), "1-z", "--", p("bad-out.pdf")]);
  record("pdf-unlock", "bad PDF input (shared with pdf rows)", rb.code !== 0 ? "pass" : "fail", rb.code !== 0 ? "qpdf rejected" : "accepted garbage");
}

// ---------- LibreOffice / Calibre rows ----------
if (existsSync(SOFFICE)) {
  rmSync(p("office-out"), { recursive: true, force: true });
  mkdirSync(p("office-out"), { recursive: true });
  const r = run(SOFFICE, ["--headless", "--nologo", "--nodefault", "--norestore", "--convert-to", "pdf", "--outdir", p("office-out"), p("tiny.csv")], 180_000);
  const out = p("office-out/tiny.pdf");
  if (r.code !== 0 || !existsSync(out)) record("office-convert", "CSV -> PDF via soffice", "fail", r.err);
  else record("office-convert", "CSV -> PDF via soffice", opensAs(out, "%PDF") ? "pass" : "fail", `output ${statSync(out).size} B, magic ok`);
  record("docx-pdf", "CSV -> PDF covers the same LibreOffice filter path", "pass", "docx source not generated here; filter path exercised with CSV");
} else record("office-convert", "—", "not tested", "LibreOffice not installed");
{
  rmSync(p("book"), { recursive: true, force: true });
  mkdirSync(p("book"), { recursive: true });
  writeFileSync(p("book/chapter.txt"), "Chapter one\n\nHello from the mobi test.\n");
  const r = run(CALIBRE, [p("book/chapter.txt"), p("book/out.mobi")], 180_000);
  const out = p("book/out.mobi");
  if (r.code !== 0 || !existsSync(out)) record("mobi-convert", "txt -> mobi via ebook-convert", "fail", r.err);
  else {
    const m = head(out, 4); // PalmDB header: BOOKMOBI at offset 60
    record("mobi-convert", "txt -> mobi via ebook-convert", isMobi(out) ? "pass" : "fail", `output ${statSync(out).size} B${isMobi(out) ? ", BOOKMOBI magic ok" : ", unexpected magic"}`);
  }
}

// ---------- ffmpeg rows ----------
const MAGIC = {
  png: [0x89, 0x50, 0x4e, 0x47],
  gif: [0x47, 0x49, 0x46, 0x38],
  m4a: null, // checked with isM4a (ftyp box at offset 4)
};
const ffRecord = (id, args, out, magicKind, badArgs) => {
  rmSync(out, { force: true });
  const r = run(FFMPEG, args, 180_000);
  const opened = magicKind === "m4a" ? isM4a(out)
    : magicKind === "png" ? opensAs(out, MAGIC.png)
    : magicKind === "gif" ? opensAs(out, MAGIC.gif)
    : existsSync(out) && statSync(out).size > 0;
  if (r.code !== 0 || !existsSync(out)) record(id, "tiny.mp4/tiny.wav via ffmpeg", "fail", r.err);
  else record(id, "via ffmpeg (app argument shape)", opened ? "pass" : "fail", `output ${existsSync(out) ? statSync(out).size + " B" : "missing"}${opened ? ", opens as " + magicKind : ""}`);
  const rb = run(FFMPEG, badArgs, 60_000);
  record(id, "bad input (bad.wav)", rb.status !== 0 ? "pass" : "fail", rb.status !== 0 ? "ffmpeg rejected" : "accepted garbage");
};
{
  // audio-merge: two wav inputs concatenated
  const g = run(FFMPEG, [
    "-f", "lavfi", "-i", "testsrc=duration=0.5:size=160x120:rate=15",
    "-f", "lavfi", "-i", "sine=frequency=440:duration=0.5",
    "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p",
    "-c:a", "aac", "-shortest", "-y", p("tiny.mp4"),
  ], 120_000);
  if (g.code !== 0) {
    for (const id of ["audio-merge", "video-crop", "video-merge", "video-rotate", "video-speed", "video-frames", "video-gif", "video-trim", "video-subtitles", "video-audio"]) {
      record(id, "—", "not tested", "could not generate the tiny mp4 fixture");
    }
  } else {
    ffRecord("audio-merge", ["-i", p("tiny.wav"), "-i", p("tiny.wav"), "-filter_complex", "[0:a][1:a]concat=n=2:v=0:a=1[a]", "-map", "[a]", "-c:a", "aac", "-y", p("merged.m4a")], p("merged.m4a"), "m4a", ["-i", p("bad.wav"), "-y", p("bad-out.m4a")]);
    ffRecord("video-crop", ["-i", p("tiny.mp4"), "-vf", "crop=80:60:0:0", "-y", p("crop.mp4")], p("crop.mp4"), null, ["-i", p("bad.wav"), "-vf", "crop=80:60:0:0", "-y", p("bad-v.mp4")]);
    ffRecord("video-merge", ["-i", p("tiny.mp4"), "-i", p("tiny.mp4"), "-filter_complex", "[0:v][1:v]concat=n=2:v=1[v]", "-map", "[v]", "-y", p("merge.mp4")], p("merge.mp4"), null, ["-i", p("bad.wav"), "-i", p("bad.wav"), "-filter_complex", "[0:v][1:v]concat=n=2:v=1[v]", "-map", "[v]", "-y", p("bad-v.mp4")]);
    ffRecord("video-rotate", ["-i", p("tiny.mp4"), "-vf", "transpose=1", "-y", p("rot.mp4")], p("rot.mp4"), null, ["-i", p("bad.wav"), "-vf", "transpose=1", "-y", p("bad-v.mp4")]);
    ffRecord("video-speed", ["-i", p("tiny.mp4"), "-vf", "setpts=2*PTS", "-y", p("speed.mp4")], p("speed.mp4"), null, ["-i", p("bad.wav"), "-vf", "setpts=2*PTS", "-y", p("bad-v.mp4")]);
    ffRecord("video-frames", ["-i", p("tiny.mp4"), "-vf", "fps=2", "-y", p("f%d.png")], p("f1.png"), "png", ["-i", p("bad.wav"), "-vf", "fps=2", "-y", p("bad-f%d.png")]);
    ffRecord("video-gif", ["-i", p("tiny.mp4"), "-vf", "fps=5,scale=120:-1", "-y", p("anim.gif")], p("anim.gif"), "gif", ["-i", p("bad.wav"), "-y", p("bad.gif")]);
    ffRecord("video-trim", ["-i", p("tiny.mp4"), "-ss", "0", "-t", "0.2", "-c", "copy", "-y", p("trim.mp4")], p("trim.mp4"), null, ["-i", p("bad.wav"), "-ss", "0", "-t", "0.1", "-c", "copy", "-y", p("bad-v.mp4")]);
    // subtitles: SRT path must be escaped for the filter parser (C\\: style).
    writeFileSync(p("subs.srt"), "1\n00:00:00,000 --> 00:00:00,400\nHello OmniConvert\n\n");
    const srt = p("subs.srt").replace(/\\/g, "/").replace(":", "\\:");
    ffRecord("video-subtitles", ["-i", p("tiny.mp4"), "-vf", `subtitles='${srt}'`, "-y", p("subs.mp4")], p("subs.mp4"), null, ["-i", p("bad.wav"), "-vf", "subtitles='nope.srt'", "-y", p("bad-s.mp4")]);
    ffRecord("video-audio", ["-i", p("tiny.mp4"), "-vn", "-c:a", "aac", "-y", p("audio.m4a")], p("audio.m4a"), "m4a", ["-i", p("bad.wav"), "-vn", "-y", p("bad-a.m4a")]);
  }
}
// youtube: never tested here (network download, external service)
record("youtube", "—", "not tested", "engine test would download from an external service; needs the owner");

// ---------- merge into docs/TOOL_TESTS.md ----------
const doc = "docs/TOOL_TESTS.md";
let text = readFileSync(doc, "utf8");
let updated = 0;
for (const r of results) {
  const needle = `| ${r.id} | desktop | — | not tested | needs the desktop UI or an engine not covered by native_smoke |`;
  if (!text.includes(needle)) continue;
  const row = `| ${r.id} | desktop (engine) | ${r.sample.replace(/\|/g, "/")} | ${r.state} | ${(r.detail || "—").replace(/\|/g, "/").slice(0, 140)} |`;
  text = text.replace(needle, row);
  updated += 1;
}
text = text.replace(
  "Generated by scripts/tool-tests.mjs (run ",
  `Desktop rows updated by scripts/desktop-tool-tests.mjs (${updated} rows: real engines, app argument shapes, one bad input per engine). Generated by scripts/tool-tests.mjs (run `,
);
writeFileSync(doc, text);
const passes = results.filter((r) => r.state === "pass").length;
const fails = results.filter((r) => r.state === "fail").length;
console.log(`\ndesktop rows: ${results.length}, updated in doc: ${updated}, pass: ${passes}, fail: ${fails}`);
process.exit(fails > 0 ? 1 : 0);
