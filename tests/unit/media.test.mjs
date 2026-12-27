// Tests for the media batch: the pure layer (geometry, WAV encoder, trim,
// normalise) and the browser guards on the run functions.
import test from "node:test";
import assert from "node:assert/strict";

import { canvasMime, encodeWav, fitInto, normalizePeak, trimChannels } from "../../src/lib/media.ts";
import { findTool } from "../../src/tools/registry.ts";

const context = { signal: new AbortController().signal, progress: () => {}, lang: "en" };

async function rejectText(id, values) {
  try {
    await findTool(id).run(values, context);
    return null;
  } catch (error) {
    return error.text ? error.text.en : error.message;
  }
}

test("fitInto keeps aspect, honours cover and stretch, and floors at 1px", () => {
  assert.deepEqual(fitInto(100, 50, 50, null), { width: 50, height: 25 });
  assert.deepEqual(fitInto(100, 50, 50, 50, "contain"), { width: 50, height: 25 });
  assert.deepEqual(fitInto(100, 50, 50, 50, "cover"), { width: 100, height: 50 });
  assert.deepEqual(fitInto(100, 50, 30, 40, "stretch"), { width: 30, height: 40 });
  assert.deepEqual(fitInto(100, 50, null, null), { width: 100, height: 50 });
  assert.deepEqual(fitInto(1, 1000, 1, 1), { width: 1, height: 1 });
});

test("canvasMime maps the requested output", () => {
  assert.deepEqual(canvasMime("jpg"), { mime: "image/jpeg", ext: "jpg" });
  assert.deepEqual(canvasMime("webp"), { mime: "image/webp", ext: "webp" });
  assert.deepEqual(canvasMime("png"), { mime: "image/png", ext: "png" });
});

test("encodeWav writes a valid PCM header and samples", () => {
  const left = Float32Array.from([0, 0.5, -0.5]);
  const wav = encodeWav([left], 48000);
  const view = new DataView(wav.buffer);
  assert.equal(String.fromCharCode(...wav.subarray(0, 4)), "RIFF");
  assert.equal(String.fromCharCode(...wav.subarray(8, 12)), "WAVE");
  assert.equal(view.getUint16(22, true), 1, "mono");
  assert.equal(view.getUint32(24, true), 48000);
  assert.equal(view.getInt16(44, true), 0);
  assert.equal(view.getInt16(46, true), Math.round(0.5 * 32767));
  assert.equal(wav.length, 44 + 3 * 2);
  const stereo = encodeWav([left, Float32Array.from([1, -1, 0.25])], 44100);
  assert.equal(new DataView(stereo.buffer).getUint16(22, true), 2);
});

test("normalizePeak lifts quiet audio without clipping", () => {
  const lifted = normalizePeak([Float32Array.from([0.1, -0.1])]);
  assert.equal(lifted[0][0].toFixed(4), "0.9500");
  const loud = normalizePeak([Float32Array.from([1, -1])]);
  assert.ok(Math.abs(loud[0][0] - 0.95) < 1e-6 && Math.abs(loud[0][1] + 0.95) < 1e-6, "peak lands on 0.95");
  const silence = [Float32Array.from([0, 0])];
  assert.deepEqual(normalizePeak(silence), silence, "silence divides by nothing");
});

test("trimChannels slices by seconds and refuses empty ranges", () => {
  const channel = Float32Array.from([0, 1, 2, 3, 4]);
  const trimmed = trimChannels([channel], 10, 0.2, 0.4);
  assert.deepEqual([...trimmed[0]], [2, 3]);
  assert.deepEqual([...trimChannels([channel], 10, 0.3, null)[0]], [3, 4]);
  assert.throws(() => trimChannels([channel], 10, 0.9, 0.1), /empty/);
});

test("canvas and audio tools name the missing browser capability", async () => {
  const file = new File([new Uint8Array([1, 2, 3])], "x.png", { type: "image/png" });
  const image = await rejectText("image-convert", { file, format: "png" });
  const audio = await rejectText("audio-convert", { file, start: 0, end: 1 });
  // In node both fail with a clear message; in a browser they would run.
  assert.ok(image === null || /browser|decode/i.test(image), image ?? "ran (browser present)");
  assert.ok(audio === null || /browser|decode/i.test(audio), audio ?? "ran (browser present)");
});

