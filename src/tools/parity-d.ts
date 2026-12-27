// Parity-wave batch D (lane-4): calculator, randomness, token estimate,
// image base64 and the JSON tree. Randomness goes through src/lib/crypto.ts
// (crypto.getRandomValues); the calculator is a hand-written recursive-descent
// parser, never eval.
import { generatePassword, uuidV4 } from "../lib/crypto.ts";
import { parseJson } from "../lib/json.ts";
import { escapeHtml, safeFileName } from "../lib/sanitize.ts";
import { choice, fileOf, num, opts, str } from "./helpers.ts";
import { ToolError, type Input, type Tool } from "./types.ts";

const INPUT = { en: "Input", hi: "इनपुट" };

const textOut = (text: string, fileName: string) => ({ kind: "text" as const, text, fileName });

// ---- calc ------------------------------------------------------------------

type Token = { kind: "number"; value: number } | { kind: "op"; value: string } | { kind: "paren"; value: "(" | ")" };

function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let at = 0;
  while (at < text.length) {
    const ch = text[at];
    if (/\s/.test(ch)) { at += 1; continue; }
    if (/[0-9.]/.test(ch)) {
      const start = at;
      while (at < text.length && /[0-9.]/.test(text[at])) at += 1;
      const raw = text.slice(start, at);
      const value = Number(raw);
      if (!Number.isFinite(value) || (raw.match(/\./g)?.length ?? 0) > 1) {
        throw new ToolError(`"${raw}" is not a number.`, `"${raw}" संख्या नहीं है।`);
      }
      tokens.push({ kind: "number", value });
      continue;
    }
    if ("+-*/%^".includes(ch)) { tokens.push({ kind: "op", value: ch }); at += 1; continue; }
    if (ch === "(" || ch === ")") { tokens.push({ kind: "paren", value: ch }); at += 1; continue; }
    throw new ToolError(`"${ch}" is not part of an arithmetic expression (use digits, + - * / % ^ and parentheses).`,
      `"${ch}" गणित व्यंजक का हिस्सा नहीं है (अंक, + - * / % ^ और कोष्ठक लिखें)।`);
  }
  return tokens;
}

/** Recursive-descent arithmetic: + - * / % ^ with parentheses and unary minus. */
function evaluate(text: string): number {
  const tokens = tokenize(text);
  let at = 0;
  const peek = () => tokens[at];
  const take = () => tokens[at++];
  const parsePrimary = (): number => {
    const token = peek();
    if (token === undefined) throw new ToolError("Incomplete expression.", "व्यंजक अधूरा है।");
    if (token.kind === "number") { take(); return token.value; }
    if (token.kind === "op" && (token.value === "-" || token.value === "+")) {
      take();
      const value = parsePrimary();
      return token.value === "-" ? -value : value;
    }
    if (token.kind === "paren" && token.value === "(") {
      take();
      const value = parseAdd();
      const close = take();
      if (close?.kind !== "paren" || close.value !== ")") {
        throw new ToolError("Missing a closing parenthesis.", "बंद कोष्ठक ग़ायब है।");
      }
      return value;
    }
    throw new ToolError(`Unexpected "${token.value}" in the expression.`, `व्यंजक में "${token.value}" अनपेक्षित है।`);
  };
  const parsePower = (): number => {
    const base = parsePrimary();
    const token = peek();
    if (token?.kind === "op" && token.value === "^") {
      take();
      return Math.pow(base, parsePower()); // right associative
    }
    return base;
  };
  const parseMul = (): number => {
    let left = parsePower();
    for (;;) {
      const token = peek();
      if (token?.kind === "op" && (token.value === "*" || token.value === "/" || token.value === "%")) {
        take();
        const right = parsePower();
        if ((token.value === "/" || token.value === "%") && right === 0) {
          throw new ToolError("Division by zero.", "शून्य से भाग।");
        }
        left = token.value === "*" ? left * right : token.value === "/" ? left / right : left % right;
        continue;
      }
      return left;
    }
  };
  const parseAdd = (): number => {
    let left = parseMul();
    for (;;) {
      const token = peek();
      if (token?.kind === "op" && (token.value === "+" || token.value === "-")) {
        take();
        left = token.value === "+" ? left + parseMul() : left - parseMul();
        continue;
      }
      return left;
    }
  };
  const result = parseAdd();
  if (at < tokens.length) {
    throw new ToolError(`Unexpected "${String(peek()?.value)}" after the expression.`, `व्यंजक के बाद "${String(peek()?.value)}" अनपेक्षित है।`);
  }
  if (!Number.isFinite(result)) throw new ToolError("The result is not a finite number.", "नतीजा परिमित संख्या नहीं है।");
  return result;
}

