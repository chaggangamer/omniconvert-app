// Batch: static reference tables and template generators. No libraries, no
// network; everything is data plus string assembly, so the tools are live.
import type { Text } from "../strings/index.ts";
import { choice, flag, str } from "./helpers.ts";
import { ToolError, type Tool } from "./types.ts";

const textOut = (text: string, fileName?: string) => ({ kind: "text", text, fileName } as const);

// ---- Reference tables. Two columns, markdown, titles follow the language. ----

type ReferenceTable = { title: Text; rows: [string, string][] };

const REFERENCE_TABLES: Record<string, ReferenceTable> = {
  http: {
    title: { en: "HTTP status classes and common codes", hi: "HTTP स्थिति श्रेणियाँ और सामान्य कोड" },
    rows: [
      ["1xx", "Informational — request received, processing continues"],
      ["2xx", "Success"],
      ["3xx", "Redirection — the client must look elsewhere"],
      ["4xx", "Client error — the request was at fault"],
      ["5xx", "Server error — the server failed to fulfil a valid request"],
      ["200", "OK"],
      ["201", "Created"],
      ["204", "No Content"],
      ["301", "Moved Permanently"],
      ["302", "Found"],
      ["304", "Not Modified"],
      ["400", "Bad Request"],
      ["401", "Unauthorized"],
      ["403", "Forbidden"],
      ["404", "Not Found"],
      ["409", "Conflict"],
      ["410", "Gone"],
      ["415", "Unsupported Media Type"],
      ["422", "Unprocessable Content"],
      ["429", "Too Many Requests"],
      ["500", "Internal Server Error"],
      ["502", "Bad Gateway"],
      ["503", "Service Unavailable"],
      ["504", "Gateway Timeout"],
    ],
  },
  mime: {
    title: { en: "Common MIME types", hi: "सामान्य MIME प्रकार" },
    rows: [
      ["txt", "text/plain"],
      ["html", "text/html"],
      ["css", "text/css"],
      ["csv", "text/csv"],
      ["js", "text/javascript"],
      ["json", "application/json"],
      ["xml", "application/xml"],
      ["pdf", "application/pdf"],
      ["zip", "application/zip"],
      ["gz", "application/gzip"],
      ["wasm", "application/wasm"],
      ["png", "image/png"],
      ["jpg", "image/jpeg"],
      ["gif", "image/gif"],
      ["webp", "image/webp"],
      ["svg", "image/svg+xml"],
      ["ico", "image/x-icon"],
      ["mp3", "audio/mpeg"],
      ["wav", "audio/wav"],
      ["mp4", "video/mp4"],
      ["webm", "video/webm"],
      ["woff2", "font/woff2"],
    ],
  },
  entities: {
    title: { en: "HTML entities (subset)", hi: "HTML एन्टिटी (अंश)" },
    rows: [
      ["&", "&amp;"],
      ["<", "&lt;"],
      [">", "&gt;"],
      ['"', "&quot;"],
      ["'", "&#39;"],
      ["non-breaking space", "&nbsp;"],
      ["©", "&copy;"],
      ["®", "&reg;"],
      ["™", "&trade;"],
      ["…", "&hellip;"],
      ["—", "&mdash;"],
      ["–", "&ndash;"],
      ["‘", "&lsquo;"],
      ["’", "&rsquo;"],
      ["“", "&ldquo;"],
      ["”", "&rdquo;"],
      ["•", "&bull;"],
      ["·", "&middot;"],
      ["°", "&deg;"],
      ["±", "&plusmn;"],
      ["×", "&times;"],
      ["÷", "&divide;"],
      ["€", "&euro;"],
      ["£", "&pound;"],
      ["¥", "&yen;"],
      ["§", "&sect;"],
      ["←", "&larr;"],
      ["→", "&rarr;"],
    ],
  },
  keys: {
    title: { en: "Keyboard key names", hi: "कीबोर्ड कुंजी नाम" },
    rows: [
      ["Enter", "Return key"],
      ["Tab", "Advance focus"],
      ["Escape", "Cancel or close (event.key: \"Escape\")"],
      [" ", "Space (event.key is a single space)"],
      ["Backspace", "Delete backwards"],
      ["Delete", "Delete forwards"],
      ["Insert", "Toggle insert mode"],
      ["Home", "Start of line or document"],
      ["End", "End of line or document"],
      ["PageUp", "One page up"],
      ["PageDown", "One page down"],
      ["ArrowUp", "Up arrow"],
      ["ArrowDown", "Down arrow"],
      ["ArrowLeft", "Left arrow"],
      ["ArrowRight", "Right arrow"],
      ["Shift", "Modifier: Shift"],
      ["Control", "Modifier: Ctrl"],
      ["Alt", "Modifier: Alt or Option"],
      ["Meta", "Modifier: Windows or Command"],
      ["CapsLock", "Capital letters lock"],
      ["NumLock", "Number pad lock"],
      ["F1 - F12", "Function keys (\"F1\", \"F2\", …)"],
    ],
  },
};