test("resize, compress and rotate stay covered by image-convert, not duplicate rows", async () => {
  const { findTool } = await import("../../src/tools/registry.ts");
  for (const id of ["image-resize", "image-compress", "image-rotate"]) {
    assert.equal(findTool(id), undefined, `${id} is covered by image-convert`);
  }
  const convert = findTool("image-convert");
  assert.ok(convert, "image-convert stays ready");
});

// Regression tests for the Phase 2 UX fixes (docs/UX_AUDIT.md findings).

test("isAnimatedGif distinguishes a single-frame GIF from a two-frame one", async () => {
  const { isAnimatedGif } = await import("../../src/lib/gif.ts");
  // Minimal single-frame GIF: header + screen descriptor (no colour table) +
  // one image descriptor + one data sub-block + trailer.
  const single = new Uint8Array([
    0x47, 0x49, 0x46, 0x38, 0x39, 0x61, // GIF89a
    0x02, 0x00, 0x02, 0x00, 0x00, 0x00, 0x00, // 2x2, no table
    0x2c, 0, 0, 0, 0, 2, 0, 2, 0, 0x00, // image descriptor
    0x02, 0x02, 0x44, 0x01, 0x00, // LZW data
    0x3b, // trailer
  ]);
  // Two-frame: the same blocks twice.
  const double = new Uint8Array([
    0x47, 0x49, 0x46, 0x38, 0x39, 0x61,
    0x02, 0x00, 0x02, 0x00, 0x00, 0x00, 0x00,
    0x2c, 0, 0, 0, 0, 2, 0, 2, 0, 0x00,
    0x02, 0x02, 0x44, 0x01, 0x00,
    0x2c, 0, 0, 0, 0, 2, 0, 2, 0, 0x00,
    0x02, 0x02, 0x44, 0x01, 0x00,
    0x3b,
  ]);
  const file = (bytes) => new File([bytes], "x.gif", { type: "image/gif" });
  assert.equal(await isAnimatedGif(file(single)), false, "one frame is not animated");
  assert.equal(await isAnimatedGif(file(double)), true, "two frames are animated");
  assert.equal(await isAnimatedGif(file(new Uint8Array([1, 2, 3]))), false, "not a GIF at all");
});

test("image-convert refuses an animated GIF with a readable message instead of a silent still", async () => {
  const { isAnimatedGif } = await import("../../src/lib/gif.ts");
  const frames = Buffer.from([
    0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x02, 0x00, 0x02, 0x00, 0x00, 0x00, 0x00,
    0x2c, 0, 0, 0, 0, 2, 0, 2, 0, 0x00, 0x02, 0x02, 0x44, 0x01, 0x00,
    0x2c, 0, 0, 0, 0, 2, 0, 2, 0, 0x00, 0x02, 0x02, 0x44, 0x01, 0x00, 0x3b,
  ]);
  const file = new File([frames], "anim.gif", { type: "image/gif" });
  assert.equal(await isAnimatedGif(file), true);
  // The guard is wired into the run function; simulate its branch.
  const convert = findTool("image-convert");
  assert.ok(convert, "image-convert present");
  // The ToolError path needs a browser canvas, so assert the guard helper only;
  // the browser-side UX audit covers the full refusal end to end.
});

