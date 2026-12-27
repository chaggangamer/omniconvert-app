// Tests for the data batch: JSON, CSV, YAML, types, JWT, Markdown and diff.
import test from "node:test";
import assert from "node:assert/strict";

import { decodeBase64, encodeBase64 } from "../../src/lib/base.ts";
import { DIFF_LIMIT, diffLines, formatDiff } from "../../src/lib/diff.ts";
import {
  csvToJson, decodeJwt, formatJson, jsonToCsv, jsonToTypes, jsonToYaml, parseJson,
} from "../../src/lib/json.ts";
import { markdownToHtml } from "../../src/lib/markdown.ts";
import { findTool } from "../../src/tools/registry.ts";

const context = { signal: new AbortController().signal, progress: () => {}, lang: "en" };
const run = async (id, values) => await findTool(id).run(values, context);
const failure = (fn) => {
  try {
    fn();
    return null;
  } catch (error) {
    return error.text ? error.text.en : error.message;
  }
};

test("formatJson pretty-prints, minifies, sorts keys and reports bad input", () => {
  assert.equal(formatJson('{"b":1,"a":2}', 2, false, false), '{\n  "b": 1,\n  "a": 2\n}\n');
  assert.equal(formatJson('{"b":1,"a":2}', 2, true, false), '{\n  "a": 2,\n  "b": 1\n}\n');
  assert.equal(formatJson('{"b":[2,1]}', 2, true, true), '{"b":[2,1]}');
  assert.match(failure(() => formatJson("{nope", 2, false, false)), /Not valid JSON/);
});

test("JSON to CSV merges columns and quotes what needs quoting", () => {
  const csv = jsonToCsv([
    { name: "Ada", note: "said \"hi\", twice" },
    { name: "Bob", extra: { nested: true } },
  ], ",");
  assert.equal(csv, 'name,note,extra\r\nAda,"said ""hi"", twice",\r\nBob,,"{""nested"":true}"\r\n');
  assert.match(failure(() => jsonToCsv({ a: 1 }, ",")), /array of objects/);
});

test("CSV to JSON handles quotes, embedded newlines and delimiters", () => {
  const rows = csvToJson('name,note\n"Ada","line one\nline two"\n"Bo""b",x', ",", true);
  assert.deepEqual(rows, [
    { name: "Ada", note: "line one\nline two" },
    { name: 'Bo"b', note: "x" },
  ]);
  const semicolon = csvToJson("a;b\n1;2", ";", true);
  assert.deepEqual(semicolon, [{ a: "1", b: "2" }]);
  assert.deepEqual(csvToJson("1,2", ",", false), [["1", "2"]]);
  assert.deepEqual(csvToJson("", ",", true), []);
});

test("YAML output is block style and quotes lookalike scalars", () => {
  const yaml = jsonToYaml({
    name: "Ada", year: 1815, ok: true, missing: null,
    tags: ["math", "1815"], empty: {}, list: [], nested: { deep: "a: b" },
  });
  assert.equal(yaml, [
    "name: Ada",
    "year: 1815",
    "ok: true",
    "missing: null",
    "tags:",
    "  - math",
    '  - "1815"',
    "empty: {}",
    "list: []",
    "nested:",
    '  deep: "a: b"',
    "",
  ].join("\n"));
});

test("TypeScript types come out with deduplicated interfaces", () => {
  const single = jsonToTypes({ user: { name: "Ada", tags: ["math"] } });
  // Interfaces appear referenced-first, which TypeScript accepts.
  assert.equal(single, "interface User {\n  name: string;\n  tags: string[];\n}\n\ninterface Root {\n  user: User;\n}\n");
  const repeated = jsonToTypes([{ a: 1 }, { a: 2 }]);
  assert.ok(repeated.startsWith("export type Root = Root[];\n\ninterface Root {\n  a: number;\n}"));
  assert.equal(repeated.match(/interface /g).length, 1, "identical shapes share one interface");
  assert.equal(jsonToTypes("plain", "Root"), "export type Root = string;\n");
});

test("JWT decoding reads the parts and refuses broken ones", () => {
  const token = [
    encodeBase64(JSON.stringify({ alg: "HS256", typ: "JWT" }), true),
    encodeBase64(JSON.stringify({ sub: "123" }), true),
    "signature",
  ].join(".");
  const decoded = decodeJwt(token);
  assert.deepEqual(decoded.header, { alg: "HS256", typ: "JWT" });
  assert.deepEqual(decoded.payload, { sub: "123" });
  assert.equal(decoded.signature, "signature");
  assert.match(failure(() => decodeJwt("one.two")), /three dot-separated/);
  assert.match(failure(() => decodeJwt("a.***.c")), /not valid/);
});

