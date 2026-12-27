// Regression tests for the security layer: sanitizers, archive caps, content
// sniffing, and the worker deadline. Run with: node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { escapeHtml, safeUrl, sanitizeSvg, sanitizeHtmlFragment, safeFileName } from "../../src/lib/sanitize.ts";
import { ARCHIVE_LIMITS, checkArchiveEntry, safeEntryName, mergePlain, jsonSafeParse } from "../../src/lib/caps.ts";
import { sniff } from "../../src/lib/sniff.ts";
import { DeadlineError, MAX_LIMIT_MS, startDeadline, checkDeadline } from "../../src/workers/limit.ts";

test("escapeHtml escapes markup characters", () => {
  assert.equal(escapeHtml(`<img src=x onerror="alert(1)">`), "&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
  assert.equal(escapeHtml("a & b 'c'"), "a &amp; b &#39;c&#39;");
});

test("safeUrl rejects script URLs and keeps normal ones", () => {
  assert.equal(safeUrl("javascript:alert(1)"), null);
  assert.equal(safeUrl("JAVASCRIPT:alert(1)"), null);
  assert.equal(safeUrl("data:text/html,<script>alert(1)</script>"), null);
  assert.equal(safeUrl("vbscript:x"), null);
  assert.equal(safeUrl("file:///C:/Windows"), null);
  assert.equal(safeUrl("https://example.com/x?a=1&b=2"), "https://example.com/x?a=1&b=2");
  assert.equal(safeUrl("mailto:someone@example.com"), "mailto:someone@example.com");
  assert.equal(safeUrl("/relative/path"), "/relative/path");
  assert.equal(safeUrl("#anchor"), "#anchor");
});

test("sanitizeSvg strips scripts, handlers, comments and external references", () => {
  const dirty = [
    "<svg xmlns='http://www.w3.org/2000/svg'>",
    "<!-- comment -->",
    "<script>alert(1)</script>",
    "<rect onload='alert(1)' onerror=alert(2) OnClick=\"alert(3)\" width='10'/>",
    "<a xlink:href='javascript:alert(4)'>x</a>",
    "<image href='https://evil.example/x.png'/>",
    "<image href='#local'/>",
    "<foreignObject><body onload='x()'/></foreignObject>",
    "</svg>",
  ].join("");
  const clean = sanitizeSvg(dirty);
  assert.ok(!clean.includes("script"), "script tag must go");
  assert.ok(!clean.includes("alert(1)"), "script body must go");
  assert.ok(!clean.includes("onload"), "onload must go");
  assert.ok(!clean.includes("onerror"), "onerror must go");
  assert.ok(!clean.includes("OnClick"), "OnClick must go");
  assert.ok(!clean.includes("javascript:"), "javascript: href must go");
  assert.ok(!clean.includes("evil.example"), "external href must go");
  assert.ok(!clean.includes("<!--"), "comments must go");
  assert.ok(clean.includes("href='#local'"), "internal fragment stays");
  assert.ok(clean.includes("<rect"), "shapes stay");
});

test("sanitizeSvg drops doctype and entity declarations", () => {
  const clean = sanitizeSvg("<!DOCTYPE svg [<!ENTITY xxe SYSTEM 'file:///C:/secrets'>]><svg><text>&xxe;</text></svg>");
  assert.ok(!clean.includes("ENTITY"));
  assert.ok(!clean.includes("DOCTYPE"));
});

test("sanitizeHtmlFragment allows only known tags and safe attributes", () => {
  const dirty = `<p class="x" onclick="evil()">hi</p><script>alert(1)</script><a href="javascript:bad()">l</a>` +
    `<a href="https://ok.example">ok</a><img src=x onerror=alert(1)><iframe src="https://x"></iframe>`;
  const clean = sanitizeHtmlFragment(dirty);
  assert.ok(!clean.includes("script"));
  assert.ok(!clean.includes("iframe"));
  assert.ok(!clean.includes("onclick"));
  assert.ok(!clean.includes("onerror"));
  assert.ok(!clean.includes("javascript:"));
  assert.ok(clean.includes('<p class="x">hi</p>'));
  assert.ok(clean.includes('<a href="https://ok.example/">ok</a>'));
  assert.ok(clean.includes("<img>"));
});

test("safeFileName flattens paths, blocks reserved names and control chars", () => {
  assert.equal(safeFileName("../../etc/passwd"), "passwd");
  assert.equal(safeFileName("C:\\Users\\evil\\x.txt"), "x.txt");
  assert.equal(safeFileName("CON.txt"), "_CON.txt");
  assert.equal(safeFileName("nul"), "_nul");
  assert.equal(safeFileName("a\u0000b.txt"), "ab.txt");
  assert.equal(safeFileName(".."), "file");
  assert.equal(safeFileName(""), "file");
  assert.equal(safeFileName("", "out"), "out");
});

const entry = (over = {}) => ({
  name: "docs/readme.txt", size: 100, compressedSize: 50, symlink: false, ...over,
});

test("checkArchiveEntry blocks traversal, symlinks and bombs", () => {
  assert.equal(checkArchiveEntry(entry()).ok, true);
  assert.deepEqual(checkArchiveEntry(entry({ name: "../escape.txt" })), { ok: false, reason: "traversal" });
  assert.deepEqual(checkArchiveEntry(entry({ name: "/abs.txt" })), { ok: false, reason: "traversal" });
  assert.deepEqual(checkArchiveEntry(entry({ name: "C:/abs.txt" })), { ok: false, reason: "traversal" });
  assert.deepEqual(checkArchiveEntry(entry({ name: "a/../../b" })), { ok: false, reason: "traversal" });
  assert.deepEqual(checkArchiveEntry(entry({ symlink: true })), { ok: false, reason: "symlink" });
  assert.deepEqual(checkArchiveEntry(entry({ size: ARCHIVE_LIMITS.maxEntryBytes + 1 })),
    { ok: false, reason: "entry-size" });
  assert.deepEqual(
    checkArchiveEntry(entry(), ARCHIVE_LIMITS.maxEntries, 0),
    { ok: false, reason: "entry-count" },
  );
  assert.deepEqual(
    checkArchiveEntry(entry({ size: 100 }), 0, ARCHIVE_LIMITS.maxTotalBytes - 50),
    { ok: false, reason: "total-size" },
  );
  // Exactly 200:1 is at the limit and allowed; beyond it is a bomb.
  assert.equal(checkArchiveEntry(entry({ size: 20_000, compressedSize: 100 })).ok, true);
  assert.deepEqual(
    checkArchiveEntry(entry({ size: 25_000, compressedSize: 100 })),
    { ok: false, reason: "ratio" },
  );
});

test("safeEntryName rejects absolute and traversal paths", () => {
  assert.equal(safeEntryName("../x"), false);
  assert.equal(safeEntryName("a/../b"), false);
  assert.equal(safeEntryName("\\\\server\\share"), false);
  assert.equal(safeEntryName("dir/"), false);
  assert.equal(safeEntryName("folder/file.txt"), true);
});

test("mergePlain ignores prototype pollution keys", () => {
  const target = {};
  const merged = mergePlain(target, JSON.parse('{"a":1,"__proto__":{"polluted":true},"constructor":{},"nested":{"b":2}}'));
  assert.equal(merged.a, 1);
  assert.equal(merged.nested.b, 2);
  assert.equal({}.polluted, undefined);
  assert.equal(target.polluted, undefined);
});

test("jsonSafeParse freezes the parsed tree", () => {
  const parsed = jsonSafeParse('{"a":{"b":[1,2]}}');
  assert.deepEqual(parsed, { a: { b: [1, 2] } });
  assert.equal(Object.isFrozen(parsed), true);
  assert.equal(Object.isFrozen(parsed.a), true);
  assert.throws(() => jsonSafeParse("{nope"));
});

const bytes = (...list) => Uint8Array.from(list);

test("sniff detects types from magic bytes, not extensions", () => {
  assert.deepEqual(sniff(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2)), { mime: "image/png", ext: "png" });
  assert.deepEqual(sniff(bytes(0xff, 0xd8, 0xff, 0xe0)), { mime: "image/jpeg", ext: "jpg" });
  assert.deepEqual(sniff(bytes(0x25, 0x50, 0x44, 0x46, 0x2d, 0x31)), { mime: "application/pdf", ext: "pdf" });
  assert.deepEqual(sniff(bytes(0x50, 0x4b, 0x03, 0x04, 9)), { mime: "application/zip", ext: "zip" });
  const webp = bytes(0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50);
  assert.deepEqual(sniff(webp), { mime: "image/webp", ext: "webp" });
  const mp4 = bytes(0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d);
  assert.deepEqual(sniff(mp4), { mime: "video/mp4", ext: "mp4" });
  const wav = bytes(0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x41, 0x56, 0x45);
  assert.deepEqual(sniff(wav), { mime: "audio/wav", ext: "wav" });
  assert.equal(sniff(bytes(1, 2, 3, 4)), null);
});

