// Tests for the developer extras: QR, SQL, beautify, minify, bcrypt.
import test from "node:test";
import assert from "node:assert/strict";

import bcrypt from "bcryptjs";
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

test("the QR tool emits an SVG document with the encoded text", async () => {
  const svg = await outText("qr-code", { text: "https://example.com/pay?x=1", size: 128 });
  assert.ok(svg.startsWith("<?xml") || svg.includes("<svg"));
  assert.ok(svg.includes("viewBox"), "the SVG scales");
});

test("SQL formatting indents keywords and honours the dialect", async () => {
  const sql = await outText("sql-format", { text: "select id,name from users where id=1", language: "sql" });
  assert.ok(/select\b/i.test(sql) && sql.includes("\n"), "multi-line output");
  assert.match(await rejectText("sql-format", { text: "}}}", language: "sql" }), /did not parse/);
});

test("code beautify indents without executing anything", async () => {
  const js = await outText("code-beautify", { text: "const a=1;function f(){return a}", mode: "js" });
  assert.ok(js.includes("\n") && js.includes("  "), "indented");
  const css = await outText("code-beautify", { text: "body{color:red}", mode: "css" });
  assert.ok(css.includes("body {"), "css braces spaced");
});

test("terser minifies with mangle and reports its own errors", async () => {
  const min = await outText("js-minify", { text: "const greeting = 'hello';" });
  assert.equal(min, 'const greeting="hello";');
  assert.match(await rejectText("js-minify", { text: "const =" }), /Minifying failed/);
});

test("bcrypt hashes and verifies both ways", async () => {
  const hash = await outText("bcrypt", { text: "correct horse", mode: "hash", cost: 4 });
  assert.ok(hash.startsWith("$2"), "bcrypt hash shape");
  assert.equal(await outText("bcrypt", { text: "correct horse", mode: "verify", hash }), "Match.");
  assert.equal(await outText("bcrypt", { text: "wrong", mode: "verify", hash }), "Not a match.");
  assert.match(await rejectText("bcrypt", { text: "", mode: "hash", cost: 10 }), /Enter the password/);
  assert.equal(bcrypt.compareSync("correct horse", hash), true, "the hash is a real bcrypt hash");
});

test("html beautify indents markup from the textarea or a chosen file", async () => {
  const pretty = await outText("html-format", { text: "<html><body><p>x</p></body></html>", indent: 2 });
  assert.ok(pretty.includes("\n"), "multi-line output");
  assert.match(pretty, /^\s+<p>x<\/p>$/m, "children are indented");
  const file = new File(["<html><body><p>y</p></body></html>"], "page.html", { type: "text/html" });
  const fromFile = await outText("html-format", { file });
  assert.ok(fromFile.includes("<p>y</p>"), "file input is read");
  assert.match(await rejectText("html-format", { text: "   " }), /Paste HTML/);
});

test("xml-format indents and reports malformed XML", async () => {
  const pretty = await outText("xml-format", {
    text: '<?xml version="1.0"?><root a="1"><!--note--><item>one</item><item><sub/></item></root>',
    indent: 2,
  });
  assert.equal(pretty,
    '<?xml version="1.0"?>\n<root a="1">\n  <!--note-->\n  <item>one</item>\n  <item>\n    <sub/>\n  </item>\n</root>\n');
  assert.match(await rejectText("xml-format", { text: "<a><b></a>" }), /is closed by/);
  assert.match(await rejectText("xml-format", { text: "<a" }), /not well-formed/);
  assert.match(await rejectText("xml-format", { text: "just text" }), /not well-formed/);
});

test("xml-json maps elements, attributes, arrays and text", async () => {
  const out = await outText("xml-json", {
    text: '<root id="7"><name>Ada</name><tag>a</tag><tag>b</tag><empty/><meta note="x">t</meta></root>',
  });
  assert.deepEqual(JSON.parse(out), {
    root: {
      "@id": "7",
      name: "Ada",
      tag: ["a", "b"],
      empty: "",
      meta: { "@note": "x", "#text": "t" },
    },
  });
  assert.match(await rejectText("xml-json", { text: "<a><b></a>" }), /is closed by/);
});

