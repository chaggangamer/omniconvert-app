// Tests for the numbers batch: units, bases, percentages, time, colours.
import test from "node:test";
import assert from "node:assert/strict";

import { contrastRatio, luminance, parseColor, toHexRgb } from "../../src/lib/color.ts";
import {
  convertBase, convertTemperature, convertUnit, dateDiff, describeWhen, parseWhen, percentage,
} from "../../src/lib/quantity.ts";
import { findTool } from "../../src/tools/registry.ts";

const context = { signal: new AbortController().signal, progress: () => {}, lang: "en" };
const run = async (id, values) => (await findTool(id).run(values, context)).text;
const failure = (fn) => {
  try {
    fn();
    return null;
  } catch (error) {
    return error.text ? error.text.en : error.message;
  }
};

test("unit conversions span the groups, with exact temperature offsets", () => {
  assert.equal(convertUnit(1, "length", "kilometre", "metre"), 1000);
  assert.equal(convertUnit(1, "length", "metre", "foot").toFixed(3), "3.281");
  assert.equal(convertUnit(1, "data", "mebibyte", "kibibyte"), 1024);
  assert.equal(convertUnit(1, "data", "gibibyte", "megabyte").toFixed(3), "1073.742");
  assert.equal(convertUnit(36, "speed", "kmh", "mps").toFixed(2), "10.00");
  assert.equal(convertTemperature(100, "celsius", "fahrenheit"), 212);
  assert.equal(convertTemperature(0, "celsius", "kelvin"), 273.15);
  assert.equal(convertTemperature(32, "fahrenheit", "celsius"), 0);
  assert.match(failure(() => convertUnit(1, "length", "metre", "parsec")), /Unknown unit/);
});

test("number bases convert with validation and BigInt precision", () => {
  assert.equal(convertBase("255", 10, 16), "ff");
  assert.equal(convertBase("ff", 16, 10), "255");
  assert.equal(convertBase("1010", 2, 10), "10");
  assert.equal(convertBase("z", 36, 10), "35");
  assert.equal(convertBase("1_000", 10, 16), "3e8");
  assert.equal(convertBase("-ff", 16, 10), "-255");
  assert.equal(convertBase("9007199254740993", 10, 10), "9007199254740993", "beyond Number precision");
  assert.match(failure(() => convertBase("ff", 10, 16)), /not a digit/);
  assert.match(failure(() => convertBase("1", 37, 10)), /Bases 2 to 36/);
});

test("percentage covers the three modes and refuses division by zero", () => {
  assert.equal(percentage("of", 25, 200), 50);
  assert.equal(percentage("share", 50, 200), 25);
  assert.equal(percentage("change", 10, 15), 50);
  assert.equal(percentage("change", 10, 5), -50);
  assert.match(failure(() => percentage("share", 1, 0)), /divide by zero/);
  assert.match(failure(() => percentage("change", 0, 5)), /divide by zero/);
});

test("timestamps parse seconds, milliseconds and ISO strings", () => {
  assert.equal(parseWhen("0").toISOString(), "1970-01-01T00:00:00.000Z");
  assert.equal(parseWhen("1000000000").toISOString(), "2001-09-09T01:46:40.000Z");
  // Ten digits reads as seconds; the ms range starts at eleven digits.
  assert.equal(parseWhen("10000000000").toISOString(), "2286-11-20T17:46:40.000Z");
  assert.equal(parseWhen("2025-12-11T10:30:00Z").getUTCHours(), 10);
  assert.match(failure(() => parseWhen("yesterday-ish")), /not a date or a timestamp/);
});

test("timestamps describe themselves in a zone, in both languages", () => {
  const english = describeWhen(parseWhen("0"), "Asia/Kolkata", "en");
  assert.equal(english.length, 4);
  assert.ok(english[0].startsWith("ISO (UTC): 1970-01-01"));
  assert.ok(english[3].includes("Asia/Kolkata"));
  assert.equal(describeWhen(parseWhen("0"), "UTC", "hi").length, 4);
});

test("date differences count total and calendar time", () => {
  const year = dateDiff(parseWhen("2025-01-01"), parseWhen("2026-01-01"));
  assert.equal(year.days, 365);
  assert.equal(year.calendar, "1y 0m 0d");
  const stretch = dateDiff(parseWhen("2025-01-15"), parseWhen("2025-03-14"));
  assert.equal(stretch.days, 58);
  assert.equal(stretch.calendar, "0y 1m 27d");
  // Order does not matter for the size of the gap.
  assert.equal(dateDiff(parseWhen("2026-01-01"), parseWhen("2025-01-01")).days, 365);
});