test("worker deadline clamps the limit and throws when passed", () => {
  const now = 1_000_000;
  assert.equal(startDeadline(0, now), now + 1);
  assert.equal(startDeadline(MAX_LIMIT_MS * 10, now), now + MAX_LIMIT_MS);
  checkDeadline(now + 100, now); // in the future: no throw
  assert.throws(() => checkDeadline(now, now + 1), DeadlineError);
});

// The service worker is plain browser JS, so the suite checks it statically:
// same-origin guard present, relative-only precache list, no remote URLs.
const SW = readFileSync(fileURLToPath(new URL("../../brand/sw.js", import.meta.url)), "utf8");

test("service worker is same-origin only", () => {
  const guard = SW.indexOf('new URL(request.url).origin !== self.location.origin');
  assert.ok(guard !== -1, "fetch handler must carry the cross-origin guard");
  const respond = SW.indexOf("respondWith");
  assert.ok(respond > guard, "the guard must run before any respondWith");
  // Precache list: every literal in addAll([...]) is a relative reference.
  const list = /cache\.addAll\(\[([^\]]*)\]\)/.exec(SW)?.[1] ?? "";
  const entries = [...list.matchAll(/"([^"]+)"/g)].map((match) => match[1]);
  assert.ok(entries.length >= 4, "precache list should pin the shell assets");
  for (const entry of entries) {
    assert.ok(entry.startsWith("./"), `precache entry must be relative: ${entry}`);
  }
  assert.ok(!/https?:\/\//.test(SW), "service worker must not reference remote URLs");
});

