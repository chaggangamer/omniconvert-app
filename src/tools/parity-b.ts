// Parity-wave batch B (lane-4): URL, JSONPath, headers, string escaping and
// hex dumps. The JSONPath subset lives in src/lib/json-path.ts.
import { queryJsonPath } from "../lib/json-path.ts";
import { parseJson } from "../lib/json.ts";
import { safeFileName } from "../lib/sanitize.ts";
import { decodeEntities } from "../lib/tables.ts";
import { choice, fileOf, num, opts, str } from "./helpers.ts";
import { ToolError, type Input, type Tool } from "./types.ts";

const INPUT = { en: "Input", hi: "इनपुट" };

const textOut = (text: string, fileName: string) => ({ kind: "text" as const, text, fileName });

const jsonOut = (value: unknown) => textOut(JSON.stringify(value, null, 2) + "\n", "result.json");

const escapeOptions = opts([
  ["json", "JSON", "JSON"], ["html", "HTML", "HTML"], ["url", "URL", "URL"],
  ["regex", "Regex", "रेगेक्स"], ["sql", "SQL string", "SQL स्ट्रिंग"],
]);
const directionOptions = opts([["escape", "Escape", "एस्केप करें"], ["unescape", "Unescape", "अनएस्केप"]]);

const HTML_ESCAPES: Record<string, string> = {
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
};

/** Escape or unescape one text in the chosen flavour; throws on bad input. */
function escapeText(text: string, mode: string, direction: string): string {
  if (direction === "escape") {
    if (mode === "json") return JSON.stringify(text);
    if (mode === "html") return text.replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch]);
    if (mode === "url") return encodeURIComponent(text);
    if (mode === "regex") return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return `'${text.replace(/'/g, "''")}'`;
  }
  if (mode === "json") {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new ToolError("That is not a valid escaped JSON string.", "यह मान्य एस्केप की हुई JSON स्ट्रिंग नहीं है।");
    }
    if (typeof parsed !== "string") {
      throw new ToolError("That is not a quoted JSON string.", "यह कोट की हुई JSON स्ट्रिंग नहीं है।");
    }
    return parsed;
  }
  if (mode === "html") return decodeEntities(text);
  if (mode === "url") {
    try {
      return decodeURIComponent(text);
    } catch {
      throw new ToolError("That is not a valid URL-escaped string.", "यह मान्य URL-एस्केप स्ट्रिंग नहीं है।");
    }
  }
  if (mode === "regex") return text.replace(/\\([.*+?^${}()|[\]\\])/g, "$1");
  // SQL: unwrap one pair of quotes, then collapse doubled quotes.
  const inner = text.startsWith("'") && text.endsWith("'") && text.length >= 2 ? text.slice(1, -1) : text;
  return inner.replace(/''/g, "'");
}

const HEX_ROW = 16;

/** Classic offset | hex | ASCII dump over the first `limit` bytes. */
function hexDump(bytes: Uint8Array, limit: number): string {
  const lines: string[] = [];
  const shown = bytes.subarray(0, limit);
  for (let at = 0; at < shown.length; at += HEX_ROW) {
    const slice = shown.subarray(at, at + HEX_ROW);
    const hex = Array.from(slice, (byte) => byte.toString(16).padStart(2, "0"));
    const hexPart = (hex.slice(0, 8).join(" ") + "  " + hex.slice(8).join(" ")).padEnd(49, " ");
    const ascii = Array.from(slice, (byte) =>
      byte >= 0x20 && byte <= 0x7e ? String.fromCharCode(byte) : ".").join("");
    lines.push(at.toString(16).padStart(8, "0") + "  " + hexPart + "  |" + ascii + "|");
  }
  if (bytes.length > shown.length) lines.push("(" + (bytes.length - shown.length) + " more bytes not shown)");
  return lines.join("\n");
}

const HEX_ACCEPT = ["bin", "dat", "txt", "json", "csv", "xml", "html", "jpg", "jpeg", "png", "gif", "webp", "pdf", "zip", "wav", "mp3"];

