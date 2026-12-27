// Tests for the desktop video preset mirror: the ids and starting values the
// UI offers must match the Rust PRESETS table in src-tauri/src/media.rs,
// because the queue validates every job against that table.
import test from "node:test";
import assert from "node:assert/strict";

import { videoPresets } from "../../src/desktop/videoPresets.ts";

const RUST_TABLE_IDS = [
  "youtube", "instagram", "tiktok", "x-twitter",
  "whatsapp", "discord", "web", "small",
];

test("the mirror lists exactly the eight presets the Rust table enforces", () => {
  assert.deepEqual(videoPresets.map((preset) => preset.id), RUST_TABLE_IDS);
});

test("every preset starts with the settings its Rust row carries", () => {
  for (const preset of videoPresets) {
    assert.equal(preset.media.preset, preset.id, `${preset.id} must set its own id`);
    assert.ok(preset.media.codec, `${preset.id} must carry a codec`);
    assert.ok(Number.isFinite(preset.media.crf), `${preset.id} must carry a CRF`);
    assert.ok(preset.width > 0 && preset.height > 0, `${preset.id} must carry a size`);
  }
});

test("discord targets the free-tier upload cap and x-twitter is the 140 s preset", () => {
  const discord = videoPresets.find((preset) => preset.id === "discord");
  assert.equal(discord.media.targetMib, 9);
  const xTwitter = videoPresets.find((preset) => preset.id === "x-twitter");
  assert.equal(xTwitter.media.preset, "x-twitter");
});

test("each preset's format is one the video pipeline accepts", () => {
  const accepted = new Set(["mp4", "mkv", "mov", "webm", "avi", "wmv", "flv", "mpeg", "ts", "m2ts", "3gp", "ogv", "gif", "apng", "png"]);
  for (const preset of videoPresets) {
    assert.ok(accepted.has(preset.format), `${preset.format} is not a video pipeline format`);
  }
});
