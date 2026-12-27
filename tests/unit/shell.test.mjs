// Shell logic that needs no DOM: string tables, routing, recents, registry.
import test from "node:test";
import assert from "node:assert/strict";

import { en } from "../../src/strings/en.ts";
import { hi } from "../../src/strings/hi.ts";
import { t, pick, fill } from "../../src/strings/index.ts";
import { parseHash, toolHash, categoryHash, routeFile, searchTools, filterByTypes } from "../../src/ui/router.ts";
import {
  rememberTool, toggleFavorite, recentTools, favoriteTools, readPref, writePref, forgetAll,
  forgetRecents, forgetFavorites, clearAll,
} from "../../src/ui/store.ts";
import { formatBytes, memoryBudget } from "../../src/lib/files.ts";
import { tools, findTool, categories, visibleTools } from "../../src/tools/registry.ts";

const placeholders = (value) => (value.match(/\{\w+\}/g) ?? []).sort();

test("every Hindi string belongs to the English table and keeps its placeholders", () => {
  for (const [key, value] of Object.entries(hi)) {
    assert.ok(key in en, `Hindi key "${key}" is not an English key`);
    assert.equal(typeof value, "string");
    assert.deepEqual(placeholders(value), placeholders(en[key]), `placeholders differ for "${key}"`);
  }
});

test("Hindi strings contain Devanagari only, no lookalike CJK punctuation", () => {
  for (const [key, value] of Object.entries(hi)) {
    assert.ok(!/[\u3000-\u30ff\u4e00-\u9fff]/u.test(value), `CJK character in "${key}"`);
  }
});

test("t translates, fills placeholders and falls back to English", () => {
  assert.equal(t("en", "tool.run"), "Run");
  assert.equal(t("hi", "tool.run"), "चलाएँ");
  assert.equal(t("en", "tool.progress", { percent: 40 }), "40% done");
  assert.equal(t("hi", "tool.progress", { percent: 40 }), "40% पूरा");
  assert.equal(t("en", "tool.progress"), "{percent}% done");
  assert.equal(t("hi", "app.name"), en["app.name"]);
  assert.equal(pick("hi", { en: "Ready now", hi: "अभी तैयार" }), "अभी तैयार");
  assert.equal(pick("hi", { en: "Only English", hi: "" }), "Only English");
  assert.deepEqual(fill({ en: "{n} files", hi: "{n} फ़ाइलें" }, { n: 3 }), { en: "3 files", hi: "3 फ़ाइलें" });
});

test("hash routing parses and builds tool and category links", () => {
  assert.deepEqual(parseHash(""), { page: "home", category: null });
  assert.deepEqual(parseHash("#/"), { page: "home", category: null });
  assert.deepEqual(parseHash("#/settings"), { page: "settings" });
  assert.deepEqual(parseHash("#/privacy"), { page: "privacy" });
  assert.deepEqual(parseHash("#/desktop"), { page: "desktop" });
  assert.deepEqual(parseHash("#/category/pdf"), { page: "home", category: "pdf" });
  assert.deepEqual(parseHash("#/tool/json-format"), { page: "tool", id: "json-format" });
  assert.deepEqual(parseHash("#/tool/a%2Fb"), { page: "tool", id: "a/b" });
  assert.deepEqual(parseHash("#/nope/deep"), { page: "home", category: null });
  assert.equal(toolHash("json-format"), "#/tool/json-format");
  assert.equal(categoryHash(null), "#/");
  assert.equal(categoryHash("pdf"), "#/category/pdf");
  for (const tool of tools) assert.deepEqual(parseHash(toolHash(tool.id)), { page: "tool", id: tool.id });
});

test("a dropped file routes by content type first, then by name, ready tools first", () => {
  const list = [
    { id: "crop", status: "planned", accepts: ["png", "jpg"] },
    { id: "convert", status: "ready", accepts: ["jpg", "png", "webp"] },
    { id: "video", status: "desktop", accepts: ["mp4"] },
  ];
  assert.equal(routeFile(list, { ext: "png", name: "photo.jpg" })?.id, "convert");
  assert.equal(routeFile(list, { ext: null, name: "clip.mp4" })?.id, "video");
  assert.equal(routeFile(list, { ext: "zip", name: "notes.txt" }), undefined);
  assert.equal(routeFile(list, { ext: null, name: "noextension" }), undefined);
  // The bytes win when the name claims a different type.
  assert.equal(routeFile(list, { ext: "png", name: "fake.mp4" })?.id, "convert");
});

