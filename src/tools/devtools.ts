// Batch: developer extras. QR codes as SVG, SQL formatting, beautifiers, a
// real minifier and bcrypt. All pure; the minifier is async.
import bcrypt from "bcryptjs";
import QRCode from "qrcode";
import { format as formatSql } from "sql-formatter";
import { minify } from "terser";
import { decodeHtmlEntities } from "../lib/text.ts";
import { choice, fileOf, num, opts, str } from "./helpers.ts";
import { ToolError, type Tool } from "./types.ts";

const INPUT = { en: "Input", hi: "इनपुट" };
const MODE = { en: "Mode", hi: "मोड" };

const textOut = (text: string, fileName?: string) => ({ kind: "text", text, fileName } as const);

/** js-beautify is only needed when a beautifier runs; import it then. */
async function loadBeautify() {
  const mod = await import("js-beautify");
  return mod.default;
}

async function minifyJs(code: string): Promise<string> {
  try {
    const result = await minify(code, { toplevel: false });
    if (result.code === undefined) throw new Error("empty output");
    return result.code;
  } catch (error) {
    throw new ToolError(`Minifying failed. ${error instanceof Error ? error.message : ""}`.trim(), "मिनिफ़ाई विफल हुआ।");
  }
}

export const devTools: Tool[] = [
  {
    id: "qr-code",
    name: { en: "QR code", hi: "QR कोड" },
    summary: { en: "Text or a link as a scalable QR SVG.", hi: "टेक्स्ट या लिंक का SVG QR कोड।" },
    category: "design",
    input: ["text"], output: ["svg"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    fields: [
      { type: "textarea", id: "text", label: INPUT, placeholder: "https://example.com" },
      { type: "number", id: "size", label: { en: "Size (px)", hi: "आकार (px)" }, default: 256, min: 64, max: 1024 },
    ],
    run: async (values) => {
      const size = num(values, "size", 256);
      const svg = await QRCode.toString(str(values, "text"), {
        type: "svg", errorCorrectionLevel: "M",
        width: size, margin: 2,
      });
      return textOut(svg, "qr.svg");
    },
  },
  {
    id: "sql-format",
    name: { en: "SQL format", hi: "SQL सज्जा" },
    summary: { en: "Keyword-cased, indented SQL for five dialects.", hi: "पाँच डायलेक्ट के लिए कीवर्ड-केस, इंडेंटेड SQL।" },
    category: "dev",
    input: ["sql"], output: ["sql"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    accepts: ["sql"],
    fields: [
      { type: "textarea", id: "text", label: INPUT, placeholder: "select id,name from users where id=1" },
      {
        type: "select", id: "language", label: { en: "Dialect", hi: "डायलेक्ट" }, default: "sql",
        options: [
          { value: "sql", label: { en: "Standard", hi: "स्टैंडर्ड" } },
          { value: "mysql", label: { en: "MySQL", hi: "MySQL" } },
          { value: "postgresql", label: { en: "PostgreSQL", hi: "PostgreSQL" } },
          { value: "sqlite", label: { en: "SQLite", hi: "SQLite" } },
          { value: "mariadb", label: { en: "MariaDB", hi: "MariaDB" } },
        ],
      },
    ],
    run: async (values) => {
      try {
        return textOut(await formatSql(str(values, "text"), { language: choice(values, "language", "sql") as "sql" }));
      } catch (error) {
        throw new ToolError(`That SQL did not parse. ${error instanceof Error ? error.message : ""}`.trim(), "यह SQL पार्स नहीं हुआ।");
      }
    },
  },
  {
    id: "code-beautify",
    name: { en: "Code beautify", hi: "कोड सज्जा" },
    summary: { en: "Indent JavaScript, CSS or HTML; nothing is executed.", hi: "JavaScript, CSS या HTML इंडेंट करें; कुछ भी चलाया नहीं जाता।" },
    category: "dev",
    input: ["js", "css", "html"], output: ["js", "css", "html"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    fields: [
      { type: "textarea", id: "text", label: INPUT, placeholder: "const a=1;function f(){return a}" },
      {
        type: "select", id: "mode", label: MODE, default: "js",
        options: [
          { value: "js", label: { en: "JavaScript", hi: "JavaScript" } },
          { value: "css", label: { en: "CSS", hi: "CSS" } },
          { value: "html", label: { en: "HTML", hi: "HTML" } },
        ],
      },
    ],
    run: async (values) => {
      const text = str(values, "text");
      const mode = choice(values, "mode", "js");
      const beautify = await loadBeautify();
      const pretty = mode === "css" ? beautify.css(text)
        : mode === "html" ? beautify.html(text)
          : beautify.js(text);
      return textOut(pretty);
    },
  },
  {
    id: "html-format",
    name: { en: "HTML beautify", hi: "HTML सज्जा" },
    summary: { en: "Indents messy HTML with a chosen indent; nothing is executed.", hi: "बिखरा HTML चुने इंडेंट से सजाता है; कुछ भी चलाया नहीं जाता।" },
    category: "dev",
    input: ["html"], output: ["html"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    accepts: ["html"],
    fields: [
      { type: "textarea", id: "text", label: INPUT, placeholder: "<div><p>hi</p></div>" },
      { type: "file", id: "file", label: { en: "HTML file", hi: "HTML फ़ाइल" }, accept: ["html", "htm"] },
      { type: "number", id: "indent", label: { en: "Indent spaces", hi: "इंडेंट स्पेस" }, default: 2, min: 1, max: 8 },
    ],
    run: async (values) => {
      const file = fileOf(values, "file");
      const text = file ? await file.text() : str(values, "text");
      if (text.trim() === "") throw new ToolError("Paste HTML or choose a file first.", "पहले HTML लिखें या फ़ाइल चुनें।");
      const beautify = await loadBeautify();
      const pretty = beautify.html(text, { indent_size: num(values, "indent", 2) });
      return textOut(pretty, file ? file.name : "formatted.html");
    },
  },
  {
    id: "js-minify",
    name: { en: "JavaScript minify", hi: "JavaScript छोटा करें" },
    summary: { en: "Terser with mangle and compress; output only, nothing runs.", hi: "Terser से mangle और compress; सिर्फ़ आउटपुट, कुछ नहीं चलता।" },
    category: "dev",
    input: ["js"], output: ["js"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    accepts: ["js"],
    fields: [{ type: "textarea", id: "text", label: INPUT, placeholder: "const greeting = 'hello';" }],
    run: async (values) => textOut(await minifyJs(str(values, "text")), "min.js"),
  },
  {
    id: "bcrypt",
    name: { en: "Bcrypt", hi: "Bcrypt" },
    summary: { en: "Hash a password or check one; cost 4 to 15.", hi: "पासवर्ड का हैश या जाँच; कॉस्ट 4–15।" },
    category: "dev",
    input: ["text"], output: ["text"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: false,
    fields: [
      { type: "text", id: "text", label: { en: "Password", hi: "पासवर्ड" }, placeholder: "the password" },
      {
        type: "select", id: "mode", label: MODE, default: "hash",
        options: [
          { value: "hash", label: { en: "Hash", hi: "हैश" } },
          { value: "verify", label: { en: "Verify against a hash", hi: "हैश से जाँचें" } },
        ],
      },
      { type: "number", id: "cost", label: { en: "Cost", hi: "कॉस्ट" }, default: 10, min: 4, max: 15 },
      { type: "text", id: "hash", label: { en: "Hash (verify mode)", hi: "हैश (जाँच मोड)" }, placeholder: "$2a$10$…" },
    ],
    run: async (values) => {
      const password = str(values, "text");
      if (password === "") throw new ToolError("Enter the password.", "पासवर्ड लिखें।");
      if (choice(values, "mode", "hash") === "verify") {
        const hash = str(values, "hash").trim();
        if (hash === "") throw new ToolError("Enter the hash to check against.", "जाँच के लिए हैश लिखें।");
        const match = bcrypt.compareSync(password, hash);
        return textOut(match ? "Match." : "Not a match.");
      }
      const cost = num(values, "cost", 10);
      return textOut(bcrypt.hashSync(password, cost));
    },
  },
  {
    id: "xml-format",
    name: { en: "XML format", hi: "XML सज्जा" },
    summary: {
      en: "Indents XML, keeping attributes, CDATA and comments in place.",
      hi: "XML इंडेंट करता है; एट्रिब्यूट, CDATA और टिप्पणियाँ जगह पर।",
    },
    category: "dev",
    input: ["xml"], output: ["xml"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    accepts: ["xml"],
    fields: [
      { type: "textarea", id: "text", label: INPUT, placeholder: "<root><item>one</item></root>" },
      { type: "number", id: "indent", label: { en: "Indent spaces", hi: "इंडेंट स्पेस" }, default: 2, min: 1, max: 8 },
    ],
    run: (values) => textOut(xmlFormat(str(values, "text"), num(values, "indent", 2)), "formatted.xml"),
  },
  {
    id: "xml-json",
    name: { en: "XML to JSON", hi: "XML से JSON" },
    summary: {
      en: "Elements become keys, attributes get an @ prefix, repeated tags become arrays.",
      hi: "एलिमेंट कुंजी बनते हैं, @ से एट्रिब्यूट, दोहराए टैग सूची बनते हैं।",
    },
    category: "dev",
    input: ["xml"], output: ["json"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    accepts: ["xml"],
    fields: [{ type: "textarea", id: "text", label: INPUT, placeholder: "<root><item>one</item></root>" }],
    run: (values) => textOut(xmlToJson(str(values, "text")), "converted.json"),
  },
  {
    id: "css-format",
    name: { en: "CSS format", hi: "CSS सज्जा" },
    summary: {
      en: "Beautifies or minifies a stylesheet; strings stay intact.",
      hi: "स्टाइलशीट सजाता या छोटा करता है; स्ट्रिंग सुरक्षित रहती हैं।",
    },
    category: "dev",
    input: ["css"], output: ["css"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    accepts: ["css"],
    fields: [
      { type: "textarea", id: "text", label: INPUT, placeholder: "body{color:red}" },
      {
        type: "select", id: "mode", label: MODE, default: "pretty",
        options: opts([["pretty", "Beautify", "सजाएँ"], ["minify", "Minify", "छोटा करें"]]),
      },
      { type: "number", id: "indent", label: { en: "Indent spaces", hi: "इंडेंट स्पेस" }, default: 2, min: 1, max: 8 },
      { type: "toggle", id: "comments", label: { en: "Keep comments", hi: "टिप्पणियाँ रखें" }, default: false },
    ],
    run: (values) => textOut(
      formatCss(str(values, "text"), choice(values, "mode", "pretty") as "pretty" | "minify", values.comments === true, num(values, "indent", 2)),
      "styles.css",
    ),
  },
  {
    id: "graphql-format",
    name: { en: "GraphQL format", hi: "GraphQL सज्जा" },
    summary: {
      en: "Indents operations, arguments, variables and fragments; checks nothing.",
      hi: "ऑपरेशन, आर्ग्युमेंट, वेरिएबल और फ़्रैगमेंट इंडेंट करता है; कुछ जाँचता नहीं।",
    },
    category: "dev",
    input: ["graphql", "txt"], output: ["graphql"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    accepts: ["graphql", "gql"],
    fields: [
      { type: "textarea", id: "text", label: INPUT, placeholder: "query Q($id:ID!){user(id:$id){name}}" },
      { type: "number", id: "indent", label: { en: "Indent spaces", hi: "इंडेंट स्पेस" }, default: 2, min: 1, max: 8 },
    ],
    run: (values) => textOut(formatGraphQL(str(values, "text"), num(values, "indent", 2)), "query.graphql"),
  },
  {
    id: "curl-converter",
    name: { en: "cURL converter", hi: "cURL बदलें" },
    summary: {
      en: "A curl command into fetch or python requests; flags it cannot map are listed, not dropped.",
      hi: "curl कमांड से fetch या python requests; जो फ़्लैग न बनें वे सूचीबद्ध, छिपे नहीं।",
    },
    category: "dev",
    input: ["txt"], output: ["js", "py"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    accepts: ["txt"],
    fields: [
      { type: "textarea", id: "text", label: INPUT, placeholder: 'curl -X POST https://api.example.com -H "Content-Type: application/json" -d \'{"x":1}\'' },
      {
        type: "select", id: "target", label: { en: "Target", hi: "लक्ष्य" }, default: "js",
        options: opts([["js", "JavaScript fetch", "JavaScript fetch"], ["python", "python requests", "python requests"]]),
      },
    ],
    run: (values) => textOut(curlConvert(str(values, "text"), choice(values, "target", "js") as "js" | "python"),
      choice(values, "target", "js") === "python" ? "request.py" : "request.js"),
  },
];

// ---- GraphQL. A lexer plus an indenter; values and strings pass through. ----

type GqlToken =
  | { kind: "word"; text: string }
  | { kind: "string"; text: string }
  | { kind: "punct"; text: string }
  | { kind: "spread" }
  | { kind: "comment"; text: string };

const gqlFail = (why: string): never => {
  throw new ToolError(`That GraphQL could not be read: ${why}.`, `यह GraphQL पढ़ा नहीं जा सका: ${why}।`);
};

function lexGql(text: string): GqlToken[] {
  const tokens: GqlToken[] = [];
  let pos = 0;
  while (pos < text.length) {
    const char = text[pos];
    if (/\s/.test(char)) { pos += 1; continue; }
    if (char === "#") {
      const end = text.indexOf("\n", pos);
      const stop = end < 0 ? text.length : end;
      tokens.push({ kind: "comment", text: text.slice(pos, stop) });
      pos = stop;
      continue;
    }
    if (text.startsWith('"""', pos)) {
      const end = text.indexOf('"""', pos + 3);
      if (end < 0) gqlFail("a block string is never closed");
      tokens.push({ kind: "string", text: text.slice(pos, end + 3) });
      pos = end + 3;
      continue;
    }
    if (char === '"') {
      let value = '"';
      pos += 1;
      while (pos < text.length && text[pos] !== '"') {
        if (text[pos] === "\\" && pos + 1 < text.length) { value += text[pos] + text[pos + 1]; pos += 2; continue; }
        value += text[pos];
        pos += 1;
      }
      if (pos >= text.length) gqlFail("a string is never closed");
      tokens.push({ kind: "string", text: `${value}"` });
      pos += 1;
      continue;
    }
    if (text.startsWith("...", pos)) { tokens.push({ kind: "spread" }); pos += 3; continue; }
    if (/[A-Za-z_]/.test(char)) {
      const end = /^[A-Za-z_][A-Za-z0-9_]*/.exec(text.slice(pos))?.[0].length ?? 1;
      tokens.push({ kind: "word", text: text.slice(pos, pos + end) });
      pos += end;
      continue;
    }
    if (/[-0-9]/.test(char)) {
      const end = /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/.exec(text.slice(pos))?.[0].length ?? 0;
      if (end > 0) { tokens.push({ kind: "word", text: text.slice(pos, pos + end) }); pos += end; continue; }
    }
    if ("{}()[]:,=!$@".includes(char)) { tokens.push({ kind: "punct", text: char }); pos += 1; continue; }
    gqlFail(`unexpected "${char}"`);
  }
  return tokens;
}

/** Indentation only: no validation, unknown punctuation is printed as-is. */
function formatGraphQL(text: string, indentSize: number): string {
  const trimmed = text.trim();
  if (trimmed === "") throw new ToolError("Paste GraphQL to format.", "सजाने के लिए GraphQL लिखें।");
  const tokens = lexGql(trimmed);
  const pad = " ".repeat(indentSize);
  const lines: string[] = [];
  let line = "";
  let depth = 0;
  let parenDepth = 0;
  const braces: ("set" | "inline")[] = [];
  let definitionEnded = false;
  let fragMode = 0; // 1 = spread name, 2 = "on" plus type name
  // Tokens that hug the previous token, and tokens the next token hugs.
  const TIGHT_BEFORE = new Set([":", ",", ")", "]", "!", "("]);
  const TIGHT_AFTER = new Set(["(", "[", "!", "$", "{", "@"]);
  const flush = () => { if (line !== "") { lines.push(line); line = ""; } };
  const attach = (textPiece: string, spaceBefore: boolean) => {
    if (line === "") line = pad.repeat(depth);
    else if (spaceBefore) line += " ";
    line += textPiece;
  };
  const tightAfter = (prev: GqlToken | undefined) => prev !== undefined
    && (prev.kind === "spread" || (prev.kind === "punct" && TIGHT_AFTER.has(prev.text)));
  const breakable = (prev: GqlToken | undefined) => prev !== undefined
    && (prev.kind === "word" || prev.kind === "string"
      || (prev.kind === "punct" && (prev.text === "}" || prev.text === ")")));
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    const prev = tokens[index - 1];
    if (token.kind === "comment") {
      flush();
      if (definitionEnded && depth === 0) { lines.push(""); definitionEnded = false; }
      lines.push(pad.repeat(depth) + token.text);
      continue;
    }
    if (token.kind === "spread") {
      if (braces[braces.length - 1] === "set" && breakable(prev)) flush();
      if (definitionEnded && depth === 0 && line === "") { lines.push(""); definitionEnded = false; }
      const next = tokens[index + 1];
      fragMode = next !== undefined && next.kind === "word" && next.text === "on" ? 2 : 1;
      attach("...", false);
      continue;
    }
    if (token.kind === "word" || token.kind === "string") {
      if (fragMode === 0 && braces[braces.length - 1] === "set" && breakable(prev)) flush();
      if (definitionEnded && depth === 0 && line === "") { lines.push(""); definitionEnded = false; }
      attach(token.text, line !== "" && (fragMode === 2 || !tightAfter(prev)));
      if (fragMode > 0) fragMode -= 1;
      continue;
    }
    fragMode = 0;
    const spaceBefore = line !== "" && !TIGHT_BEFORE.has(token.text) && !tightAfter(prev);
    switch (token.text) {
      case "{":
        if (parenDepth > 0) { attach("{", spaceBefore); braces.push("inline"); }
        else if (line !== "") { line += " {"; flush(); depth += 1; braces.push("set"); }
        else {
          if (definitionEnded) { lines.push(""); definitionEnded = false; }
          attach("{", false);
          flush();
          depth += 1;
          braces.push("set");
        }
        break;
      case "}": {
        const context = braces.pop();
        if (context === "inline") { attach("}", false); break; }
        flush();
        depth = Math.max(0, depth - 1);
        lines.push(`${pad.repeat(depth)}}`);
        if (depth === 0) definitionEnded = true;
        break;
      }
      case "(":
        attach("(", spaceBefore);
        parenDepth += 1;
        break;
      case ")":
        attach(")", spaceBefore);
        parenDepth = Math.max(0, parenDepth - 1);
        break;
      default:
        attach(token.text, spaceBefore);
    }
  }
  flush();
  return lines.join("\n") + "\n";
}

// ---- curl. A shell tokenizer plus a flag mapper for the common flags. ----

type CurlRequest = {
  url: string | null;
  method: string | null;
  headers: [string, string][];
  dataParts: string[];
  formText: [string, string][];
  formFiles: [string, string][];
  auth: [string, string] | null;
  unsupported: string[];
  extra: string[];
};

const CURL_VALUE_FLAGS = new Set([
  "-X", "--request", "-H", "--header", "-d", "--data", "--data-raw", "--data-binary",
  "--data-urlencode", "-F", "--form", "-u", "--user",
]);

function tokenizeShell(text: string): string[] {
  const tokens: string[] = [];
  let pos = 0;
  const unclosed = () => new ToolError("An opening quote is never closed.", "एक कोट पूरा नहीं हुआ।");
  while (pos < text.length) {
    if (/\s/.test(text[pos])) { pos += 1; continue; }
    if (text[pos] === "'") {
      const end = text.indexOf("'", pos + 1);
      if (end < 0) throw unclosed();
      tokens.push(text.slice(pos + 1, end));
      pos = end + 1;
      continue;
    }
    if (text[pos] === '"') {
      let value = "";
      pos += 1;
      while (pos < text.length && text[pos] !== '"') {
        if (text[pos] === "\\" && pos + 1 < text.length && '"\\$`'.includes(text[pos + 1])) {
          value += text[pos + 1];
          pos += 2;
          continue;
        }
        value += text[pos];
        pos += 1;
      }
      if (pos >= text.length) throw unclosed();
      pos += 1;
      tokens.push(value);
      continue;
    }
    let value = "";
    while (pos < text.length && !/\s/.test(text[pos])) {
      if (text[pos] === "\\" && pos + 1 < text.length) { value += text[pos + 1]; pos += 2; continue; }
      value += text[pos];
      pos += 1;
    }
    tokens.push(value);
  }
  return tokens;
}

function parseCurl(text: string): CurlRequest {
  const tokens = tokenizeShell(text);
  const start = /^(?:curl(?:\.exe)?)$/i.test(tokens[0] ?? "") ? 1 : 0;
  const request: CurlRequest = {
    url: null, method: null, headers: [], dataParts: [], formText: [], formFiles: [],
    auth: null, unsupported: [], extra: [],
  };
  for (let index = start; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (!token.startsWith("-")) {
      if (request.url === null) request.url = token;
      else request.extra.push(token);
      continue;
    }
    let flag = token;
    let inline: string | null = null;
    const eq = flag.startsWith("--") ? flag.indexOf("=") : -1;
    if (eq > 0) { inline = flag.slice(eq + 1); flag = flag.slice(0, eq); }
    if (!CURL_VALUE_FLAGS.has(flag)) {
      if (flag !== "-L" && flag !== "--location") request.unsupported.push(flag);
      continue;
    }
    const value = inline ?? tokens[index + 1];
    if (value === undefined) { request.unsupported.push(flag); continue; }
    if (inline === null) index += 1;
    switch (flag) {
      case "-X": case "--request":
        request.method = value.toUpperCase();
        break;
      case "-H": case "--header": {
        const colon = value.indexOf(":");
        if (colon > 0) request.headers.push([value.slice(0, colon).trim(), value.slice(colon + 1).trim()]);
        else request.unsupported.push(`-H ${value}`);
        break;
      }
      case "-d": case "--data": case "--data-raw": case "--data-binary": case "--data-urlencode":
        request.dataParts.push(value);
        break;
      case "-F": case "--form": {
        const eqSign = value.indexOf("=");
        if (eqSign <= 0) { request.unsupported.push(`-F ${value}`); break; }
        const name = value.slice(0, eqSign);
        const rest = value.slice(eqSign + 1);
        if (rest.startsWith("@")) request.formFiles.push([name, rest.slice(1)]);
        else request.formText.push([name, rest]);
        break;
      }
      case "-u": case "--user": {
        const colon = value.indexOf(":");
        request.auth = colon < 0 ? [value, ""] : [value.slice(0, colon), value.slice(colon + 1)];
        break;
      }
    }
  }
  return request;
}

const pyRepr = (value: string) => `'${value.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;

function curlConvert(text: string, target: "js" | "python"): string {
  const trimmed = text.trim();
  if (trimmed === "") throw new ToolError("Paste a curl command to convert.", "बदलने के लिए curl कमांड लिखें।");
  const request = parseCurl(trimmed);
  if (request.url === null) throw new ToolError("The command has no URL to call.", "कमांड में कोई URL नहीं है।");
  const method = request.method
    ?? ((request.dataParts.length + request.formText.length + request.formFiles.length > 0) ? "POST" : "GET");
  const notes = [
    ...(request.unsupported.length > 0
      ? [`${target === "python" ? "#" : "//"} unsupported flags: ${request.unsupported.join(", ")}`]
      : []),
    ...request.extra.map((item) => `${target === "python" ? "#" : "//"} extra argument ignored: ${item}`),
  ];
  const hasAuthHeader = request.headers.some(([name]) => name.toLowerCase() === "authorization");
  if (target === "python") {
    const parts: string[] = [...notes, "import requests", ""];
    parts.push(`response = requests.${method.toLowerCase()}(`);
    parts.push(`    ${JSON.stringify(request.url)},`);
    if (request.headers.length > 0) {
      parts.push("    headers={");
      for (const [name, value] of request.headers) parts.push(`        ${JSON.stringify(name)}: ${JSON.stringify(value)},`);
      parts.push("    },");
    }
    if (request.auth !== null && !hasAuthHeader) {
      parts.push(`    auth=(${pyRepr(request.auth[0])}, ${pyRepr(request.auth[1])}),`);
    }
    if (request.dataParts.length > 0) parts.push(`    data=${pyRepr(request.dataParts.join("&"))},`);
    else if (request.formText.length > 0) {
      parts.push("    data={");
      for (const [name, value] of request.formText) parts.push(`        ${JSON.stringify(name)}: ${JSON.stringify(value)},`);
      parts.push("    },");
    }
    if (request.formFiles.length > 0) {
      parts.push("    files={");
      for (const [name, path] of request.formFiles) parts.push(`        ${JSON.stringify(name)}: open(${JSON.stringify(path)}, "rb"),`);
      parts.push("    },");
    }
    parts.push(")");
    return parts.join("\n") + "\n";
  }
  const parts: string[] = [...notes];
  const useForm = request.formText.length + request.formFiles.length > 0;
  if (useForm) {
    parts.push("const form = new FormData();");
    for (const [name, value] of request.formText) parts.push(`form.append(${JSON.stringify(name)}, ${JSON.stringify(value)});`);
    for (const [name, path] of request.formFiles) {
      parts.push(`// ${path}: pass the file contents as a Blob`);
      parts.push(`form.append(${JSON.stringify(name)}, new Blob([], { type: "application/octet-stream" }), ${JSON.stringify(path)});`);
    }
  }
  const body = request.dataParts.length > 0 ? JSON.stringify(request.dataParts.join("&")) : null;
  const headerLines = request.headers.map(([name, value]) => `    ${JSON.stringify(name)}: ${JSON.stringify(value)},`);
  if (request.auth !== null && !hasAuthHeader) {
    headerLines.push(`    "Authorization": "Basic " + btoa(${JSON.stringify(`${request.auth[0]}:${request.auth[1]}`)}),`);
  }
  if (method === "GET" && headerLines.length === 0 && body === null && !useForm) {
    parts.push(`const response = await fetch(${JSON.stringify(request.url)});`);
    return parts.join("\n") + "\n";
  }
  const call = ["const response = await fetch(" + JSON.stringify(request.url) + ", {"];
  if (method !== "GET") call.push(`  method: ${JSON.stringify(method)},`);
  if (headerLines.length > 0) { call.push("  headers: {", ...headerLines, "  },"); }
  if (body !== null) call.push(`  body: ${body},`);
  else if (useForm) call.push("  body: form,");
  call.push("});");
  return [...parts, ...call].join("\n") + "\n";
}

// ---- XML. One small parser shared by the format and JSON tools. ----

type XmlLeaf =
  | { kind: "text"; text: string }
  | { kind: "cdata"; text: string }
  | { kind: "comment"; text: string };
type XmlElement = { kind: "element"; name: string; attrs: [string, string][]; children: (XmlLeaf | XmlElement)[] };

function xmlFail(why: string): never {
  throw new ToolError(`That XML is not well-formed: ${why}.`, `यह XML सही नहीं है: ${why}।`);
}

const XML_ATTR = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

function parseAttrs(raw: string): [string, string][] {
  return [...raw.matchAll(XML_ATTR)].map((match) => [match[1], decodeHtmlEntities(match[2] ?? match[3] ?? "")]);
}

type ParsedXml = { declaration: string | null; root: XmlElement };

function parseXmlDocument(xml: string): ParsedXml {
  let pos = 0;
  let declaration: string | null = null;
  const skipSpace = () => {
    while (pos < xml.length && /\s/.test(xml[pos])) pos += 1;
  };
  const element = (): XmlElement => {
    if (!xml.startsWith("<", pos) || xml.startsWith("</", pos)) xmlFail("expected an element");
    const open = /^<([^\s/>]+)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/.exec(xml.slice(pos));
    if (!open) xmlFail("malformed start tag");
    pos += open[0].length;
    const node: XmlElement = { kind: "element", name: open[1], attrs: parseAttrs(open[2]), children: [] };
    if (open[3] === "/") return node;
    for (;;) {
      if (pos >= xml.length) xmlFail(`<${node.name}> is never closed`);
      if (xml.startsWith("</", pos)) {
        const close = /^<\/\s*([^\s>]+)\s*>/.exec(xml.slice(pos));
        if (!close) xmlFail("malformed end tag");
        if (close[1] !== node.name) {
          throw new ToolError(`<${node.name}> is closed by </${close[1]}>.`, `<${node.name}> को </${close[1]}> ने बंद किया।`);
        }
        pos += close[0].length;
        return node;
      }
      if (xml.startsWith("<!--", pos)) {
        const end = xml.indexOf("-->", pos);
        if (end < 0) xmlFail("unterminated comment");
        node.children.push({ kind: "comment", text: xml.slice(pos + 4, end) });
        pos = end + 3;
        continue;
      }
      if (xml.startsWith("<![CDATA[", pos)) {
        const end = xml.indexOf("]]>", pos);
        if (end < 0) xmlFail("unterminated CDATA");
        node.children.push({ kind: "cdata", text: xml.slice(pos + 9, end) });
        pos = end + 3;
        continue;
      }
      if (xml.startsWith("<", pos)) {
        node.children.push(element());
        continue;
      }
      const next = xml.indexOf("<", pos);
      const stop = next < 0 ? xml.length : next;
      node.children.push({ kind: "text", text: xml.slice(pos, stop) });
      pos = stop;
    }
  };
  skipSpace();
  if (xml.startsWith("<?", pos)) {
    const end = xml.indexOf("?>", pos);
    if (end < 0) xmlFail("unterminated declaration");
    declaration = xml.slice(pos, end + 2);
    pos = end + 2;
    skipSpace();
  }
  const root = element();
  skipSpace();
  if (pos !== xml.length) xmlFail("content after the root element");
  return { declaration, root };
}

const xmlAttrText = (node: XmlElement) => node.attrs.map(([name, value]) =>
  ` ${name}="${value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;")}"`).join("");

function xmlFormat(xml: string, indentSize: number): string {
  const { declaration, root } = parseXmlDocument(xml);
  const pad = " ".repeat(indentSize);
  const lines: string[] = [];
  if (declaration) lines.push(declaration);
  const walk = (node: XmlElement, depth: number) => {
    const indent = pad.repeat(depth);
    const open = `<${node.name}${xmlAttrText(node)}`;
    const others = node.children.filter((child) => child.kind !== "text" || child.text.trim() !== "");
    if (others.length === 0) { lines.push(`${indent}${open}/>`); return; }
    if (others.length === 1 && others[0].kind === "text") {
      lines.push(`${indent}${open}>${(others[0] as XmlLeaf).text.trim()}</${node.name}>`);
      return;
    }
    lines.push(`${indent}${open}>`);
    for (const child of others) {
      if (child.kind === "text") lines.push(`${pad.repeat(depth + 1)}${child.text.trim()}`);
      else if (child.kind === "cdata") lines.push(`${pad.repeat(depth + 1)}<![CDATA[${child.text}]]>`);
      else if (child.kind === "comment") lines.push(`${pad.repeat(depth + 1)}<!--${child.text}-->`);
      else walk(child, depth + 1);
    }
    lines.push(`${indent}</${node.name}>`);
  };
  walk(root, 0);
  return lines.join("\n") + "\n";
}

const UNSAFE_KEY = /^(?:__proto__|constructor|prototype)$/;

function elementToValue(node: XmlElement): unknown {
  const text = node.children.filter((child) => child.kind === "text").map((child) => child.text).join("").trim();
  const cdata = node.children.filter((child) => child.kind === "cdata").map((child) => child.text).join("").trim();
  const content = `${text}${cdata}`.trim();
  const value: Record<string, unknown> = {};
  const set = (key: string, item: unknown) => {
    if (UNSAFE_KEY.test(key)) {
      Object.defineProperty(value, key, { value: item, enumerable: true, writable: true, configurable: true });
      return;
    }
    value[key] = item;
  };
  for (const [name, item] of node.attrs) set(`@${name}`, item);
  for (const child of node.children) {
    if (child.kind !== "element") continue;
    const existing = value[child.name];
    if (existing === undefined) set(child.name, elementToValue(child));
    else if (Array.isArray(existing)) existing.push(elementToValue(child));
    else set(child.name, [existing, elementToValue(child)]);
  }
  const hasElements = node.children.some((child) => child.kind === "element");
  if (node.attrs.length === 0 && !hasElements) return content;
  if (content !== "") set("#text", content);
  return value;
}

function xmlToJson(xml: string): string {
  const { root } = parseXmlDocument(xml);
  return JSON.stringify({ [root.name]: elementToValue(root) }, null, 2) + "\n";
}

// ---- CSS. A tokenizer small enough for real stylesheets. ----

type CssItem =
  | { kind: "decl"; prop: string; value: string }
  | { kind: "at"; text: string }
  | { kind: "comment"; text: string }
  | { kind: "rule"; selector: string; body: CssItem[] };

function parseCss(css: string): CssItem[] {
  const fail = (): never => { throw new ToolError("That CSS is malformed.", "यह CSS टूटा हुआ है।"); };
  let pos = 0;
  /** Reads up to the next top-level ; { or }, skipping over string literals. */
  const chunk = (): string => {
    let out = "";
    for (;;) {
      if (pos >= css.length) return out;
      const char = css[pos];
      if (char === '"' || char === "'") {
        const quote = char;
        out += char;
        pos += 1;
        while (pos < css.length && css[pos] !== quote) { out += css[pos]; pos += 1; }
        if (pos >= css.length) fail();
        out += quote;
        pos += 1;
        continue;
      }
      if (char === ";" || char === "{" || char === "}") return out;
      out += char;
      pos += 1;
    }
  };
  const skipSpace = () => {
    while (pos < css.length && /\s/.test(css[pos])) pos += 1;
  };
  const decl = (text: string): CssItem => {
    const colon = text.indexOf(":");
    if (colon <= 0) fail();
    return { kind: "decl", prop: text.slice(0, colon).trim(), value: text.slice(colon + 1).trim() };
  };
  const body = (): CssItem[] => {
    const items: CssItem[] = [];
    for (;;) {
      skipSpace();
      if (pos >= css.length) fail();
      if (css.startsWith("/*", pos)) {
        const end = css.indexOf("*/", pos + 2);
        if (end < 0) fail();
        items.push({ kind: "comment", text: css.slice(pos, end + 2) });
        pos = end + 2;
        continue;
      }
      const text = chunk().trim();
      skipSpace();
      if (pos >= css.length) fail();
      if (css[pos] === "}") { if (text !== "") items.push(decl(text)); pos += 1; return items; }
      if (css[pos] === ";") { pos += 1; if (text !== "") items.push(decl(text)); continue; }
      if (css[pos] === "{") { pos += 1; items.push({ kind: "rule", selector: text, body: body() }); continue; }
      fail();
    }
  };
  const items: CssItem[] = [];
  while (pos < css.length) {
    skipSpace();
    if (pos >= css.length) break;
    if (css.startsWith("/*", pos)) {
      const end = css.indexOf("*/", pos + 2);
      if (end < 0) fail();
      items.push({ kind: "comment", text: css.slice(pos, end + 2) });
      pos = end + 2;
      continue;
    }
    const text = chunk().trim();
    skipSpace();
    if (pos >= css.length) fail();
    if (css[pos] === ";") { pos += 1; if (text !== "") items.push({ kind: "at", text: `${text};` }); continue; }
    if (css[pos] === "{") { pos += 1; items.push({ kind: "rule", selector: text, body: body() }); continue; }
    fail();
  }
  return items;
}

function formatCss(css: string, mode: "pretty" | "minify", keepComments: boolean, indentSize: number): string {
  const items = parseCss(css);
  if (mode === "minify") {
    const minified = (list: CssItem[]): string => {
      let out = "";
      for (let index = 0; index < list.length; index += 1) {
        const item = list[index];
        const next = list[index + 1];
        if (item.kind === "decl") {
          out += `${item.prop}:${item.value}`;
          if (next !== undefined) out += ";";
        } else if (item.kind === "comment") {
          if (keepComments) {
            out += item.text;
            if (next !== undefined && next.kind === "decl") out += ";";
          }
        } else if (item.kind === "at") {
          out += item.text;
        } else {
          out += `${item.selector}{${minified(item.body)}}`;
        }
      }
      return out;
    };
    return minified(items);
  }
  const lines: string[] = [];
  const walk = (list: CssItem[], depth: number) => {
    const indent = " ".repeat(indentSize * depth);
    for (const item of list) {
      if (item.kind === "decl") lines.push(`${indent}${item.prop}: ${item.value};`);
      else if (item.kind === "comment") lines.push(`${indent}${item.text}`);
      else if (item.kind === "at") lines.push(`${indent}${item.text}`);
      else {
        lines.push(`${indent}${item.selector} {`);
        walk(item.body, depth + 1);
        lines.push(`${indent}}`);
      }
    }
  };
  walk(items, 0);
  return lines.join("\n") + "\n";
}
