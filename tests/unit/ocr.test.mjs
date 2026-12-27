// Tests for the OCR wiring: the self-hosted paths, the missing-data guard
// and the tool registration. No tesseract worker is started here.
import test from "node:test";
import assert from "node:assert/strict";

import { OCR_BASE, missingLanguageData, recognizeText } from "../../src/lib/ocr.ts";
import { ocrTools } from "../../src/tools/ocr.ts";
import { findTool } from "../../src/tools/registry.ts";

test("ocr assets resolve under the site base", () => {
  assert.equal(OCR_BASE, "/ocr/");
});

test("missingLanguageData lists languages whose traineddata is absent", async () => {
  const fake = async (url) => ({ ok: url.includes("eng") });
  assert.deepEqual(await missingLanguageData(["eng", "hin"], fake), ["hin"]);
  assert.deepEqual(await missingLanguageData(["eng"], fake), []);
  // A network failure counts as missing rather than crashing the tool.
  const failing = async () => { throw new Error("offline"); };
  assert.deepEqual(await missingLanguageData(["eng", "hin"], failing), ["eng", "hin"]);
});

test("recognizeText refuses with a clear message while data is missing", async () => {
  const context = { signal: new AbortController().signal, progress: () => {}, lang: "en" };
  const error = await recognizeText(new File([new Uint8Array(1)], "x.png"), "eng+hin", context)
    .then(() => null, (thrown) => thrown);
  assert.ok(error, "expected a rejection");
  assert.match(error.text.en, /missing: eng, hin/);
  assert.match(error.text.en, /public\/ocr\//);
  assert.ok(error.text.hi.length > 0, "the Hindi message exists");
  // The dynamic tesseract import must not have run.
  assert.ok(!("tesseract" in globalThis));
});

test("the image-ocr tool is ready and still guards on the language data", () => {
  const tool = findTool("image-ocr");
  assert.ok(tool, "image-ocr is registered");
  assert.equal(tool, ocrTools[0]);
  // Verified against the shipped assets in Chromium (scripts/ocr-browser-check.mjs);
  // the run-time guard above still refuses when data is missing.
  assert.equal(tool.status, "ready");
  assert.equal(typeof tool.run, "function");
  assert.equal(tool.network, false);
  assert.ok(Array.isArray(tool.fields));
});