test("search ranks name matches first and understands Hindi names", () => {
  assert.equal(searchTools(tools, "pdf merge", "en")[0]?.id, "pdf-merge");
  assert.ok(searchTools(tools, "वीडियो", "hi").some((tool) => tool.id === "video-convert-browser"));
  assert.ok(searchTools(tools, "zip", "en").some((tool) => tool.id === "zip-7z"));
  assert.deepEqual(searchTools(tools, "   ", "en"), []);
  assert.deepEqual(searchTools(tools, "pdf nothingmatches", "en"), []);
});

test("filterByTypes matches accepts, input and output; the dot is optional", () => {
  assert.ok(filterByTypes(tools, "png").some((tool) => tool.id === "image-crop"));
  assert.deepEqual(filterByTypes(tools, ".png"), filterByTypes(tools, "png"));
  assert.ok(filterByTypes(tools, "json").some((tool) => tool.id === "json-format"));
  // Several types behave as "any of them", never as an intersection.
  assert.ok(filterByTypes(tools, "png json").length >= filterByTypes(tools, "png").length);
  assert.deepEqual(filterByTypes(tools, "   "), tools);
  assert.deepEqual(filterByTypes(tools, "zzz"), []);
});

function fakeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => void map.set(key, String(value)),
    removeItem: (key) => void map.delete(key),
  };
}

/** A store that can enumerate its keys, like window.localStorage. */
function fakeDomStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => void map.set(key, String(value)),
    removeItem: (key) => void map.delete(key),
    key: (index) => [...map.keys()][index] ?? null,
    get length() { return map.size; },
  };
}

test("recents and favorites persist, dedupe and survive broken storage", () => {
  const store = fakeStorage();
  rememberTool(store, "a");
  rememberTool(store, "b");
  rememberTool(store, "a");
  assert.deepEqual(recentTools(store), ["a", "b"]);
  for (let index = 0; index < 10; index += 1) rememberTool(store, `tool-${index}`, 3);
  assert.deepEqual(recentTools(store), ["tool-9", "tool-8", "tool-7"]);
  assert.deepEqual(toggleFavorite(store, "a"), ["a"]);
  assert.deepEqual(toggleFavorite(store, "b"), ["a", "b"]);
  assert.deepEqual(toggleFavorite(store, "a"), ["b"]);
  assert.deepEqual(favoriteTools(store), ["b"]);
  writePref(store, "lang", "hi");
  assert.equal(readPref(store, "lang"), "hi");
  forgetAll(store);
  assert.deepEqual(recentTools(store), []);
  assert.equal(readPref(store, "lang"), "hi");
  const broken = fakeStorage({ "local-tools.recent": "{not json", "local-tools.favorites": '[1,"ok",null]' });
  assert.deepEqual(recentTools(broken), []);
  assert.deepEqual(favoriteTools(broken), ["ok"]);
  assert.deepEqual(rememberTool(null, "x"), ["x"]);
});

test("forgetRecents and forgetFavorites clear one list each", () => {
  const store = fakeStorage({ "local-tools.recent": '["a"]', "local-tools.favorites": '["b"]', "local-tools.pref.lang": "hi" });
  forgetRecents(store);
  assert.deepEqual(recentTools(store), []);
  assert.deepEqual(favoriteTools(store), ["b"]);
  assert.equal(readPref(store, "lang"), "hi");
  forgetFavorites(store);
  assert.deepEqual(favoriteTools(store), []);
  assert.equal(readPref(store, "lang"), "hi");
});