test("sanitizeSvg keeps relative local image hrefs but drops every scheme, even obfuscated", async () => {
  const { sanitizeSvg } = await import("../../src/lib/sanitize.ts");
  const kept = sanitizeSvg('<svg><image href="photo.png"/><use href="#shape"/></svg>');
  assert.ok(kept.includes('href="photo.png"'), "local image link survives");
  assert.ok(kept.includes('href="#shape"'), "internal fragment survives");
  for (const dirty of [
    '<a href="https://evil.example/x">y</a>',
    "<a href='jav&#x09;ascript:alert(6)'>y</a>",
    '<a xlink:href="&#106;avascript:alert(5)">x</a>',
    '<a href="data:text/html,<script>alert(1)</script>">z</a>',
  ]) {
    const out = sanitizeSvg(dirty);
    assert.ok(!/href\s*=\s*["'][^"']/i.test(out.replace(/href="#[^"]*"/g, "")), `scheme dropped: ${dirty}`);
    assert.ok(!out.includes("alert("), `no payload: ${dirty}`);
  }
});

test("svg-clean rejects an HTML page and non-SVG text with readable messages", async () => {
  const { findTool } = await import("../../src/tools/registry.ts");
  const context = { signal: new AbortController().signal, progress: () => {}, lang: "en" };
  // ToolError carries its text in .text.en (message is set but assert.rejects
  // matches err.message only, which equals the en string here — match the
  // text property explicitly to stay robust).
  const runRejects = (text, expected) =>
    assert.rejects(
      async () => {
        try {
          await findTool("svg-clean").run({ text }, context);
        } catch (error) {
          if (error.text?.en) error.message = error.text.en;
          throw error;
        }
      },
      expected,
    );
  await runRejects("<!doctype html><html><body><p>hi</p></body></html>", /HTML page/);
  await runRejects("just some words", /<svg> tag/);
});
