// Tests for parity batch G: colour palette extraction and the audio
// waveform. Both are browser tools; the pure parts are tested here.
import test from "node:test";
import assert from "node:assert/strict";

import { paletteFromPixels, peaksFromSamples, waveformSvg } from "../../src/tools/parity-g.ts";

const px = (r, g, b, a = 255) => [r, g, b, a];

test("palette picks the most common quantised colours, ignoring transparency", () => {
  const data = new Uint8ClampedArray([
    ...px(255, 0, 0), ...px(254, 2, 1), ...px(255, 1, 0), ...px(250, 0, 0),
    ...px(0, 0, 255), ...px(0, 0, 250),
    ...px(0, 255, 0),
    ...px(0, 0, 0, 0),
  ]);
  const palette = paletteFromPixels(data, 3);
  assert.equal(palette.length, 3);
  assert.equal(palette[0], "#fe0100");
  assert.equal(palette[1], "#0000fd");
  assert.equal(palette[2], "#00ff00");
});

test("palette respects the requested count and handles a single colour", () => {
  const data = new Uint8ClampedArray([...px(9, 9, 9), ...px(10, 10, 10)]);
  assert.deepEqual(paletteFromPixels(data, 5), ["#0a0a0a"]);
  assert.equal(paletteFromPixels(new Uint8ClampedArray([]), 4).length, 0);
});

test("peaks are the max absolute sample per bucket", () => {
  const samples = new Float32Array([0.1, -0.9, 0.2, 0.0, -0.3, 0.6]);
  const rounded = peaksFromSamples(samples, 3).map((peak) => Math.round(peak * 1e6) / 1e6);
  assert.deepEqual(rounded, [0.9, 0.2, 0.6]);
});

test("waveform svg draws one mirrored bar per peak with escaped numbers", () => {
  const svg = waveformSvg([0, 0.5, 1], 60, 20);
  assert.ok(svg.startsWith("<svg"));
  assert.ok(svg.includes('width="60"'));
  const rects = svg.match(/<rect/g).length;
  assert.equal(rects, 4); // one white background plus one mirrored bar per peak
  assert.ok(!svg.includes("<script"));
});
