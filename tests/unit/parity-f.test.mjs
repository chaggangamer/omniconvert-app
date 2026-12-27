// Tests for parity batch F: layout fixer, transliteration, type scale and
// the privacy policy generator. All four are pure text tools.
import test from "node:test";
import assert from "node:assert/strict";

import { fixLayout, translit, typeScale, privacyPolicy } from "../../src/tools/parity-f.ts";

test("layout fixer turns mis-typed qwerty text into cyrillic and back", () => {
  assert.equal(fixLayout("ghbdtn", "auto"), "привет");
  assert.equal(fixLayout("Привет", "auto"), "Ghbdtn");
  assert.equal(fixLayout("Ghbdtn", "auto"), "Привет");
  assert.equal(fixLayout(" vbh", "auto"), " мир");
});

test("layout fixer keeps characters outside the map and honours an explicit direction", () => {
  assert.equal(fixLayout("hello, world! 123", "auto"), "руддщб цщкдв! 123");
  assert.equal(fixLayout("руддщ", "to-latin"), "hello");
  assert.equal(fixLayout("hello", "to-cyrillic"), "руддщ");
});

test("translit maps simple devanagari words to latin and simple latin words back", () => {
  assert.equal(translit("नमस्ते", "to-latin"), "namaste");
  assert.equal(translit("namaste", "to-devanagari"), "नमस्ते");
  assert.equal(translit("राम", "to-latin"), "rāma");
});

test("translit leaves unknown characters untouched in both directions", () => {
  assert.equal(translit("abc 123!", "to-devanagari"), "अब्च् 123!");
  assert.ok(translit("xyz 123", "to-latin").includes("123"));
});

test("type scale produces px and rem steps from a base and ratio", () => {
  const scale = typeScale(16, 1.5, 3);
  assert.deepEqual(scale.px, [16, 24, 36]);
  assert.deepEqual(scale.rem, ["1rem", "1.5rem", "2.25rem"]);
  assert.ok(scale.css.includes("--step-0: 1rem"));
  assert.ok(scale.css.includes("--step-2: 2.25rem"));
});

test("type scale rejects a non-positive base or ratio with a clear error", () => {
  assert.throws(() => typeScale(0, 1.5, 3), /positive/);
  assert.throws(() => typeScale(16, 1, 3), /above 1/);
});

test("privacy policy generator writes the local-first promise in both languages", () => {
  const en = privacyPolicy({ name: "OmniConvert", contact: "me@example.com", accounts: false, files: true }, "en");
  assert.ok(en.includes("OmniConvert"));
  assert.ok(en.includes("me@example.com"));
  assert.ok(en.includes("Nothing leaves your device"));
  assert.ok(!en.includes("account"));
  const hi = privacyPolicy({ name: "OmniConvert", contact: "me@example.com", accounts: true, files: false }, "hi");
  assert.ok(hi.includes("OmniConvert"));
  assert.ok(hi.includes("खाता"));
});