// ---- gitignore presets. Fixed section order; each block is plain lines. ----

const GITIGNORE_PRESETS: [string, string[]][] = [
  ["Node", ["node_modules/", "dist/", "build/", "coverage/", "*.tsbuildinfo", "npm-debug.log*", "yarn-debug.log*", "yarn-error.log*", ".npm", ".env", ".env.*", "!.env.example"]],
  ["Python", ["__pycache__/", "*.py[cod]", "*.egg-info/", ".eggs/", "build/", "dist/", ".venv/", "venv/", ".pytest_cache/", ".mypy_cache/", ".ruff_cache/", ".coverage", "htmlcov/"]],
  ["Rust", ["/target", "**/*.rs.bk"]],
  ["macOS", [".DS_Store", ".AppleDouble", ".LSOverride", "._*", "Icon?", ".Spotlight-V100", ".Trashes", ".fseventsd"]],
  ["Windows", ["Thumbs.db", "Thumbs.db:encryptable", "ehthumbs.db", "Desktop.ini", "$RECYCLE.BIN/", "*.lnk"]],
  ["VS", [".vs/", ".vscode/", "*.user", "*.suo", "*.sdf", "*.ncb"]],
  ["OneDrive / Office", ["~$*", ".~lock.*", "*.tmp"]],
];

const GITIGNORE_FIELDS: { id: string; en: string; hi: string }[] = [
  { id: "node", en: "Node", hi: "Node" },
  { id: "python", en: "Python", hi: "Python" },
  { id: "rust", en: "Rust", hi: "Rust" },
  { id: "macos", en: "macOS", hi: "macOS" },
  { id: "windows", en: "Windows", hi: "Windows" },
  { id: "vs", en: "Visual Studio / VS Code", hi: "Visual Studio / VS Code" },
  { id: "onedrive", en: "OneDrive / Office", hi: "OneDrive / Office" },
];

function buildGitignore(values: Record<string, unknown>): string {
  const chosen = GITIGNORE_PRESETS.filter((_preset, index) => flag(values, GITIGNORE_FIELDS[index].id));
  if (chosen.length === 0) {
    throw new ToolError("Pick at least one preset.", "कम से कम एक प्रीसेट चुनें।");
  }
  const sections = chosen.map(([name, lines]) => [`# ${name}`, ...lines]);
  return sections.map((lines) => lines.join("\n")).join("\n\n") + "\n";
}

// ---- README skeleton. Sections appear only when their input is non-empty. ----

function buildReadme(values: Record<string, unknown>): string {
  const name = str(values, "name").trim();
  if (name === "") throw new ToolError("Enter the project name.", "प्रोजेक्ट का नाम लिखें।");
  const description = str(values, "description").trim();
  const features = str(values, "features").split("\n")
    .map((line) => line.trim().replace(/^[-*]\s*/, "")).filter((line) => line !== "");
  const install = str(values, "install").trim();
  const usage = str(values, "usage").replace(/\s+$/, "");
  const licence = str(values, "licence").trim();
  const parts: string[] = [`# ${name}`, ""];
  if (description !== "") parts.push(description, "");
  if (features.length > 0) {
    parts.push("## Features", "", ...features.map((line) => `- ${line}`), "");
  }
  if (install !== "") parts.push("## Install", "", "```sh", install, "```", "");
  if (usage !== "") parts.push("## Usage", "", "```", usage, "```", "");
  if (licence !== "") parts.push("## Licence", "", licence, "");
  return parts.join("\n");
}

// ---- Conventional commit message. ----

const COMMIT_TYPES = [
  ["feat", "feat"], ["fix", "fix"], ["docs", "docs"], ["style", "style"],
  ["refactor", "refactor"], ["perf", "perf"], ["test", "test"], ["build", "build"],
  ["ci", "ci"], ["chore", "chore"], ["revert", "revert"],
] as const;

function buildCommit(values: Record<string, unknown>): string {
  const type = choice(values, "type", "feat");
  const scope = str(values, "scope").trim();
  const subject = str(values, "subject").trim().replace(/\.+$/, "");
  if (subject === "") throw new ToolError("Enter a subject line.", "विषय पंक्ति लिखें।");
  const body = str(values, "body").trim();
  const breaking = str(values, "breakingText").trim();
  const header = scope === "" ? `${type}: ${subject}` : `${type}(${scope}): ${subject}`;
  const parts = [header];
  if (body !== "") parts.push("", body);
  if (flag(values, "breaking") && breaking !== "") parts.push("", `BREAKING CHANGE: ${breaking}`);
  return parts.join("\n") + "\n";
}