test("css-format beautifies and minifies stylesheets", async () => {
  const pretty = await outText("css-format", {
    text: "body{color:red;margin:0}/*note*/@media screen{.a{b:c}}",
    mode: "pretty", comments: true, indent: 2,
  });
  assert.equal(pretty,
    "body {\n  color: red;\n  margin: 0;\n}\n/*note*/\n@media screen {\n  .a {\n    b: c;\n  }\n}\n");
  const min = await outText("css-format", {
    text: "body { color : red ; margin: 0 } /* x */ .a { b : c }", mode: "minify",
  });
  assert.equal(min, "body{color:red;margin:0}.a{b:c}");
  const kept = await outText("css-format", { text: "a{b:c}/*x*/", mode: "minify", comments: true });
  assert.equal(kept, "a{b:c}/*x*/");
  const strings = await outText("css-format", { text: 'a{content:"x;y"}', mode: "minify" });
  assert.equal(strings, 'a{content:"x;y"}');
  assert.match(await rejectText("css-format", { text: "a{b:c" }), /malformed/);
});

// ---- graphql-format and curl-converter (round 2, batch 3) ----

test("graphql-format indents operations, variables, fragments and arguments", async () => {
  const pretty = await outText("graphql-format", {
    text: "query GetUser($id:ID!,$filter:UserFilter={roles:[admin,editor]}){user(id:$id){...userFields ...on Bot{apiKey}}}\n"
      + "fragment userFields on User{name posts(first:10,where:{published:true}){title tags} avatar(size:SMALL)@include(if:$withPosts)} # trailing comment",
  });
  assert.equal(pretty,
    "query GetUser($id: ID!, $filter: UserFilter = {roles: [admin, editor]}) {\n"
    + "  user(id: $id) {\n"
    + "    ...userFields\n"
    + "    ... on Bot {\n"
    + "      apiKey\n"
    + "    }\n"
    + "  }\n"
    + "}\n"
    + "\n"
    + "fragment userFields on User {\n"
    + "  name\n"
    + "  posts(first: 10, where: {published: true}) {\n"
    + "    title\n"
    + "    tags\n"
    + "  }\n"
    + "  avatar(size: SMALL) @include(if: $withPosts)\n"
    + "}\n"
    + "\n"
    + "# trailing comment\n");
});

test("graphql-format keeps string values verbatim and formats anonymous operations", async () => {
  const pretty = await outText("graphql-format", { text: '{post(body:"a: {b} \\"q\\""){body}}' });
  assert.equal(pretty,
    "{\n  post(body: \"a: {b} \\\"q\\\"\") {\n    body\n  }\n}\n");
  assert.match(await rejectText("graphql-format", { text: "   " }), /Paste GraphQL/);
});

test("curl-converter renders a fetch snippet with headers, body and basic auth", async () => {
  const js = await outText("curl-converter", {
    text: 'curl -X POST https://api.example.com/v1 -H "Content-Type: application/json" '
      + `-d '{"name":"Ada"}' --user ada:s3cret`,
    target: "js",
  });
  assert.equal(js,
    'const response = await fetch("https://api.example.com/v1", {\n'
    + '  method: "POST",\n'
    + '  headers: {\n'
    + '    "Content-Type": "application/json",\n'
    + '    "Authorization": "Basic " + btoa("ada:s3cret"),\n'
    + "  },\n"
    + '  body: "{\\"name\\":\\"Ada\\"}",\n'
    + "});\n");
});

test("curl-converter renders python requests with auth, form fields and unsupported notes", async () => {
  const py = await outText("curl-converter", {
    text: "curl -F name=ada -F avatar=@pic.png --compressed https://x.dev/upload",
    target: "python",
  });
  assert.equal(py,
    "# unsupported flags: --compressed\n"
    + "import requests\n"
    + "\n"
    + 'response = requests.post(\n'
    + '    "https://x.dev/upload",\n'
    + "    data={\n"
    + '        "name": "ada",\n'
    + "    },\n"
    + "    files={\n"
    + '        "avatar": open("pic.png", "rb"),\n'
    + "    },\n"
    + ")\n");
  const get = await outText("curl-converter", { text: "curl 'https://x.dev/plain'", target: "js" });
  assert.equal(get, 'const response = await fetch("https://x.dev/plain");\n', "plain GET has no method line");
  assert.match(await rejectText("curl-converter", { text: "curl -X POST" }), /URL/i);
  assert.match(await rejectText("curl-converter", { text: "" }), /curl/i);
});
