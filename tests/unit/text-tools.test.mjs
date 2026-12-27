// Tests for the text and encoder tools: the library functions and, for wiring,
// the run functions as the UI calls them.
import test from "node:test";
import assert from "node:assert/strict";

import {
  decodeBase32, decodeBase58, decodeBase64, encodeBase32, encodeBase58, encodeBase64,
} from "../../src/lib/base.ts";
import {
  changeCase, changeLines, countText, decodeHtmlEntities, decodeUrl, encodeHtmlEntities,
  encodeUrl, lorem, slugify,
} from "../../src/lib/text.ts";
import { findTool } from "../../src/tools/registry.ts";

const context = { signal: new AbortController().signal, progress: () => {}, lang: "en" };
const run = async (id, values) => (await findTool(id).run(values, context)).text;
const failText = (fn) => {
  try {
    fn();
    return null;
  } catch (error) {
    return error.text ? error.text.en : error.message;
  }
};

test("base64 round trips UTF-8 text and supports the URL-safe alphabet", () => {
  assert.equal(encodeBase64("hello"), "aGVsbG8=");
  assert.equal(decodeBase64("aGVsbG8="), "hello");
  assert.equal(decodeBase64(encodeBase64("नमस्ते दुनिया")), "नमस्ते दुनिया");
  const unsafe = encodeBase64("subjects?_d and +/tails");
  const safe = encodeBase64("subjects?_d and +/tails", true);
  assert.ok(!/[+/=]/.test(safe), "URL-safe form has no +, / or =");
  assert.equal(decodeBase64(safe, true), "subjects?_d and +/tails");
  assert.ok(unsafe.includes("+") || unsafe.includes("/"));
  assert.match(failText(() => decodeBase64("not*base64")), /not valid Base64/);
});

test("base32 matches the RFC 4648 vectors and rejects bad input", () => {
  assert.equal(encodeBase32("foob"), "MZXW6YQ=");
  assert.equal(encodeBase32("foobar"), "MZXW6YTBOI======");
  assert.equal(decodeBase32("mzxw6ytboi======"), "foobar");
  assert.equal(decodeBase32(encodeBase32("नमस्ते")), "नमस्ते");
  assert.match(failText(() => decodeBase32("M1XW6===")), /not valid Base32/);
});

test("base58 round trips and keeps leading zero bytes", () => {
  assert.equal(decodeBase58("Cn8eVZg"), "hello");
  const withZero = encodeBase58("\u0000hello");
  assert.ok(withZero.startsWith("1"), "a leading zero byte becomes a leading 1");
  assert.ok(withZero.endsWith("Cn8eVZg"));
  assert.equal(decodeBase58(withZero), "\u0000hello");
  assert.equal(encodeBase58(""), "");
  assert.match(failText(() => decodeBase58("0OIl")), /not valid Base58/);
});

test("changeCase covers the modes and keeps Devanagari words whole", () => {
  assert.equal(changeCase("hello world", "camel"), "helloWorld");
  assert.equal(changeCase("user_profileName", "camel"), "userProfileName");
  assert.equal(changeCase("hello world", "pascal"), "HelloWorld");
  assert.equal(changeCase("hello world", "snake"), "hello_world");
  assert.equal(changeCase("hello world", "kebab"), "hello-world");
  assert.equal(changeCase("hello world", "constant"), "HELLO_WORLD");
  assert.equal(changeCase("hello world", "title"), "Hello World");
  assert.equal(changeCase("hello world. again here", "sentence"), "Hello world. Again here");
  assert.equal(changeCase("नमस्ते दुनिया", "upper"), "नमस्ते दुनिया".toUpperCase());
});

test("slugify keeps letters from any script and trims separators", () => {
  assert.equal(slugify("Ten Things You Should Know!", "-"), "ten-things-you-should-know");
  assert.equal(slugify("Café Crème", "-"), "cafe-creme");
  assert.equal(slugify("नमस्ते दुनिया", "-"), "नमस्ते-दुनिया");
  assert.equal(slugify("  --odd--name--  ", "-"), "odd-name");
});