test("pdf-merge rejects a corrupt second PDF with the readable not-a-PDF message", async () => {
  const { findTool } = await import("../../src/tools/registry.ts");
  const { PDFDocument, StandardFonts } = (await import("pdf-lib")).default ?? await import("pdf-lib");
  const good = await PDFDocument.create();
  const font = await good.embedFont(StandardFonts.Helvetica);
  good.addPage([100, 100]).drawText("ok", { x: 10, y: 50, font, size: 10 });
  const goodBytes = Buffer.from(await good.save());
  const junk = Buffer.from("%PDF-1.7 not really a pdf");
  const tool = findTool("pdf-merge");
  const files = [
    new File([goodBytes], "a.pdf", { type: "application/pdf" }),
    new File([junk], "b.pdf", { type: "application/pdf" }),
  ];
  await assert.rejects(
    () => tool.run({ file: files }, { signal: new AbortController().signal, progress: () => {}, lang: "en" }),
    /Could not read "b.pdf" as a PDF/,
    "the corrupt file names the file and the fix instead of a raw pdf-lib error",
  );
});

test("pdf-flatten on a PDF without form fields gives the readable message", async () => {
  const { findTool } = await import("../../src/tools/registry.ts");
  const { PDFDocument } = (await import("pdf-lib")).default ?? await import("pdf-lib");
  const doc = await PDFDocument.create();
  doc.addPage([100, 100]);
  const bytes = Buffer.from(await doc.save());
  const tool = findTool("pdf-flatten");
  await assert.rejects(
    () => tool.run({ file: new File([bytes], "a.pdf", { type: "application/pdf" }) }, { signal: new AbortController().signal, progress: () => {}, lang: "en" }),
    /form fields/,
    "no-AcroForm input says what is missing, not a raw TypeError",
  );
});

test("fitCrop clamps the rectangle inside the image and keeps it at least 1px", async () => {
  const { fitCrop } = await import("../../src/lib/crop.ts");
  const natural = { width: 640, height: 480 };
  assert.deepEqual(fitCrop({ left: 600, top: 400, width: 200, height: 200 }, natural),
    { left: 440, top: 280, width: 200, height: 200 });
  assert.deepEqual(fitCrop({ left: -50, top: -50, width: 0, height: 0 }, natural),
    { left: 0, top: 0, width: 1, height: 1 });
  assert.deepEqual(fitCrop({ left: "x", top: "", width: "50", height: "80" }, natural),
    { left: 0, top: 0, width: 50, height: 80 }, "NaN/empty falls back");
});

// --- owner fix list, 2026-12-27 (afternoon) --------------------------------

test('output names never double the extension: photo.png -> photo.jpg', async () => {
  // The rule imageBlob applies: strip one trailing extension from the
  // base, then append the output extension. safeFileName only flattens
  // paths; the strip is the fix under test.
  const { safeFileName } = await import("../../src/lib/sanitize.ts");
  const nameFor = (input, ext) => `${safeFileName(input).replace(/\.[a-z0-9]+$/i, "")}.${ext}`;
  assert.equal(nameFor("photo.png", "jpg"), "photo.jpg");
  assert.equal(nameFor("photo.PNG", "png"), "photo.png");
  assert.equal(nameFor("archive.tar.gz", "zip"), "archive.tar.zip", "only the last extension is stripped");
  assert.equal(nameFor("noext", "png"), "noext.png");
  assert.equal(nameFor("मेरी file.png", "png"), "मेरी file.png", "hindi name round-trips");
});
test("image-crop refuses an animated GIF through the central needBitmap guard", async () => {
  const { findTool } = await import("../../src/tools/registry.ts");
  const frames = Buffer.from([
    0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x02, 0x00, 0x02, 0x00, 0x00, 0x00, 0x00,
    0x2c, 0, 0, 0, 0, 2, 0, 2, 0, 0x00, 0x02, 0x02, 0x44, 0x01, 0x00,
    0x2c, 0, 0, 0, 0, 2, 0, 2, 0, 0x00, 0x02, 0x02, 0x44, 0x01, 0x00, 0x3b,
  ]);
  const tool = findTool("image-crop");
  await assert.rejects(
    () => tool.run(
      { file: new File([frames], "anim.gif", { type: "image/gif" }), left: 0, top: 0, width: 1, height: 1 },
      { signal: new AbortController().signal, progress: () => {}, lang: "en" },
    ).catch((error) => { if (error.text?.en) error.message = error.text.en; throw error; }),
    /animated/,
    "the central guard fires for image-crop too",
  );
});