test("clearAll wipes every local-tools key and nothing else", () => {
  const enumerated = fakeDomStorage({
    "local-tools.recent": '["a"]',
    "local-tools.favorites": '["b"]',
    "local-tools.pref.lang": "hi",
    "local-tools.pref.theme": "dark",
    "unrelated": "keep",
  });
  clearAll(enumerated);
  assert.equal(enumerated.getItem("local-tools.recent"), null);
  assert.equal(enumerated.getItem("local-tools.favorites"), null);
  assert.equal(enumerated.getItem("local-tools.pref.lang"), null);
  assert.equal(enumerated.getItem("local-tools.pref.theme"), null);
  assert.equal(enumerated.getItem("unrelated"), "keep");

  // Stores without enumeration fall back to the keys this app writes.
  const plain = fakeStorage({ "local-tools.recent": '["a"]', "local-tools.pref.network": "on", "other": "keep" });
  clearAll(plain);
  assert.equal(plain.getItem("local-tools.recent"), null);
  assert.equal(plain.getItem("local-tools.pref.network"), null);
  assert.equal(plain.getItem("other"), "keep");
  assert.equal(clearAll(null), undefined);
});

test("the registry is consistent and honest about what runs", () => {
  const ids = new Set();
  for (const tool of tools) {
    assert.ok(/^[a-z0-9-]+$/.test(tool.id), `id "${tool.id}" is not URL-safe`);
    assert.ok(!ids.has(tool.id), `duplicate id "${tool.id}"`);
    ids.add(tool.id);
    assert.ok(categories.includes(tool.category), `"${tool.id}" has an unknown category`);
    assert.ok(tool.name.en && tool.name.hi && tool.summary.en && tool.summary.hi, `"${tool.id}" is missing text`);
    assert.ok(tool.input.every((ext) => /^[a-z0-9-]+$/.test(ext)), `"${tool.id}" has a bad input extension`);
    if (tool.status === "ready" || tool.status.startsWith("gated:")) {
      assert.equal(typeof tool.run, "function", `"${tool.id}" is ready or gated but has no run function`);
      assert.ok(Array.isArray(tool.fields), `"${tool.id}" is ready or gated but has no fields`);
      assert.equal(tool.runsIn, "browser");
      if (tool.status.startsWith("gated:")) {
        assert.ok(tool.status.length > 6, `"${tool.id}" is gated but names no reason`);
      }
    } else {
      assert.equal(tool.run, undefined, `"${tool.id}" is not ready but has a run function`);
    }
    if (tool.status === "desktop") assert.equal(tool.runsIn, "desktop");
    if (tool.status.startsWith("needs:")) assert.ok(tool.status.length > 6, `"${tool.id}" names no package`);
  }
  assert.ok(tools.length > 100);
  assert.ok(tools.some((tool) => tool.status === "ready"), "no tool is ready");
  // Gated rows are a deliberate state for unverified conditions; there may be
  // none. Any that exist must carry their run function.
  assert.ok(!tools.some((tool) => tool.status.startsWith("gated:") && tool.run === undefined),
    "gated tools must carry their run function");
  const firstNotReady = tools.findIndex((tool) => tool.status !== "ready");
  assert.ok(tools.slice(firstNotReady).every((tool) => tool.status !== "ready"), "ready tools must come first");
});

test("network tools are hidden until the user allows them", () => {
  const network = tools.filter((tool) => tool.network);
  assert.ok(network.length > 0);
  assert.ok(network.every((tool) => tool.status !== "ready"));
  assert.deepEqual(visibleTools(tools, false), tools.filter((tool) => !tool.network));
  assert.equal(visibleTools(tools, true), tools);
  assert.equal(findTool("pdf-compress")?.engine, "qpdf");
  assert.equal(findTool("pdf-merge")?.status, "ready");
  assert.equal(findTool("no-such-tool"), undefined);
});

test("sizes are readable and the memory budget is conservative", () => {
  assert.equal(formatBytes(0), "0 B");
  assert.equal(formatBytes(1), "1 B");
  assert.equal(formatBytes(1536), "1.5 KB");
  assert.equal(formatBytes(5 * 1024 ** 2), "5.0 MB");
  assert.equal(formatBytes(250 * 1024 ** 3), "250 GB");
  assert.equal(memoryBudget(undefined), 1024 ** 3);
  assert.equal(memoryBudget(0.5), 1024 ** 3);
  assert.equal(memoryBudget(8), 2 * 1024 ** 3);
  assert.equal(memoryBudget(16), 4 * 1024 ** 3);
});