test("colours parse in all three notations and round-trip", () => {
  assert.equal(toHexRgb(parseColor("#22d3ee")), "#22d3ee");
  assert.equal(toHexRgb(parseColor("#abc")), "#aabbcc");
  assert.equal(toHexRgb(parseColor("rgb(34, 211, 238)")), "#22d3ee");
  // The exact HSL of #22d3ee needs decimals; integer rounding shifts a channel.
  assert.equal(toHexRgb(parseColor("hsl(187.94, 85.7%, 53.33%)")), "#22d3ee");
  assert.equal(toHexRgb(parseColor("hsl(188, 86%, 53%)")), "#20d3ee");
  assert.equal(toHexRgb(parseColor("#11223344")), "#11223344");
  assert.ok(parseColor("hsl(180, 50%, 50%)").g !== parseColor("hsl(330, 50%, 50%)").g);
  assert.match(failure(() => parseColor("blue-ish")), /Not a colour/);
  assert.match(failure(() => parseColor("rgb(300,0,0)")), /0 to 255/);
});

test("contrast ratios land on the WCAG anchors", () => {
  assert.equal(contrastRatio(parseColor("#000000"), parseColor("#ffffff")), 21);
  const slateOnWhite = contrastRatio(parseColor("#111827"), parseColor("#f8fafc"));
  assert.ok(slateOnWhite > 10 && slateOnWhite < 21);
  assert.ok(luminance(parseColor("#ffffff")) > 0.99);
  assert.equal(luminance(parseColor("#000000")), 0);
});

test("number tool run functions are wired to the library", async () => {
  assert.equal(await run("base-convert", { value: "ff", from: 16, to: 2 }), "11111111");
  assert.equal(await run("unit-convert", { value: 1, group: "length", from: "kilometre", to: "metre" }), "1000");
  assert.equal(await run("percentage", { mode: "of", a: 25, b: 200 }), "50");
  assert.ok((await run("timestamp", { when: "0", zone: "UTC" })).startsWith("ISO (UTC): 1970-01-01"));
  assert.match(await run("contrast-check", { first: "#000000", second: "#ffffff" }), /21:1/);
  const colour = await run("color-convert", { color: "#22d3ee" });
  assert.ok(colour.includes("#22d3ee") && colour.includes("rgb(34, 211, 238)"));
});

// ---- color-blind (round 2, batch 4): Machado 2009 severity-1.0 matrices ----

const rejectRun = async (id, values) => {
  try {
    await findTool(id).run(values, context);
    return null;
  } catch (error) {
    return error.text ? error.text.en : error.message;
  }
};

test("color-blind simulates the three deficiencies with WCAG contrast before and after", async () => {
  const out = await run("color-blind", { colors: "#ff0000", type: "all" });
  assert.equal(out,
    "#ff0000\n"
    + "  protanopia: #271d00 (white 4.00 -> 16.64, black 5.25 -> 1.26)\n"
    + "  deuteranopia: #5e4700 (white 4.00 -> 8.83, black 5.25 -> 2.38)\n"
    + "  tritanopia: #ff0001 (white 4.00 -> 4.00, black 5.25 -> 5.25)\n");
});

test("color-blind keeps greys grey, honours one type, and takes palettes", async () => {
  const grey = await run("color-blind", { colors: "#808080", type: "all" });
  assert.equal(grey.match(/#808080/g).length, 4, "grey maps to itself under all three types");
  const single = await run("color-blind", { colors: "rgb(255, 0, 0)", type: "deuteranopia" });
  assert.equal(single,
    "#ff0000\n  deuteranopia: #5e4700 (white 4.00 -> 8.83, black 5.25 -> 2.38)\n");
  const palette = await run("color-blind", { colors: "#ff0000\n#808080", type: "protanopia" });
  assert.equal(palette.split("\n\n").length, 2, "one block per palette entry");
  assert.match(await rejectRun("color-blind", { colors: "not-a-colour", type: "all" }), /colour/i);
  assert.match(await rejectRun("color-blind", { colors: "  ", type: "all" }), /colour/i);
});