export const generatorTools: Tool[] = [
  {
    id: "reference",
    name: { en: "Reference tables", hi: "संदर्भ तालिकाएँ" },
    summary: {
      en: "HTTP statuses, MIME types, HTML entities and key names, offline.",
      hi: "HTTP स्थितियाँ, MIME प्रकार, HTML एन्टिटी और कुंजी नाम, ऑफ़लाइन।",
    },
    category: "design",
    input: ["text"], output: ["text"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    fields: [
      {
        type: "select", id: "table", label: { en: "Table", hi: "तालिका" }, default: "http",
        options: [
          { value: "http", label: { en: "HTTP statuses", hi: "HTTP स्थितियाँ" } },
          { value: "mime", label: { en: "MIME types", hi: "MIME प्रकार" } },
          { value: "entities", label: { en: "HTML entities", hi: "HTML एन्टिटी" } },
          { value: "keys", label: { en: "Keyboard keys", hi: "कीबोर्ड कुंजियाँ" } },
        ],
      },
    ],
    run: (values, context) => {
      const table = REFERENCE_TABLES[choice(values, "table", "http")] ?? REFERENCE_TABLES.http;
      const item = context.lang === "hi" ? "वस्तु" : "Item";
      const meaning = context.lang === "hi" ? "अर्थ" : "Meaning";
      const rows = table.rows.map(([term, meaningText]) => `| ${term} | ${meaningText} |`);
      return textOut([table.title[context.lang], "", `| ${item} | ${meaning} |`, "| --- | --- |", ...rows].join("\n") + "\n");
    },
  },
  {
    id: "gitignore",
    name: { en: "gitignore generator", hi: "gitignore बनाएँ" },
    summary: {
      en: "Merge preset blocks for your stack into one .gitignore.",
      hi: "अपने स्टैक के प्रीसेट ब्लॉक एक .gitignore में जोड़ें।",
    },
    category: "dev",
    input: ["text"], output: ["gitignore"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    fields: GITIGNORE_FIELDS.map((field) => ({
      type: "toggle" as const, id: field.id, label: { en: field.en, hi: field.hi }, default: false,
    })),
    run: (values) => textOut(buildGitignore(values), ".gitignore"),
  },
  {
    id: "readme-generator",
    name: { en: "README generator", hi: "README बनाएँ" },
    summary: {
      en: "A clean README skeleton from the fields you fill; empty sections are left out.",
      hi: "भरे गए फ़ील्ड से साफ़ README ढाँचा; खाली भाग छूट जाते हैं।",
    },
    category: "dev",
    input: ["text"], output: ["md"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    fields: [
      { type: "text", id: "name", label: { en: "Project name", hi: "प्रोजेक्ट नाम" }, placeholder: "OmniConvert" },
      { type: "text", id: "description", label: { en: "One-line description", hi: "एक पंक्ति विवरण" }, placeholder: "Local-first browser toolbox." },
      { type: "textarea", id: "features", label: { en: "Features (one per line)", hi: "विशेषताएँ (हर लाइन में एक)" }, placeholder: "Fast\nOffline" },
      { type: "text", id: "install", label: { en: "Install command", hi: "इंस्टॉल कमांड" }, placeholder: "npm i omni" },
      { type: "textarea", id: "usage", label: { en: "Usage snippet", hi: "उपयोग कोड" }, placeholder: "import { convert } from 'omni'" },
      { type: "text", id: "licence", label: { en: "Licence", hi: "लाइसेंस" }, placeholder: "MIT" },
    ],
    run: (values) => textOut(buildReadme(values), "README.md"),
  },
  {
    id: "commit-generator",
    name: { en: "Commit message writer", hi: "कमिट संदेश लिखें" },
    summary: {
      en: "Conventional commit from type, scope, subject, body and breaking note.",
      hi: "टाइप, स्कोप, विषय, बॉडी और ब्रेकिंग नोट से कन्वेंशनल कमिट।",
    },
    category: "dev",
    input: ["text"], output: ["text"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    fields: [
      { type: "select", id: "type", label: { en: "Type", hi: "प्रकार" }, default: "feat", options: COMMIT_TYPES.map(([value, en]) => ({ value, label: { en, hi: en } })) },
      { type: "text", id: "scope", label: { en: "Scope (optional)", hi: "स्कोप (वैकल्पिक)" }, placeholder: "api" },
      { type: "text", id: "subject", label: { en: "Subject", hi: "विषय" }, placeholder: "add retry to uploads" },
      { type: "textarea", id: "body", label: { en: "Body (optional)", hi: "बॉडी (वैकल्पिक)" }, placeholder: "Retries twice with backoff." },
      { type: "toggle", id: "breaking", label: { en: "Has breaking changes", hi: "ब्रेकिंग बदलाव हैं" }, default: false },
      { type: "text", id: "breakingText", label: { en: "Breaking change note", hi: "ब्रेकिंग बदलाव नोट" }, placeholder: "The old client option is gone." },
    ],
    run: (values) => textOut(buildCommit(values)),
  },
];