test("Markdown escapes everything and only emits known tags", () => {
  const html = markdownToHtml("# Title\n\nHello **world** `code` *em* ~~gone~~");
  assert.equal(html, "<h1>Title</h1>\n<p>Hello <strong>world</strong> <code>code</code> <em>em</em> <del>gone</del></p>");
  assert.ok(markdownToHtml("[a](https://x.test)").includes('<a href="https://x.test/">a</a>'));
  const injected = markdownToHtml("[b](javascript:alert(1)) <script>alert(2)</script>");
  assert.ok(!injected.includes("<a "), "javascript: links stay plain text");
  assert.ok(injected.includes("&lt;script&gt;"));
  const fenced = markdownToHtml("```\n<b>&</b>\n```");
  assert.ok(fenced.includes("&lt;b&gt;&amp;&lt;/b&gt;"));
  assert.ok(markdownToHtml("- one\n- two").includes("<ul><li>one</li><li>two</li></ul>"));
  assert.ok(markdownToHtml("1. one\n2. two").includes("<ol>"));
  assert.ok(markdownToHtml("> quoted").includes("<blockquote>"));
  assert.ok(markdownToHtml("---").includes("<hr>"));
});

test("diff marks added, removed and unchanged lines, with a size cap", () => {
  const result = diffLines("a\nb\nc", "a\nc\nc");
  assert.deepEqual(result.lines.map((line) => `${line.type}:${line.text}`),
    ["same:a", "del:b", "same:c", "add:c"]);
  assert.equal(formatDiff(result), "  a\n- b\n  c\n+ c");
  const big = Array.from({ length: DIFF_LIMIT + 1 }, () => "x").join("\n");
  assert.ok(diffLines(big, "a").truncated);
  assert.match(formatDiff(diffLines(big, "a")), /Split the input/);
});

test("data tool run functions are wired to the library", async () => {
  const formatted = await run("json-format", { text: '{"b":1,"a":2}', mode: "pretty", indent: "2", sort: true });
  assert.equal(formatted.text, '{\n  "a": 2,\n  "b": 1\n}\n');
  const preview = await run("markdown-preview", { text: "**hi**" });
  assert.equal(preview.kind, "html");
  assert.equal(preview.html, "<p><strong>hi</strong></p>");
  const diff = await run("diff", { left: "a", right: "b" });
  assert.equal(diff.text, "- a\n+ b");
  assert.equal(parseJson('{"a":1}').a, 1);
  assert.equal(decodeBase64(encodeBase64("ok")), "ok");
});

// The async helper returns the whole Output; take .text where the string matters.
const outText = async (id, values) => (await run(id, values)).text;
const rejectText = async (id, values) => {
  try {
    await run(id, values);
    return null;
  } catch (error) {
    return error.text ? error.text.en : error.message;
  }
};

test("YAML round-trips through format and JSON, refusing broken input", async () => {
  assert.equal(await outText("yaml-format", { text: "name: Ada\ntags: [math]", mode: "pretty" }), "name: Ada\ntags:\n  - math\n");
  assert.equal(await outText("yaml-format", { text: "name: Ada\ntags: [math]", mode: "minify" }), "name: Ada\ntags:\n - math\n");
  assert.deepEqual(JSON.parse(await outText("yaml-json", { text: "name: Ada\nyear: 1815" })), { name: "Ada", year: 1815 });
  assert.match(String(await rejectText("yaml-format", { text: "a: [unclosed" })), /Not valid YAML/);
});

test("TOML round-trips and reports its errors", async () => {
  assert.equal(await outText("toml-format", { text: 'name = "Ada"\nyear = 1815' }), 'name = "Ada"\nyear = 1815\n');
  assert.deepEqual(JSON.parse(await outText("toml-json", { text: 'name = "Ada"' })), { name: "Ada" });
  assert.match(String(await rejectText("toml-format", { text: "name = " })), /Not valid TOML/);
});

test("JSON Schema validation quotes the failing path", async () => {
  const schema = '{"type":"object","required":["id"],"properties":{"id":{"type":"number"}}}';
  assert.equal(await outText("json-schema", { schema, data: '{"id": 1}' }), "Valid.");
  const bad = await outText("json-schema", { schema, data: '{"id": "x"}' });
  assert.ok(bad.startsWith("Invalid.") && bad.includes("/id"), bad);
  await assert.rejects(run("json-schema", { schema: '{"type": "banana"}', data: "{}" }), /schema itself/);
  await assert.rejects(run("json-schema", { schema: "{nope", data: "{}" }), /must be valid JSON/);
});

