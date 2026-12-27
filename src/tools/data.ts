// Batch: data. JSON, CSV, YAML, TypeScript types, JWT, Markdown and diff.
// All pure and instant, so they re-run as the input changes.
import { validateSchemaSubset, unsupportedSchemaError } from "../lib/json-schema.ts";
import { CronExpressionParser } from "cron-parser";
import { diffLines, formatDiff } from "../lib/diff.ts";
import { parse as tomlParse, stringify as tomlStringify } from "smol-toml";
import { parse as yamlParse, stringify as yamlStringify } from "yaml";
import {
  csvToJson, decodeJwt, formatJson, jsonToCsv, jsonToTypes, jsonToYaml, parseJson,
} from "../lib/json.ts";
import { markdownToHtml } from "../lib/markdown.ts";
import { choice, flag, num, opts, str } from "./helpers.ts";
import { ToolError, type Tool } from "./types.ts";

const INPUT = { en: "Input", hi: "इनपुट" };
const LEFT = { en: "Before", hi: "पहले" };
const RIGHT = { en: "After", hi: "बाद में" };
const MODE = { en: "Mode", hi: "मोड" };
const DELIMITER = { en: "Delimiter", hi: "विभाजक" };

const textOut = (text: string, fileName?: string) => ({ kind: "text", text, fileName } as const);

const jsonOut = (value: unknown) => textOut(JSON.stringify(value, null, 2) + "\n");

const delimiterOptions = opts([
  [",", "Comma", "कोमा"], [";", "Semicolon", "सेमीकोलन"], ["\t", "Tab", "टैब"], ["|", "Pipe", "पाइप"],
]);

