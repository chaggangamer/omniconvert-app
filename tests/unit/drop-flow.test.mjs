// Tests for the id-based drop flow: chunk assembly, the size cap and its
// desktop pointer, and the donut preset map. The command boundary is
// injected, so no Tauri is needed.
import test from "node:test";
import assert from "node:assert/strict";

import { assembleFromChunks, MAX_READ_BYTES } from "../../src/lib/drops.ts";
import { applyFormat, donutItems, presetFor, sniffedExt } from "../../src/desktop/dropPresets.ts";
import { tools, findTool } from "../../src/tools/registry.ts";
import { routeFile } from "../../src/ui/router.ts";

test("chunks are assembled in order into one File", async () => {
  const chunks = [
    Uint8Array.from([1, 2, 3, 4]),
    Uint8Array.from([5, 6, 7, 8]),
  ];
  const file = await assembleFromChunks(8, async (offset, length) => chunks[offset / length]);
  assert.equal(file.size, 8);
  assert.deepEqual(new Uint8Array(await file.arrayBuffer()), Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8]));
});

test("the size cap refuses with a pointer to the desktop app", async () => {
  await assert.rejects(
    assembleFromChunks(MAX_READ_BYTES + 1, async () => new Uint8Array(0)),
    /use the desktop app/i);
  // A caller-supplied cap is honoured too.
  await assert.rejects(
    assembleFromChunks(10, async () => new Uint8Array(1), 5),
    /use the desktop app/i);
});

test("a final short chunk is tolerated", async () => {
  const file = await assembleFromChunks(5, async (offset, length) =>
    Uint8Array.from(Array(Math.min(length, 5 - offset)).fill(9)));
  assert.equal(file.size, 5);
});

test("a PNG drop offers the image presets in order", () => {
  assert.deepEqual(donutItems(tools, "png", "shot.png"), [
    { toolId: "image-convert", label: "PNG", format: "png" },
    { toolId: "image-convert", label: "JPEG", format: "jpg" },
    { toolId: "image-convert", label: "WebP", format: "webp" },
    { toolId: "image-pdf", label: "PDF" },
  ]);
});

test("an MP4 drop offers the desktop video presets without duplicates", () => {
  const items = donutItems(tools, "mp4", "clip.mp4");
  assert.deepEqual(items, [
    { toolId: "video-audio" },
    { toolId: "video-convert-browser", label: "720p MP4", format: "720" },
    { toolId: "video-convert-browser", label: "1080p MP4", format: "1080" },
    { toolId: "file-detect" },
  ]);
});

test("an audio drop opens the WAV converter plus matching ready tools", () => {
  const items = donutItems(tools, "mp3", "song.mp3");
  assert.equal(items[0].toolId, "audio-convert");
  assert.ok(items.length >= 2, `expected matching tools, got ${JSON.stringify(items)}`);
  for (const item of items) assert.ok(findTool(item.toolId), `unknown tool ${item.toolId}`);
});

test("a text drop lists the auto-routed tool first, then matches", () => {
  const items = donutItems(tools, null, "notes.txt");
  assert.ok(items.length >= 2, `expected matching text tools, got ${JSON.stringify(items)}`);
  const route = routeFile(tools, { ext: null, name: "notes.txt" });
  assert.equal(items[0].toolId, route?.id);
  for (const item of items) assert.ok(findTool(item.toolId));
});

test("an unknown type offers nothing, so the old auto-route message stands", () => {
  assert.deepEqual(donutItems(tools, null, "mystery.xyzq"), []);
  assert.deepEqual(donutItems(tools, null, "no-extension"), []);
});

test("the preset map covers exactly the sniffable media types", () => {
  for (const ext of ["png", "jpg", "jpeg", "webp", "gif", "bmp", "mp3", "wav", "ogg", "flac", "m4a", "aac", "mp4", "webm", "mov"]) {
    assert.ok(presetFor(ext).length > 0, `no preset for ${ext}`);
  }
  assert.deepEqual(presetFor(null), []);
  assert.deepEqual(presetFor(".png"), presetFor("png"), "leading dot is stripped");
});

test("applyFormat preselects a matching select and ignores unknown values", () => {
  const png = findTool("image-convert");
  const jpg = applyFormat(png, "jpg");
  const format = jpg?.fields?.find((field) => field.type === "select" && field.id === "format");
  assert.ok(format && format.type === "select");
  assert.equal(format.default, "jpg");
  assert.equal(applyFormat(png, "no-such-format"), png, "unknown value leaves the tool alone");
  assert.equal(applyFormat(undefined, "png"), undefined);
  assert.equal(applyFormat(png, undefined), png);
});

test("sniffedExt reads magic bytes, not the name", async () => {
  const pngBytes = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0];
  assert.equal(await sniffedExt(new File([Uint8Array.from(pngBytes)], "fake.jpg")), "png");
  assert.equal(await sniffedExt(new File([Uint8Array.from([1, 2, 3])], "what.bin")), null);
});