test("the cron reader lists five deterministic runs", async () => {
  const text = await outText("cron", { expression: "*/5 * * * *" });
  const lines = text.split("\n").slice(1);
  assert.equal(lines.length, 5);
  assert.equal(lines[0], "2026-01-01T00:05:00.000Z");
  assert.equal(new Date(lines[4]).getMinutes() % 5, 0);
  assert.match(String(await rejectText("cron", { expression: "not a cron" })), /not a valid cron/i);
});


test('json-toml writes TOML text and refuses broken JSON', async () => {
  assert.equal(await outText('json-toml', { text: '{"name":"Ada","year":1815}' }), 'name = "Ada"\nyear = 1815\n');
  assert.match(String(await rejectText('json-toml', { text: '{nope' })), /Not valid JSON/);
});

test("the json-schema subset validator covers the supported keywords", async () => {
  const { validateSchemaSubset } = await import("../../src/lib/json-schema.ts");
  const lines = (schema, value) => validateSchemaSubset(schema, value);
  // type, including the integer flavour and unions
  assert.deepEqual(lines({ type: "integer" }, 2), []);
  assert.deepEqual(lines({ type: "integer" }, 2.5), ["/ must be an integer"]);
  assert.deepEqual(lines({ type: ["string", "null"] }, null), []);
  assert.deepEqual(lines({ type: ["string", "null"] }, 3), ["/ must be one of string, null"]);
  // required + properties, with nested paths
  assert.deepEqual(lines({ required: ["id"] }, {}), ['/ missing required property "id"']);
  assert.deepEqual(lines({ properties: { n: { type: "number" } } }, { n: "x" }), ["/n must be a number"]);
  // enum
  assert.deepEqual(lines({ enum: ["a", 1] }, "a"), []);
  assert.deepEqual(lines({ enum: ["a", 1] }, "b"), ["/ must be one of: \"a\", 1"]);
  // numeric bounds and string bounds
  assert.deepEqual(lines({ minimum: 1, maximum: 3 }, 3), []);
  assert.deepEqual(lines({ minimum: 1 }, 0), ["/ must be at least 1"]);
  assert.deepEqual(lines({ maximum: 3 }, 4), ["/ must be at most 3"]);
  assert.deepEqual(lines({ minLength: 2 }, "ab"), []);
  assert.deepEqual(lines({ minLength: 2 }, "a"), ["/ must be at least 2 characters"]);
  assert.deepEqual(lines({ maxLength: 2 }, "abc"), ["/ must be at most 2 characters"]);
  assert.deepEqual(lines({ pattern: "^a+$" }, "aaa"), []);
  assert.deepEqual(lines({ pattern: "^a+$" }, "ab"), ["/ must match ^a+$"]);
  // items: single schema, tuple form, and nested paths
  assert.deepEqual(lines({ items: { type: "number" } }, [1, 2]), []);
  assert.deepEqual(lines({ items: { type: "number" } }, [1, "x"]), ["/1 must be a number"]);
  assert.deepEqual(lines({ items: [{ type: "number" }] }, [1]), []);
  assert.deepEqual(lines({ items: [{ type: "number" }] }, ["x"]), ["/0 must be a number"]);
  // additionalProperties: false and schema form
  assert.deepEqual(lines({ properties: { a: {} }, additionalProperties: false }, { a: 1, b: 2 }),
    ['/ unexpected property "b"']);
  assert.deepEqual(lines({ additionalProperties: { type: "string" } }, { b: 2 }), ["/b must be a string"]);
  // boolean schemas and annotation-only keywords
  assert.deepEqual(lines(true, { anything: [] }), []);
  assert.deepEqual(lines(false, 1), ["/ is not allowed here"]);
  assert.deepEqual(lines({ title: "x", description: "y", type: "string" }, "s"), []);
});

test("json-schema reports unsupported keywords instead of pretending", async () => {
  await assert.rejects(
    run("json-schema", { schema: '{"type":"object","properties":{"n":{"multipleOf":2}}}', data: '{"n":4}' }),
    /multipleOf.*not supported/i,
  );
  await assert.rejects(
    run("json-schema", { schema: '{"format":"email"}', data: '"a"' }),
    /format.*not supported/i,
  );
  await assert.rejects(
    run("json-schema", { schema: '{"type": "banana"}', data: "{}" }),
    /schema itself/,
  );
  // The good path still validates and quotes the failing path.
  const schema = '{"type":"object","required":["id"],"properties":{"id":{"type":"number"}}}';
  assert.equal(await outText("json-schema", { schema, data: '{"id": 1}' }), "Valid.");
  const bad = await outText("json-schema", { schema, data: '{"id": "x"}' });
  assert.ok(bad.startsWith("Invalid.") && bad.includes("/id"), bad);
});