test("countText counts characters, words, lines and reading time", () => {
  const counts = countText("One two.\n\nThree four five.");
  assert.equal(counts.words, 5);
  assert.equal(counts.lines, 3);
  assert.equal(counts.sentences, 2);
  assert.equal(counts.paragraphs, 2);
  assert.equal(counts.readingMinutes, 1);
  const empty = countText("");
  assert.equal(empty.words + empty.lines + empty.paragraphs, 0);
});

test("line operations sort, dedupe, clean and number", () => {
  assert.equal(changeLines("b\na\nc", "sort"), "a\nb\nc");
  assert.equal(changeLines("b\na\nb\na ", "unique"), "b\na");
  assert.equal(changeLines("  x  \n\ny\n", "remove-empty"), "  x  \ny");
  assert.equal(changeLines("x\ny", "number"), "1. x\n2. y");
  assert.equal(changeLines("x\ny\nz", "reverse"), "z\ny\nx");
});

test("lorem output is deterministic and honours the shape", () => {
  const first = lorem("paragraphs", 2, true);
  assert.equal(lorem("paragraphs", 2, true), first);
  assert.ok(first.startsWith("Lorem ipsum"));
  assert.equal(lorem("words", 5, false).split(" ").length, 5);
  assert.equal(lorem("sentences", 3, false).split(". ").length, 3);
});

test("HTML entities escape the five and decode numbers and names", () => {
  assert.equal(encodeHtmlEntities(`<b> & "x" 'y'`), "&lt;b&gt; &amp; &quot;x&quot; &#39;y&#39;");
  assert.equal(decodeHtmlEntities("&#2346;&#x928; &amp; &copy;"), "पन & ©");
  assert.match(failText(() => decodeHtmlEntities("&notanentity;")), /Unknown entity/);
});

test("URL encoding uses the component and full forms", () => {
  assert.equal(encodeUrl("hello world & more", false), "hello%20world%20%26%20more");
  assert.equal(encodeUrl("https://x.test/a b", true), "https://x.test/a%20b");
  assert.equal(decodeUrl("hello%20world", false), "hello world");
  assert.match(failText(() => decodeUrl("100%", false)), /not valid URL/);
});

test("tool run functions are wired to the library", async () => {
  assert.equal(await run("text-case", { text: "hello world", mode: "snake" }), "hello_world");
  assert.equal(await run("slugify", { text: "Hi There!", separator: "_" }), "hi_there");
  const cleaned = await run("svg-clean", { text: '<svg onload="x"><script>y</script><rect/></svg>' });
  assert.ok(cleaned.includes("<rect/>"));
  assert.ok(!cleaned.includes("script") && !cleaned.includes("onload"));
});

test("html-markdown converts the common block and inline tags", async () => {
  const md = await run("html-markdown", {
    text: "<h1>Title</h1><p>Hello <strong>world</strong>, <em>softly</em> and <code>x=1</code>.</p>",
  });
  assert.equal(md, "# Title\n\nHello **world**, *softly* and `x=1`.\n");
  const lists = await run("html-markdown", { text: "<ul><li>one</li><li>two</li></ul><ol><li>first</li></ol>" });
  assert.equal(lists, "- one\n- two\n\n1. first\n");
  const links = await run("html-markdown", {
    text: '<p><a href="https://example.com">site</a> plus <img src="a.png" alt="pic"></p>',
  });
  assert.equal(links, "[site](https://example.com) plus ![pic](a.png)\n");
  const quote = await run("html-markdown", { text: "<blockquote><p>quoted</p><hr></blockquote>" });
  assert.equal(quote, "> quoted\n>\n> ---\n");
  const code = await run("html-markdown", { text: "<pre><code>let a = 1;\nif (a) { b(); }</code></pre>" });
  assert.equal(code, "```\nlet a = 1;\nif (a) { b(); }\n```\n");
  const breaks = await run("html-markdown", { text: "<p>one<br>two &amp; three</p>" });
  assert.equal(breaks, "one\ntwo & three\n");
  assert.match(await rejected("html-markdown", { text: "   " }), /Paste HTML/);
  const fromFile = await run("html-markdown", { file: new File(["<h2>Sub</h2>"], "doc.html") });
  assert.equal(fromFile, "## Sub\n");
});

async function rejected(id, values) {
  try { await findTool(id).run(values, context); return null; }
  catch (error) { return error.text ? error.text.en : error.message; }
}