export const dataTools: Tool[] = [
  {
    id: "json-format",
    name: { en: "JSON format", hi: "JSON सज्जा" },
    summary: { en: "Pretty-print, minify, sort keys, and get told what is broken.", hi: "सजाएँ, छोटा करें, कुंजियाँ क्रमें और ग़लती बताएँ।" },
    category: "dev",
    input: ["json"], output: ["json"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    accepts: ["json"],
    fields: [
      { type: "textarea", id: "text", label: INPUT, placeholder: '{"name":"Ada","year":1815}' },
      {
        type: "select", id: "mode", label: MODE, default: "pretty",
        options: opts([["pretty", "Pretty", "सजी हुई"], ["minify", "Minified", "छोटी"]]),
      },
      {
        type: "select", id: "indent", label: { en: "Indent", hi: "इंडेंट" }, default: "2",
        options: opts([["2", "2 spaces", "2 स्पेस"], ["4", "4 spaces", "4 स्पेस"]]),
      },
      { type: "toggle", id: "sort", label: { en: "Sort keys", hi: "कुंजियाँ क्रम में" }, default: false },
    ],
    run: (values) => textOut(formatJson(str(values, "text"),
      num(values, "indent", 2), flag(values, "sort"), choice(values, "mode", "pretty") === "minify")),
  },
  {
    id: "csv-json",
    name: { en: "CSV to JSON", hi: "CSV से JSON" },
    summary: { en: "Quoted fields, embedded newlines and a header row handled.", hi: "कोटेड फ़ील्ड, बीच में नई लाइन और हेडर वाली पहली पंक्ति संभाली जाती है।" },
    category: "dev",
    input: ["csv"], output: ["json"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    accepts: ["csv"],
    fields: [
      { type: "textarea", id: "text", label: INPUT, placeholder: "name,year\nAda,1815" },
      { type: "select", id: "delimiter", label: DELIMITER, default: ",", options: delimiterOptions },
      { type: "toggle", id: "headers", label: { en: "First row is a header", hi: "पहली पंक्ति हेडर है" }, default: true },
    ],
    run: (values) => jsonOut(csvToJson(str(values, "text"),
      choice(values, "delimiter", ","), flag(values, "headers"))),
  },
  {
    id: "json-csv",
    name: { en: "JSON to CSV", hi: "JSON से CSV" },
    summary: { en: "An array of objects becomes a table; columns are merged.", hi: "वस्तुओं की सूची तालिका बनती है; कॉलम मिला दिए जाते हैं।" },
    category: "dev",
    input: ["json"], output: ["csv"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    accepts: ["json"],
    fields: [
      { type: "textarea", id: "text", label: INPUT, placeholder: '[{"name":"Ada","year":1815}]' },
      { type: "select", id: "delimiter", label: DELIMITER, default: ",", options: delimiterOptions },
    ],
    run: (values) => textOut(jsonToCsv(parseJson(str(values, "text")), choice(values, "delimiter", ",")), "table.csv"),
  },
  {
    id: "json-types",
    name: { en: "JSON to types", hi: "JSON से टाइप" },
    summary: { en: "TypeScript interfaces inferred from a sample.", hi: "नमूने से TypeScript इंटरफ़ेस बनते हैं।" },
    category: "dev",
    input: ["json"], output: ["ts"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    accepts: ["json"],
    fields: [
      { type: "textarea", id: "text", label: INPUT, placeholder: '{"user":{"name":"Ada","tags":["math"]}}' },
      { type: "text", id: "name", label: { en: "Root type name", hi: "मूल टाइप का नाम" }, placeholder: "Root" },
    ],
    run: (values) => {
      const name = str(values, "name").trim() || "Root";
      return textOut(jsonToTypes(parseJson(str(values, "text")), name), "types.ts");
    },
  },
  {
    id: "json-yaml",
    name: { en: "JSON to YAML", hi: "JSON से YAML" },
    summary: { en: "Block-style YAML; tricky values are quoted.", hi: "ब्लॉक-शैली YAML; उलझा देने वाले मान कोट होते हैं।" },
    category: "dev",
    input: ["json"], output: ["yaml"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    accepts: ["json", "yaml"],
    fields: [
      { type: "textarea", id: "text", label: INPUT, placeholder: '{"name":"Ada","tags":["math"]}' },
    ],
    run: (values) => textOut(jsonToYaml(parseJson(str(values, "text"))), "data.yaml"),
  },
  {
    id: "jwt-decode",
    name: { en: "JWT decode", hi: "JWT डिकोड" },
    summary: { en: "Reads header and payload. It does not verify the signature.", hi: "हेडर और पेलोड पढ़ता है। हस्ताक्षर जाँचा नहीं जाता।" },
    category: "dev",
    input: ["txt"], output: ["text"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    accepts: ["jwt"],
    fields: [
      { type: "textarea", id: "text", label: INPUT, placeholder: "eyJhbGciOi..." },
    ],
    run: (values, context) => {
      const decoded = decodeJwt(str(values, "text"));
      const note = context.lang === "hi"
        ? "हस्ताक्षर यहाँ जाँचा नहीं जाता।"
        : "The signature is not checked here.";
      return textOut([
        `HEADER\n${JSON.stringify(decoded.header, null, 2)}`,
        `PAYLOAD\n${JSON.stringify(decoded.payload, null, 2)}`,
        `SIGNATURE\n${decoded.signature || "(empty)"}`,
        note,
      ].join("\n\n"));
    },
  },
  {
    id: "markdown-preview",
    name: { en: "Markdown preview", hi: "Markdown पूर्वावलोकन" },
    summary: { en: "Rendered and escaped; scripts and handlers never survive.", hi: "रेंडर और एस्केप दोनों; स्क्रिप्ट और हैंडलर कभी नहीं बचते।" },
    category: "dev",
    input: ["md", "markdown"], output: ["html"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    accepts: ["md", "markdown"],
    fields: [
      { type: "textarea", id: "text", label: INPUT, placeholder: "# Heading\n\nSome **bold** text." },
    ],
    run: (values) => ({ kind: "html", html: markdownToHtml(str(values, "text")), fileName: "page.html" } as const),
  },
  {
    id: "diff",
    name: { en: "Text diff", hi: "टेक्स्ट अंतर" },
    summary: { en: "Line-by-line differences between two texts.", hi: "दो टेक्स्ट का लाइन-दर-लाइन अंतर।" },
    category: "dev",
    input: ["txt"], output: ["text"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    fields: [
      { type: "textarea", id: "left", label: LEFT, placeholder: "old version" },
      { type: "textarea", id: "right", label: RIGHT, placeholder: "new version" },
    ],
    run: (values) => textOut(formatDiff(diffLines(str(values, "left"), str(values, "right")))),
  },
  {
    id: "yaml-format",
    name: { en: "YAML format", hi: "YAML सज्जा" },
    summary: { en: "Validate, pretty-print or compact YAML.", hi: "YAML जाँचें, सजाएँ या छोटा करें।" },
    category: "dev",
    input: ["yaml", "yml"], output: ["yaml"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    accepts: ["yaml", "yml"],
    fields: [
      { type: "textarea", id: "text", label: INPUT, placeholder: "name: Ada\ntags: [math]" },
      {
        type: "select", id: "mode", label: MODE, default: "pretty",
        options: opts([["pretty", "Pretty", "सजी हुई"], ["minify", "Minified", "छोटी"]]),
      },
    ],
    run: (values) => {
      let parsed: unknown;
      try {
        parsed = yamlParse(str(values, "text"));
      } catch (error) {
        throw new ToolError(`Not valid YAML. ${error instanceof Error ? error.message : ""}`.trim(), "मान्य YAML नहीं है।");
      }
      const doc = yamlStringify(parsed, choice(values, "mode", "pretty") === "minify" ? { indent: 1, lineWidth: 0 } : undefined);
      return textOut(doc.endsWith("\n") ? doc : `${doc}\n`);
    },
  },
  {
    id: "yaml-json",
    name: { en: "YAML to JSON", hi: "YAML से JSON" },
    summary: { en: "Parse YAML and show it as JSON.", hi: "YAML पढ़कर JSON दिखाता है।" },
    category: "dev",
    input: ["yaml", "yml"], output: ["json"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    accepts: ["yaml", "yml"],
    fields: [{ type: "textarea", id: "text", label: INPUT, placeholder: "name: Ada" }],
    run: (values) => {
      try {
        return jsonOut(yamlParse(str(values, "text")));
      } catch (error) {
        throw new ToolError(`Not valid YAML. ${error instanceof Error ? error.message : ""}`.trim(), "मान्य YAML नहीं है।");
      }
    },
  },
  {
    id: "toml-format",
    name: { en: "TOML format", hi: "TOML सज्जा" },
    summary: { en: "Validate and rewrite TOML.", hi: "TOML जाँचें और दोबारा लिखें।" },
    category: "dev",
    input: ["toml"], output: ["toml"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    accepts: ["toml"],
    fields: [{ type: "textarea", id: "text", label: INPUT, placeholder: "name = \"Ada\"" }],
    run: (values) => {
      let parsed: unknown;
      try {
        parsed = tomlParse(str(values, "text"));
      } catch (error) {
        throw new ToolError(`Not valid TOML. ${error instanceof Error ? error.message : ""}`.trim(), "मान्य TOML नहीं है।");
      }
      return textOut(tomlStringify(parsed as Record<string, unknown>));
    },
  },
  {
    id: "toml-json",
    name: { en: "TOML to JSON", hi: "TOML से JSON" },
    summary: { en: "Parse TOML and show it as JSON.", hi: "TOML पढ़कर JSON दिखाता है।" },
    category: "dev",
    input: ["toml"], output: ["json"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    accepts: ["toml"],
    fields: [{ type: "textarea", id: "text", label: INPUT, placeholder: "name = \"Ada\"" }],
    run: (values) => {
      try {
        return jsonOut(tomlParse(str(values, "text")));
      } catch (error) {
        throw new ToolError(`Not valid TOML. ${error instanceof Error ? error.message : ""}`.trim(), "मान्य TOML नहीं है।");
      }
    },
  },
  {
    id: "json-schema",
    name: { en: "JSON Schema check", hi: "JSON Schema जाँच" },
    summary: {
      en: "Checks a JSON value against a draft-07 schema subset; errors quote the path. Unusual keywords are refused, not ignored.",
      hi: "JSON को draft-07 स्कीमा-अंश से जाँचता है; ग़लती पथ के साथ। असमर्थित कीवर्ड ठुकराए जाते हैं।",
    },
    category: "dev",
    input: ["json"], output: ["text"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    accepts: ["json"],
    fields: [
      { type: "textarea", id: "schema", label: { en: "Schema", hi: "स्कीमा" }, placeholder: '{"type":"object","required":["id"]}' },
      { type: "textarea", id: "data", label: { en: "JSON to check", hi: "जाँचने का JSON" }, placeholder: '{"id": 1}' },
    ],
    run: (values) => {
      let schema: unknown;
      let data: unknown;
      try {
        schema = JSON.parse(str(values, "schema"));
        data = JSON.parse(str(values, "data"));
      } catch (error) {
        throw new ToolError(`Schema and data must be valid JSON. ${error instanceof Error ? error.message : ""}`.trim(), "स्कीमा और डेटा मान्य JSON होने चाहिए।");
      }
      // A hand-written draft-07 subset (see src/lib/json-schema.ts): ajv
      // compiles with `new Function`, which the site CSP blocks.
      let errors: string[];
      try {
        errors = validateSchemaSubset(schema, data);
      } catch (error) {
        if (error instanceof unsupportedSchemaError) {
          throw new ToolError(
            `The schema itself is not valid. ${error.message}`,
            "स्कीमा ही मान्य नहीं है। यह जाँचक इस्तेमाल किए गए कीवर्ड को नहीं जानता।",
          );
        }
        throw new ToolError(`The schema itself is not valid. ${error instanceof Error ? error.message : ""}`.trim(), "स्कीमा ही मान्य नहीं है।");
      }
      if (errors.length === 0) return textOut("Valid.");
      return textOut(["Invalid.", ...errors].join("\n"));
    },
  },
  {
    id: "cron",
    name: { en: "Cron reader", hi: "Cron पाठक" },
    summary: { en: "Shows the next five runs of a cron expression.", hi: "cron अभिव्यक्ति की अगली पाँच समय-सीमाएँ।" },
    category: "dev",
    input: ["text"], output: ["text"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    fields: [
      { type: "text", id: "expression", label: { en: "Cron expression", hi: "cron अभिव्यक्ति" }, placeholder: "*/5 * * * *" },
    ],
    run: (values) => {
      let parsed: { next: () => { toDate: () => Date } };
      try {
        parsed = CronExpressionParser.parse(str(values, "expression").trim(), { currentDate: new Date("2026-01-01T00:00:00Z") });
      } catch (error) {
        throw new ToolError(`Not a valid cron expression. ${error instanceof Error ? error.message : ""}`.trim(), "यह मान्य cron अभिव्यक्ति नहीं है।");
      }
      const runs = [1, 2, 3, 4, 5].map(() => parsed.next().toDate().toISOString());
      return textOut(["Next runs (counted from 2026-01-01 UTC, so results are checkable):", ...runs].join("\n"));
    },
  },
  {
    id: "json-toml",
    name: { en: "JSON to TOML", hi: "JSON से TOML" },
    summary: { en: "A JSON object becomes TOML text.", hi: "JSON वस्तु TOML टेक्स्ट बनती है।" },
    category: "dev",
    input: ["json"], output: ["toml"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    accepts: ["json"],
    fields: [{ type: "textarea", id: "text", label: INPUT, placeholder: '{"name":"Ada"}' }],
    run: (values) => textOut(tomlStringify(parseJson(str(values, "text")) as Record<string, unknown>), "data.toml"),
  },
];
