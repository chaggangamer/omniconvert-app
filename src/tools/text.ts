// Batch: text and encoders. Every tool here is pure and instant, so each one
// re-runs as the input changes instead of waiting for a Run press.
import {
  decodeBase32, decodeBase58, decodeBase64, encodeBase32, encodeBase58, encodeBase64,
} from "../lib/base.ts";
import {
  changeCase, changeLines, countText, decodeHtmlEntities, decodeUrl, encodeHtmlEntities,
  encodeUrl, lorem, slugify, type CaseMode, type LineOperation,
} from "../lib/text.ts";
import { sanitizeSvg } from "../lib/sanitize.ts";

import { choice, fileOf, flag, num, opts, str } from "./helpers.ts";
import { ToolError, type Input, type Tool } from "./types.ts";

const INPUT = { en: "Input", hi: "इनपुट" };
const MODE = { en: "Mode", hi: "मोड" };
const SEPARATOR = { en: "Separator", hi: "विभाजक" };
const DIRECTION = { en: "Direction", hi: "दिशा" };
const ENCODE = { value: "encode", label: { en: "Encode", hi: "एनकोड" } };
const DECODE = { value: "decode", label: { en: "Decode", hi: "डिकोड" } };

const textOut = (text: string, fileName?: string) => ({ kind: "text", text, fileName } as const);

const direction = (values: Input) => choice(values, "direction", "encode");