const pretty = (value: number): string => {
  const rounded = Math.round(value * 1e10) / 1e10;
  return String(rounded);
};

// ---- json-view -------------------------------------------------------------

const VIEW_DEPTH = 8;

/** Collapsible <details> tree; everything is escaped, depth is capped. */
function jsonTree(value: unknown, depth = 0): string {
  if (depth >= VIEW_DEPTH) return `<li class="json-leaf">… (depth limit ${VIEW_DEPTH})</li>`;
  if (value === null || typeof value !== "object") {
    const text = typeof value === "string" ? `"${escapeHtml(value)}"` : escapeHtml(String(value));
    return `<li class="json-leaf">${text}</li>`;
  }
  const entries: [string, unknown][] = Array.isArray(value)
    ? value.map((item, index) => [String(index), item] as [string, unknown])
    : Object.entries(value as object);
  const label = Array.isArray(value) ? `array (${entries.length})` : `object (${entries.length})`;
  const children = entries
    .map(([key, item]) => `<summary>&quot;${escapeHtml(key)}&quot;</summary>${jsonTree(item, depth + 1)}`)
    .join("");
  return `<details${depth === 0 ? " open" : ""}><summary>${label}</summary><ul>${children}</ul></details>`;
}

// ---- image base64 ----------------------------------------------------------

const IMAGE_MIME: Record<string, string> = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp",
  gif: "image/gif", svg: "image/svg+xml", bmp: "image/bmp",
};

const IMAGE_ACCEPT = ["jpg", "jpeg", "png", "webp", "gif", "svg", "bmp"];

const toBase64 = (bytes: Uint8Array): string => {
  let binary = "";
  const chunk = 0x8000;
  for (let at = 0; at < bytes.length; at += chunk) {
    binary += String.fromCharCode(...bytes.subarray(at, at + chunk));
  }
  return btoa(binary);
};

