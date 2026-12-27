// Tests for the extras batch: entropy, replace, statistics, mock data, CSS,
// placeholder and invoice tools.
import test from "node:test";
import assert from "node:assert/strict";

import { describeStats, mockData, replaceAll, shannonEntropyBits } from "../../src/tools/extras.ts";
import { findTool } from "../../src/tools/registry.ts";

const context = { signal: new AbortController().signal, progress: () => {}, lang: "en" };
const outText = async (id, values) => (await findTool(id).run(values, context)).text;
const rejectText = async (id, values) => {
  try {
    await findTool(id).run(values, context);
    return null;
  } catch (error) {
    return error.text ? error.text.en : error.message;
  }
};

test("shannon entropy counts distinct characters", () => {
  assert.equal(shannonEntropyBits(""), 0);
  assert.equal(shannonEntropyBits("aaaa"), 0, "one symbol carries no information");
  const bits = shannonEntropyBits("ab");
  assert.ok(bits > 1 && bits < 3, `"ab" is about 2 bits, got ${bits}`);
});

test("replace works literally and by regex, refusing bad patterns", () => {
  assert.equal(replaceAll("aaa", "aa", "b", false, "gi"), "ba");
  assert.equal(replaceAll("a1a2", "\\d", "#", true, "g"), "a#a#");
  assert.throws(() => replaceAll("x", "(", "", true, "g"), /Bad pattern/);
});

test("statistics summarise numbers found anywhere in the input", () => {
  const stats = describeStats([12, 7, 30, -4]);
  assert.equal(stats.count, 4);
  assert.equal(stats.sum, 45);
  assert.equal(stats.mean, 11.25);
  assert.equal(stats.min, -4);
  assert.equal(stats.max, 30);
  assert.equal(stats.median, 9.5);
});

test("mock data is reproducible from a seed", async () => {
  const first = JSON.parse(await outText("mock-data", { kind: "people", count: 5, seed: 42 }));
  const again = JSON.parse(await outText("mock-data", { kind: "people", count: 5, seed: 42 }));
  assert.deepEqual(first, again, "same seed, same data");
  assert.equal(first.length, 5);
  assert.ok(first[0].name.includes(" "));
  const ints = JSON.parse(await outText("mock-data", { kind: "ints", count: 3, seed: 7 }));
  assert.ok(ints.every((value) => Number.isInteger(value)));
});

test("CSS tools emit usable declarations and refuse bad colours", async () => {
  const gradient = await outText("css-gradient", { from: "#000", to: "#fff", angle: 45, shape: "linear" });
  assert.equal(gradient, "background-image: linear-gradient(45deg, #000, #fff);");
  const radial = await outText("css-gradient", { from: "#000", to: "#fff", shape: "radial" });
  assert.match(radial, /radial-gradient\(circle/);
  assert.match(await rejectText("css-gradient", { from: "not a colour!", to: "#fff" }), /hex, rgb/);
  const shadow = await outText("css-shadow", { x: 1, y: 2, blur: 3, spread: 4, opacity: 50 });
  assert.equal(shadow, "box-shadow: 1px 2px 3px 4px rgba(0, 0, 0, 0.127);");
  const radius = await outText("css-radius", { tl: 2, tr: 4, br: 6, bl: 8 });
  assert.equal(radius, "border-radius: 2px 4px 6px 8px;");
  const units = await outText("css-units", { value: 32, root: 16 });
  assert.ok(units.includes("rem: 2") && units.includes("%: 200%"));
});

test("placeholder and invoice generate safe markup", async () => {
  const placeholder = await outText("placeholder", { width: 200, height: 100, label: "<img>" });
  assert.ok(placeholder.includes('width="200"') && placeholder.includes("&lt;img&gt;"));
  const invoice = (await findTool("invoice").run({ from: "Me <a>", to: "You", items: "Design; 2; 250" }, context)).html;
  assert.ok(invoice.includes("Me &lt;a&gt;"), "fields are escaped");
  assert.ok(invoice.includes("500.00"), "line total");
  assert.match(await rejectText("invoice", { items: "Broken; x; y" }), /सही प्रारूप|not description/);
});

test("statistics and find-replace run through the registry", async () => {
  assert.match(await outText("statistics", { text: "2, 4, 6" }), /mean: 4/);
  assert.equal(await outText("find-replace", { text: "a1a2", find: "\\d", replace: "#", mode: "regex" }), "a#a#");
});