export const textTools: Tool[] = [
  {
    id: "text-case",
    name: { en: "Change case", hi: "केस बदलें" },
    summary: { en: "camelCase, snake_case, Title Case and friends.", hi: "camelCase, snake_case, Title Case और बाकी रूप।" },
    category: "dev",
    input: ["text"], output: ["text"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    fields: [
      { type: "textarea", id: "text", label: INPUT, placeholder: "hello world example" },
      {
        type: "select", id: "mode", label: MODE, default: "camel",
        options: opts([
          ["camel", "camelCase", "camelCase"], ["pascal", "PascalCase", "PascalCase"],
          ["snake", "snake_case", "snake_case"], ["kebab", "kebab-case", "kebab-case"],
          ["constant", "CONSTANT_CASE", "CONSTANT_CASE"], ["dot", "dot.case", "dot.case"],
          ["path", "path/case", "path/case"], ["lower", "lower case", "छोटे अक्षर"],
          ["upper", "UPPER CASE", "बड़े अक्षर"], ["title", "Title Case", "टाइटल केस"],
          ["sentence", "Sentence case", "वाक्य केस"],
        ]),
      },
    ],
    run: (values) => textOut(changeCase(str(values, "text"), choice(values, "mode", "camel") as CaseMode)),
  },
  {
    id: "slugify",
    name: { en: "Slugify", hi: "स्लग बनाएँ" },
    summary: { en: "URL-safe slugs from any heading.", hi: "किसी भी शीर्षक से URL-सुरक्षित स्लग।" },
    category: "dev",
    input: ["text"], output: ["text"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    fields: [
      { type: "textarea", id: "text", label: INPUT, placeholder: "Ten Things You Should Know" },
      {
        type: "select", id: "separator", label: SEPARATOR, default: "-",
        options: [["-", "Hyphen", "हाइफ़न"], ["_", "Underscore", "अंडरस्कोर"], [".", "Dot", "बिंदु"]]
          .map(([value, en, hi]) => ({ value, label: { en, hi } })),
      },
    ],
    run: (values) => textOut(slugify(str(values, "text"), choice(values, "separator", "-"))),
  },
  {
    id: "word-count",
    name: { en: "Count text", hi: "गिनती" },
    summary: { en: "Characters, words, sentences, reading time.", hi: "अक्षर, शब्द, वाक्य, पढ़ने का समय।" },
    category: "dev",
    input: ["text"], output: ["text"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    fields: [
      { type: "textarea", id: "text", label: INPUT, placeholder: "Paste the text here." },
    ],
    run: (values, context) => {
      const counts = countText(str(values, "text"));
      const rows = context.lang === "hi"
        ? [["अक्षर", counts.characters], ["खाली जगह के बिना", counts.withoutSpaces], ["शब्द", counts.words],
          ["लाइनें", counts.lines], ["वाक्य", counts.sentences], ["पैराग्राफ़", counts.paragraphs],
          ["पढ़ने का समय", `${counts.readingMinutes} मिनट`]]
        : [["Characters", counts.characters], ["Without spaces", counts.withoutSpaces], ["Words", counts.words],
          ["Lines", counts.lines], ["Sentences", counts.sentences], ["Paragraphs", counts.paragraphs],
          ["Reading time", `${counts.readingMinutes} min`]];
      return textOut(rows.map(([label, value]) => `${label}: ${value}`).join("\n"));
    },
  },
  {
    id: "line-tools",
    name: { en: "Line tools", hi: "लाइन टूल" },
    summary: { en: "Sort, dedupe, trim, number or reverse lines.", hi: "लाइनें क्रम में लगाएँ, दोहराव हटाएँ, छाँटें, नंबर लगाएँ या उलटें।" },
    category: "dev",
    input: ["text"], output: ["text"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    fields: [
      { type: "textarea", id: "text", label: INPUT, placeholder: "one\ntwo\ntwo\nthree" },
      {
        type: "select", id: "operation", label: MODE, default: "sort",
        options: opts([
          ["sort", "Sort", "क्रम में लगाएँ"], ["unique", "Remove duplicates", "दोहराव हटाएँ"],
          ["trim", "Trim lines", "छाँटें"], ["remove-empty", "Remove empty lines", "खाली लाइनें हटाएँ"],
          ["reverse", "Reverse order", "उलटें"], ["number", "Number lines", "नंबर लगाएँ"],
        ]),
      },
    ],
    run: (values) => textOut(changeLines(str(values, "text"), choice(values, "operation", "sort") as LineOperation)),
  },
  {
    id: "lorem-ipsum",
    name: { en: "Lorem ipsum", hi: "लोरेम इप्सम" },
    summary: { en: "Filler text in paragraphs, sentences or words.", hi: "पैराग्राफ़, वाक्य या शब्दों में नमूना टेक्स्ट।" },
    category: "design",
    input: ["text"], output: ["text"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    fields: [
      {
        type: "select", id: "kind", label: MODE, default: "paragraphs",
        options: opts([["paragraphs", "Paragraphs", "पैराग्राफ़"], ["sentences", "Sentences", "वाक्य"], ["words", "Words", "शब्द"]]),
      },
      { type: "number", id: "count", label: { en: "How many", hi: "कितने" }, default: 3, min: 1, max: 100 },
      { type: "toggle", id: "start", label: { en: "Start with Lorem ipsum", hi: "शुरुआत Lorem ipsum से" }, default: true },
    ],
    run: (values) =>
      textOut(lorem(choice(values, "kind", "paragraphs") as "paragraphs" | "sentences" | "words",
        num(values, "count", 3), flag(values, "start"))),
  },
  {
    id: "base64",
    name: { en: "Base64", hi: "बेस64" },
    summary: { en: "Encode or decode, standard or URL-safe.", hi: "एनकोड या डिकोड, सामान्य या URL-सेफ़।" },
    category: "dev",
    input: ["text"], output: ["text"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    fields: [
      { type: "textarea", id: "text", label: INPUT, placeholder: "hello" },
      { type: "select", id: "direction", label: DIRECTION, default: "encode", options: [ENCODE, DECODE] },
      {
        type: "select", id: "variant", label: { en: "Alphabet", hi: "अक्षर सेट" }, default: "standard",
        options: opts([["standard", "Standard", "सामान्य"], ["url", "URL-safe", "URL-सेफ़"]]),
      },
    ],
    run: (values) => {
      const urlSafe = choice(values, "variant", "standard") === "url";
      const text = str(values, "text");
      return textOut(direction(values) === "encode" ? encodeBase64(text, urlSafe) : decodeBase64(text, urlSafe));
    },
  },
  {
    id: "base32",
    name: { en: "Base32", hi: "बेस32" },
    summary: { en: "RFC 4648 encode and decode.", hi: "RFC 4648 एनकोड और डिकोड।" },
    category: "dev",
    input: ["text"], output: ["text"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    fields: [
      { type: "textarea", id: "text", label: INPUT, placeholder: "hello" },
      { type: "select", id: "direction", label: DIRECTION, default: "encode", options: [ENCODE, DECODE] },
    ],
    run: (values) => textOut(direction(values) === "encode"
      ? encodeBase32(str(values, "text"))
      : decodeBase32(str(values, "text"))),
  },
  {
    id: "base58",
    name: { en: "Base58", hi: "बेस58" },
    summary: { en: "Bitcoin alphabet encode and decode.", hi: "बिटकॉइन अक्षरों में एनकोड और डिकोड।" },
    category: "dev",
    input: ["text"], output: ["text"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    fields: [
      { type: "textarea", id: "text", label: INPUT, placeholder: "hello" },
      { type: "select", id: "direction", label: DIRECTION, default: "encode", options: [ENCODE, DECODE] },
    ],
    run: (values) => textOut(direction(values) === "encode"
      ? encodeBase58(str(values, "text"))
      : decodeBase58(str(values, "text"))),
  },
  {
    id: "url-codec",
    name: { en: "URL encode", hi: "URL एनकोड" },
    summary: { en: "Percent-encode or decode a URL or part of one.", hi: "URL या उसके भाग को प्रतिशत-एनकोड या डिकोड करें।" },
    category: "dev",
    input: ["text"], output: ["text"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    fields: [
      { type: "textarea", id: "text", label: INPUT, placeholder: "hello world & more" },
      { type: "select", id: "direction", label: DIRECTION, default: "encode", options: [ENCODE, DECODE] },
      {
        type: "select", id: "form", label: { en: "Scope", hi: "दायरा" }, default: "component",
        options: opts([["component", "Part of a URL", "URL का भाग"], ["full", "Whole URL", "पूरा URL"]]),
      },
    ],
    run: (values) => {
      const full = choice(values, "form", "component") === "full";
      const text = str(values, "text");
      return textOut(direction(values) === "encode" ? encodeUrl(text, full) : decodeUrl(text, full));
    },
  },
  {
    id: "html-entities",
    name: { en: "HTML entities", hi: "HTML एंटिटी" },
    summary: { en: "Escape or unescape &amp; &lt; and friends.", hi: "&amp; &lt; जैसे चिह्न बदलें या वापस लाएँ।" },
    category: "dev",
    input: ["text"], output: ["text"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    fields: [
      { type: "textarea", id: "text", label: INPUT, placeholder: "<b>bold</b> & more" },
      { type: "select", id: "direction", label: DIRECTION, default: "encode", options: [ENCODE, DECODE] },
    ],
    run: (values) => textOut(direction(values) === "encode"
      ? encodeHtmlEntities(str(values, "text"))
      : decodeHtmlEntities(str(values, "text"))),
  },
  {
    id: "svg-clean",
    name: { en: "Clean SVG", hi: "SVG साफ़ करें" },
    summary: { en: "Strip scripts and trackers from an SVG file.", hi: "SVG फ़ाइल से स्क्रिप्ट और ट्रैकर हटाएँ।" },
    category: "convert",
    input: ["svg"], output: ["svg"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    accepts: ["svg"],
    fields: [
      { type: "textarea", id: "text", label: INPUT, placeholder: "<svg ...>paste the SVG here</svg>" },
    ],
    run: (values) => {
      const input = str(values, "text");
      // A full HTML page or other non-SVG input used to pass through and
      // "clean" into confusion; reject it with what to do instead.
      const looksLikeSvg = /<svg[\s>]/i.test(input);
      const looksLikeHtml = /<html[\s>]|<body[\s>]|<!doctype\s+html/i.test(input);
      if (!looksLikeSvg) {
        if (looksLikeHtml) {
          throw new ToolError(
            "This is an HTML page, not an SVG file. Copy the <svg>…</svg> part into the box.",
            "यह HTML पेज है, SVG फ़ाइल नहीं। बॉक्स में <svg>…</svg> वाला हिस्सा डालें।",
          );
        }
        throw new ToolError(
          "No <svg> tag found. Clean SVG works on SVG files — for web pages use HTML to Markdown.",
          "कोई <svg> टैग नहीं मिला। यह टूल SVG फ़ाइलों के लिए है — वेब पेजों के लिए HTML to Markdown उपयोग करें।",
        );
      }
      return textOut(sanitizeSvg(input), "clean.svg");
    },
  },
  {
    id: "html-markdown",
    name: { en: "HTML to Markdown", hi: "HTML से Markdown" },
    summary: {
      en: "Headings, lists, links, code, quotes and images become Markdown.",
      hi: "हेडिंग, सूचियाँ, लिंक, कोड, कोट और चित्र Markdown बनते हैं।",
    },
    category: "convert",
    input: ["html"], output: ["md"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    accepts: ["html", "htm"],
    fields: [
      { type: "textarea", id: "text", label: INPUT, placeholder: "<h1>Title</h1><p>text</p>" },
      { type: "file", id: "file", label: { en: "HTML file", hi: "HTML फ़ाइल" }, accept: ["html", "htm"] },
    ],
    run: async (values) => {
      const file = fileOf(values, "file");
      const html = file ? await file.text() : str(values, "text");
      if (html.trim() === "") throw new ToolError("Paste HTML or choose a file first.", "पहले HTML लिखें या फ़ाइल चुनें।");
      return textOut(htmlToMarkdown(html), file ? `${file.name.replace(/\.[a-z0-9]+$/i, "")}.md` : "document.md");
    },
  },
];

// ---- HTML to Markdown. A hand-written tag walker, no DOM needed. ----

type HtmlToken = { tag: boolean; name: string; closing: boolean; text: string };

const HTML_TAG = /<script[\s\S]*?<\/script\s*>|<style[\s\S]*?<\/style\s*>|<!--[\s\S]*?-->|<\/?[A-Za-z][^>]*>/g;

function tokenizeHtml(html: string): HtmlToken[] {
  const tokens: HtmlToken[] = [];
  let last = 0;
  for (const match of html.matchAll(HTML_TAG)) {
    const gap = html.slice(last, match.index);
    if (gap.trim() !== "") tokens.push({ tag: false, name: "", closing: false, text: gap });
    const raw = match[0];
    last = match.index + raw.length;
    if (raw.startsWith("<!--") || raw.startsWith("<script") || raw.startsWith("<style")) continue;
    tokens.push({
      tag: true,
      name: /^<\/?([A-Za-z][\w-]*)/.exec(raw)![1].toLowerCase(),
      closing: raw.startsWith("</"),
      text: raw,
    });
  }
  const tail = html.slice(last);
  if (tail.trim() !== "") tokens.push({ tag: false, name: "", closing: false, text: tail });
  return tokens;
}

const attrValue = (raw: string, name: string): string => {
  const match = new RegExp(`${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(raw);
  return match ? decodeHtmlEntities(match[1] ?? match[2] ?? match[3] ?? "") : "";
};

/** Inline text with entities decoded and each hard-break line trimmed. */
const tidyInline = (text: string): string =>
  decodeHtmlEntities(text)
    .split("\n")
    .map((line) => line.replace(/[ \t\r\n]+/g, " ").trim())
    .join("\n")
    .replace(/\n+$/, "");

function htmlParser(tokens: HtmlToken[]) {
  let index = 0;

  /** Markdown for the inline flow, up to (and consuming) the stop tag. */
  const collectInline = (stop?: string): string => {
    let out = "";
    while (index < tokens.length) {
      const token = tokens[index];
      if (!token.tag) { out += token.text; index += 1; continue; }
      if (token.closing) {
        if (token.name === stop) { index += 1; return out; }
        index += 1; // a stray close: ignore it
        continue;
      }
      if (token.name === "br") { out += "\n"; index += 1; continue; }
      if (token.name === "img") {
        out += `![${attrValue(token.text, "alt")}](${attrValue(token.text, "src")})`;
        index += 1;
        continue;
      }
      if (token.name === "a") {
        index += 1;
        out += `[${collectInline("a").replace(/\s+/g, " ").trim()}](${attrValue(token.text, "href")})`;
        continue;
      }
      if (token.name === "strong" || token.name === "b") {
        index += 1;
        out += `**${collectInline(token.name).replace(/\s+/g, " ").trim()}**`;
        continue;
      }
      if (token.name === "em" || token.name === "i") {
        index += 1;
        out += `*${collectInline(token.name).replace(/\s+/g, " ").trim()}*`;
        continue;
      }
      if (token.name === "code") {
        index += 1;
        out += `\`${collectInline("code").trim()}\``;
        continue;
      }
      index += 1; // unknown tag: keep walking, its text still lands in out
    }
    return out;
  };

  const collectBlocks = (): string[] => {
    const out: string[] = [];
    while (index < tokens.length) {
      const token = tokens[index];
      if (!token.tag) {
        const text = tidyInline(token.text);
        if (text !== "") out.push(text);
        index += 1;
        continue;
      }
      if (token.closing) { index += 1; continue; }
      if (/^h[1-6]$/.test(token.name)) {
        index += 1;
        out.push(`${"#".repeat(Number(token.name[1]))} ${tidyInline(collectInline(token.name)).replace(/\n/g, " ")}`);
        continue;
      }
      if (token.name === "p") {
        index += 1;
        const text = tidyInline(collectInline("p"));
        if (text !== "") out.push(text);
        continue;
      }
      if (token.name === "hr") { out.push("---"); index += 1; continue; }
      if (token.name === "br") { index += 1; continue; }
      if (token.name === "ul" || token.name === "ol") {
        index += 1;
        const ordered = token.name === "ol";
        const items: string[] = [];
        let number = 1;
        while (index < tokens.length) {
          const item = tokens[index];
          if (item.tag && item.closing && item.name === token.name) { index += 1; break; }
          if (item.tag && !item.closing && item.name === "li") {
            index += 1;
            items.push(`${ordered ? `${number}. ` : "- "}${tidyInline(collectInline("li")).replace(/\n/g, " ")}`);
            number += 1;
            continue;
          }
          index += 1;
        }
        if (items.length > 0) out.push(items.join("\n"));
        continue;
      }
      if (token.name === "pre") {
        index += 1;
        let raw = "";
        while (index < tokens.length && !(tokens[index].tag && tokens[index].closing && tokens[index].name === "pre")) {
          if (!tokens[index].tag) raw += tokens[index].text;
          index += 1;
        }
        index += 1; // the closing tag
        out.push(`\`\`\`\n${decodeHtmlEntities(raw).replace(/^\n+/, "").replace(/\s+$/, "")}\n\`\`\``);
        continue;
      }
      if (token.name === "blockquote") {
        index += 1;
        let depth = 1;
        const inner: HtmlToken[] = [];
        while (index < tokens.length) {
          const next = tokens[index];
          index += 1;
          if (next.tag && next.name === "blockquote") {
            if (next.closing) { depth -= 1; if (depth === 0) break; }
            else if (!next.text.endsWith("/>")) depth += 1;
          }
          inner.push(next);
        }
        const quoted = htmlParser(inner).collectBlocks().join("\n\n");
        if (quoted !== "") {
          out.push(quoted.split("\n").map((line) => line === "" ? ">" : `> ${line}`).join("\n"));
        }
        continue;
      }
      index += 1; // any other container: keep parsing what is inside it
    }
    return out;
  };

  return { collectBlocks };
}

/** Convert the common HTML tags to Markdown. Unknown tags pass their text through. */
function htmlToMarkdown(html: string): string {
  const blocks = htmlParser(tokenizeHtml(html)).collectBlocks();
  return blocks.length === 0 ? "" : blocks.join("\n\n") + "\n";
}