export const parityToolsB: Tool[] = [
  {
    id: "url-parse",
    name: { en: "URL parser", hi: "URL पार्स करें" },
    summary: {
      en: "Every URL part on its own line, plus the query parameters as a table.",
      hi: "URL के हिस्से अलग-अलग पंक्तियों में, और क्वेरी पैरामीटर तालिका में।",
    },
    category: "dev",
    input: ["text"], output: ["text"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    fields: [{ type: "textarea", id: "text", label: INPUT, placeholder: "https://example.com/a?x=1" }],
    run: (values) => {
      const text = str(values, "text").trim();
      let url: URL;
      try {
        url = new URL(text);
      } catch {
        throw new ToolError("That is not a valid URL.", "यह मान्य URL नहीं है।");
      }
      const lines = [
        "protocol: " + url.protocol,
        "username: " + url.username,
        "password: " + url.password,
        "host: " + url.host,
        "hostname: " + url.hostname,
        "port: " + (url.port || "(default)"),
        "path: " + url.pathname,
        "query: " + (url.search || "(none)"),
        "hash: " + (url.hash || "(none)"),
        "origin: " + url.origin,
      ];
      const params = [...url.searchParams.entries()];
      lines.push("", params.length === 0 ? "Query parameters: (none)" : "Query parameters (" + params.length + "):");
      for (const [name, value] of params) lines.push(name + " = " + value);
      return textOut(lines.join("\n"), "url.txt");
    },
  },
  {
    id: "query-json",
    name: { en: "JSONPath query", hi: "JSONPath क्वेरी" },
    summary: {
      en: "Pulls values with a JSONPath subset: dot paths, [index], [*] and [?(@.x>2)] filters.",
      hi: "JSONPath अंश से मान निकालता है: डॉट पथ, [index], [*] और [?(@.x>2)] फ़िल्टर।",
    },
    category: "dev",
    input: ["json"], output: ["json"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    accepts: ["json"],
    fields: [
      { type: "textarea", id: "text", label: INPUT, placeholder: '{"items":[{"price":5}]}' },
      { type: "textarea", id: "path", label: { en: "Path", hi: "पथ" }, placeholder: "$.items[?(@.price>2)]" },
    ],
    run: (values) => {
      const data = parseJson(str(values, "text"));
      let matches: unknown[];
      try {
        matches = queryJsonPath(data, str(values, "path"));
      } catch (error) {
        const message = error instanceof Error ? error.message : "The path is not supported.";
        throw new ToolError("The path is not valid. " + message, "पथ मान्य नहीं है। यह इंजन सरल JSONPath अंश जानता है।");
      }
      return jsonOut(matches);
    },
  },
  {
    id: "headers-parse",
    name: { en: "HTTP headers parser", hi: "HTTP हेडर पार्स करें" },
    summary: {
      en: "A header block into a JSON object or curl -H lines; folded lines joined.",
      hi: "हेडर ब्लॉक से JSON ऑब्जेक्ट या curl -H पंक्तियाँ; मोड़ी गई पंक्तियाँ जुड़ती हैं।",
    },
    category: "dev",
    input: ["text"], output: ["json", "text"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    fields: [
      { type: "textarea", id: "text", label: INPUT, placeholder: "Content-Type: text/html\nSet-Cookie: a=1;" },
      {
        type: "select", id: "mode", label: { en: "Output", hi: "आउटपुट" }, default: "object",
        options: opts([["object", "JSON object", "JSON ऑब्जेक्ट"], ["curl", "curl -H lines", "curl -H पंक्तियाँ"]]),
      },
    ],
    run: (values) => {
      const headers = new Map<string, string>();
      for (const raw of str(values, "text").split(/\r?\n/)) {
        if (raw.trim() === "") continue;
        if (/^[ \t]/.test(raw)) {
          const last = [...headers.entries()].pop();
          if (last === undefined) throw new ToolError("The first line cannot be a continuation.", "पहली पंक्ति जारी (continuation) नहीं हो सकती।");
          headers.set(last[0], last[1] + " " + raw.trim());
          continue;
        }
        const colon = raw.indexOf(":");
        if (colon < 1) {
          throw new ToolError('"' + raw.trim() + '" is not a "Name: value" line.', '"' + raw.trim() + '" कोई "Name: value" पंक्ति नहीं है।');
        }
        headers.set(raw.slice(0, colon).trim(), raw.slice(colon + 1).trim());
      }
      const entries = [...headers.entries()];
      if (entries.length === 0) throw new ToolError("Add at least one header line.", "कम से कम एक हेडर पंक्ति लिखें।");
      if (choice(values, "mode", "object") === "curl") {
        return textOut(entries.map(([name, value]) => "-H '" + name + ": " + value + "'").join("\n"), "headers.sh");
      }
      return jsonOut(Object.fromEntries(entries));
    },
  },
  {
    id: "string-escape",
    name: { en: "String escaper", hi: "स्ट्रिंग एस्केप" },
    summary: {
      en: "Escape or unescape text as JSON, HTML, URL, regex or a SQL string.",
      hi: "टेक्स्ट को JSON, HTML, URL, रेगेक्स या SQL स्ट्रिंग की तरह एस्केप या अनएस्केप करें।",
    },
    category: "dev",
    input: ["text"], output: ["text"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    fields: [
      { type: "textarea", id: "text", label: INPUT, placeholder: 'quote " and <tag>' },
      { type: "select", id: "mode", label: { en: "Flavour", hi: "प्रकार" }, default: "json", options: escapeOptions },
      { type: "select", id: "direction", label: { en: "Direction", hi: "दिशा" }, default: "escape", options: directionOptions },
    ],
    run: (values) => textOut(
      escapeText(str(values, "text"), choice(values, "mode", "json"), choice(values, "direction", "escape")),
      "escaped.txt"),
  },
  {
    id: "hex-view",
    name: { en: "Hex viewer", hi: "हेक्स दर्शक" },
    summary: {
      en: "Offsets, hex pairs and an ASCII gutter for the first bytes of a file.",
      hi: "फ़ाइल के शुरुआती बाइटों के लिए ऑफ़सेट, हेक्स और ASCII स्तंभ।",
    },
    category: "dev",
    input: ["file"], output: ["text"],
    engine: "browser", runsIn: "browser", network: false, status: "ready",
    accepts: HEX_ACCEPT,
    fields: [
      { type: "file", id: "file", label: { en: "File", hi: "फ़ाइल" }, accept: HEX_ACCEPT },
      { type: "number", id: "limit", label: { en: "Bytes to show", hi: "दिखाने के बाइट" }, default: 512, min: 1, max: 65536 },
    ],
    memory: (values: Input) => Math.min(num(values, "limit", 512), 65536) * 4 + (fileOf(values, "file")?.size ?? 0),
    run: async (values, context) => {
      const file = fileOf(values, "file");
      if (!file) throw new ToolError("Choose a file first.", "पहले एक फ़ाइल चुनें।");
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (context.signal.aborted) throw new DOMException("Cancelled", "AbortError");
      if (bytes.length === 0) throw new ToolError("That file is empty.", "यह फ़ाइल खाली है।");
      return textOut(hexDump(bytes, num(values, "limit", 512)), safeFileName(file.name) + ".hex.txt");
    },
  },
];
