// Tests for the video batch: the support probe and the desktop pointer.
import test from "node:test";
import assert from "node:assert/strict";

import { videoSupported } from "../../src/tools/video.ts";
import { findTool } from "../../src/tools/registry.ts";

const context = { signal: new AbortController().signal, progress: () => {}, lang: "en" };

test("node has no WebCodecs, so the probe is false here", async () => {
  assert.equal(typeof VideoEncoder, "undefined");
  assert.equal(await videoSupported(), false);
});

test("the video tool points to the desktop app where encoding is missing", async () => {
  await assert.rejects(
    findTool("video-convert-browser").run({ file: null, start: 0, size: "720", bitrate: 4 }, context),
    /desktop app|डेस्कटॉप/);
});

test("the video tool is ready and probes encoding support at run time", () => {
  const tool = findTool("video-convert-browser");
  // Verified in Edge (scripts/video-check.mjs); the run-time probe above is
  // the guard and points to the desktop app where encoding is missing.
  assert.equal(tool?.status, "ready");
  assert.equal(tool?.engine, "browser");
  assert.equal(tool?.output[0], "mp4");
});