export const parityToolsD: Tool[] = [
  {
    id: "calc",
    name: { en: "Expression calculator", hi: "व्यंजक कैलकुलेटर" },
    summary: {
      en: "Arithmetic with + - * / % ^ and parentheses; a hand-written parser, no eval.",
      hi: "+ - * / % ^ और कोष्ठक वाला गणित; हाथ से लिखा पार्सर, eval नहीं।",
    },
    category: "dev",
    input: ["text"], output: ["text"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    fields: [{ type: "textarea", id: "text", label: INPUT, placeholder: "(2+3)*4" }],
    run: (values) => {
      const raw = str(values, "text").trim();
      if (raw === "") throw new ToolError("Enter an expression, e.g. (2+3)*4.", "व्यंजक लिखें, जैसे (2+3)*4।");
      return textOut(`= ${pretty(evaluate(raw))}`, "calc.txt");
    },
  },
  {
    id: "random",
    name: { en: "Random generator", hi: "यादृच्छिक जनरेटर" },
    summary: {
      en: "UUIDs, random integers, a pick from a list, or passwords, from the crypto source.",
      hi: "UUID, यादृच्छिक पूर्णांक, सूची से चुनाव या पासवर्ड, क्रिप्टो स्रोत से।",
    },
    category: "dev",
    input: ["text"], output: ["text"],
    engine: "browser", runsIn: "browser", network: false, status: "ready",
    fields: [
      {
        type: "select", id: "mode", label: { en: "Kind", hi: "प्रकार" }, default: "uuid",
        options: opts([
          ["uuid", "UUIDs", "UUID"], ["integers", "Random integers", "यादृच्छिक पूर्णांक"],
          ["pick", "Pick from a list", "सूची से चुनें"], ["password", "Passwords", "पासवर्ड"],
        ]),
      },
      { type: "number", id: "count", label: { en: "How many", hi: "कितने" }, default: 5, min: 1, max: 1000 },
      { type: "number", id: "min", label: { en: "Minimum (integers)", hi: "न्यूनतम (पूर्णांक)" }, default: 1 },
      { type: "number", id: "max", label: { en: "Maximum (integers)", hi: "अधिकतम (पूर्णांक)" }, default: 100 },
      { type: "number", id: "length", label: { en: "Password length", hi: "पासवर्ड लंबाई" }, default: 16, min: 8, max: 128 },
      { type: "textarea", id: "items", label: { en: "List items (pick), one per line", hi: "सूची (चुनने के लिए), हर पंक्ति में एक" }, placeholder: "alpha\nbeta\ngamma" },
    ],
    run: (values, context) => {
      const count = Math.min(Math.max(num(values, "count", 5), 1), 1000);
      const mode = choice(values, "mode", "uuid");
      const lines: string[] = [];
      if (mode === "uuid") {
        for (let index = 0; index < count; index += 1) lines.push(uuidV4());
      } else if (mode === "integers") {
        const min = Math.ceil(num(values, "min", 1));
        const max = Math.floor(num(values, "max", 100));
        if (!(max > min)) throw new ToolError("The range is empty: the maximum must be above the minimum.", "दायरा खाली है: अधिकतम न्यूनतम से ऊँचा होना चाहिए।");
        const span = max - min + 1;
        const bytes = crypto.getRandomValues(new Uint32Array(count));
        for (const byte of bytes) lines.push(String(min + (byte % span)));
      } else if (mode === "pick") {
        const items = str(values, "items").split(/\r?\n/).map((item) => item.trim()).filter(Boolean);
        if (items.length === 0) throw new ToolError("Add at least one list item to pick from.", "चुनने के लिए कम से कम एक आइटम लिखें।");
        const bytes = crypto.getRandomValues(new Uint32Array(count));
        for (const byte of bytes) lines.push(items[byte % items.length]);
      } else {
        const length = Math.min(Math.max(num(values, "length", 16), 8), 128);
        for (let index = 0; index < count; index += 1) {
          const { password } = generatePassword({ length, lower: true, upper: true, digits: true, symbols: true, avoidAmbiguous: false });
          lines.push(password);
        }
      }
      if (context.signal.aborted) throw new DOMException("Cancelled", "AbortError");
      return textOut(lines.join("\n"), "random.txt");
    },
  },
  {
    id: "token-estimate",
    name: { en: "AI token estimator", hi: "AI टोकन अनुमानक" },
    summary: {
      en: "An estimate, not a count: roughly one token per four characters, plus words and lines.",
      hi: "अनुमान, गिनती नहीं: लगभग चार अक्षर पर एक टोकन, साथ में शब्द और पंक्तियाँ।",
    },
    category: "dev",
    input: ["text"], output: ["text"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    fields: [{ type: "textarea", id: "text", label: INPUT, placeholder: "Paste the prompt to size…" }],
    run: (values) => {
      const text = str(values, "text");
      const characters = text.length;
      const words = (text.match(/\S+/g) ?? []).length;
      const lines = text === "" ? 0 : text.split(/\r?\n/).length;
      const tokens = Math.ceil(characters / 4);
      const result = [
        "estimate (chars / 4) — real tokenizers differ, especially outside English:",
        `characters: ${characters}`,
        `words: ${words}`,
        `lines: ${lines}`,
        `~${tokens} tokens`,
      ];
      return textOut(result.join("\n"), "tokens.txt");
    },
  },
  {
    id: "image-base64",
    name: { en: "Image to Base64", hi: "चित्र से Base64" },
    summary: {
      en: "A picture into a data: URL, or a data: URL back into a file; both stay on this device.",
      hi: "चित्र से data: URL, या data: URL से फ़ाइल; दोनों इसी डिवाइस पर।",
    },
    category: "dev",
    input: ["jpg", "png", "webp", "gif", "svg"], output: ["text"],
    engine: "browser", runsIn: "browser", network: false, status: "ready",
    accepts: IMAGE_ACCEPT,
    fields: [
      { type: "file", id: "file", label: { en: "Image (encode)", hi: "चित्र (एनकोड)" }, accept: IMAGE_ACCEPT },
      { type: "textarea", id: "data", label: { en: "Data URL (decode)", hi: "Data URL (डिकोड)" }, placeholder: "data:image/png;base64,…" },
      {
        type: "select", id: "direction", label: { en: "Direction", hi: "दिशा" }, default: "encode",
        options: opts([["encode", "File to data URL", "फ़ाइल से data URL"], ["decode", "Data URL to file", "data URL से फ़ाइल"]]),
      },
    ],
    memory: (values: Input) => (fileOf(values, "file")?.size ?? 0) * 2 + str(values, "data").length * 2,
    run: async (values, context) => {
      if (choice(values, "direction", "encode") === "decode") {
        const raw = str(values, "data").trim();
        const match = /^data:([a-z]+\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/i.exec(raw);
        if (!match) throw new ToolError("That is not a base64 data: URL.", "यह base64 data: URL नहीं है।");
        const mime = match[1].toLowerCase();
        const ext = Object.entries(IMAGE_MIME).find(([, value]) => value === mime)?.[0] ?? "bin";
        const bytes = Uint8Array.from(atob(match[2]), (ch) => ch.charCodeAt(0));
        if (context.signal.aborted) throw new DOMException("Cancelled", "AbortError");
        return { kind: "file" as const, blob: new Blob([bytes], { type: mime }), fileName: `decoded.${ext}` };
      }
      const file = fileOf(values, "file");
      if (!file) throw new ToolError("Choose an image first.", "पहले एक चित्र चुनें।");
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (context.signal.aborted) throw new DOMException("Cancelled", "AbortError");
      const ext = (file.name.split(".").pop() ?? "png").toLowerCase();
      const mime = IMAGE_MIME[ext] ?? file.type ?? "application/octet-stream";
      const url = `data:${mime};base64,${toBase64(bytes)}`;
      const note = bytes.length > 100_000
        ? `\n(note: about ${(url.length / 1000).toFixed(0)} KB of text — data URLs inflate a file by a third)`
        : "";
      return textOut(url + note, `${safeFileName(file.name)}.base64.txt`);
    },
  },
  {
    id: "json-view",
    name: { en: "JSON tree viewer", hi: "JSON ट्री दर्शक" },
    summary: {
      en: "A collapsible HTML tree of the JSON; escaped and depth-capped at 8.",
      hi: "JSON का मड़ने वाला HTML पेड़; एस्केप किया और 8 गहराई तक सीमित।",
    },
    category: "dev",
    input: ["json"], output: ["html"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    accepts: ["json"],
    fields: [{ type: "textarea", id: "text", label: INPUT, placeholder: '{"a":{"b":1}}' }],
    run: (values) => {
      const data = parseJson(str(values, "text"));
      return { kind: "html" as const, html: `<ul class="json-view">${jsonTree(data)}</ul>` };
    },
  },
];
