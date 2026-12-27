// Parity-wave tools (lane-4): EXIF, table conversion, CSV analysis. Pure
// parsing lives in src/lib/exif.ts and src/lib/tables.ts; the canvas work in
// exif-strip runs in the page like the other image tools.
import { readExif } from "../lib/exif.ts";
import { csvToJson } from "../lib/json.ts";
import { safeFileName } from "../lib/sanitize.ts";
import { parseHtmlTable, parseMarkdownTable } from "../lib/tables.ts";
import { isAnimatedGif } from "../lib/gif.ts";
import { choice, fileOf, opts, str } from "./helpers.ts";
import { ToolError, type Field, type Input, type Tool } from "./types.ts";

const FILE = { en: "File", hi: "फ़ाइल" };
const INPUT = { en: "Input", hi: "इनपुट" };
const DELIMITER = { en: "Delimiter", hi: "विभाजक" };

const delimiterOptions = opts([
  [",", "Comma", "कोमा"], [";", "Semicolon", "सेमीकोलन"], ["\t", "Tab", "टैब"], ["|", "Pipe", "पाइप"],
]);

/** CSV text from a table, quoting cells that hold the delimiter or quotes. */
function toCsv(rows: string[][], delimiter: string): string {
  const cell = (value: string) =>
    value.includes(delimiter) || value.includes('"') || /[\r\n]/.test(value)
      ? `"${value.replace(/"/g, '""')}"`
      : value;
  return rows.map((row) => row.map(cell).join(delimiter)).join("\n") + "\n";
}

const textOut = (text: string, fileName: string) => ({ kind: "text" as const, text, fileName });

const CSV_FIELD: Extract<Field, { type: "textarea" }> = {
  type: "textarea", id: "text", label: INPUT, placeholder: "name,age\nAda,36",
};
const DELIMITER_FIELD: Extract<Field, { type: "select" }> = {
  type: "select", id: "delimiter", label: DELIMITER, default: ",", options: delimiterOptions,
};

export const parityTools: Tool[] = [
  {
    id: "exif-view",
    name: { en: "EXIF viewer", hi: "EXIF दर्शक" },
    summary: {
      en: "Reads a JPEG's EXIF: camera, date, exposure, ISO and GPS, if present.",
      hi: "JPEG का EXIF पढ़ता है: कैमरा, तारीख़, एक्सपोज़र, ISO और GPS, अगर हो।",
    },
    category: "convert",
    input: ["jpg"], output: ["text"],
    engine: "browser", runsIn: "browser", network: false, status: "ready",
    accepts: ["jpg", "jpeg"],
    fields: [{ type: "file", id: "file", label: FILE, accept: ["jpg", "jpeg"] }],
    run: async (values) => {
      const file = fileOf(values, "file");
      if (!file) throw new ToolError("Choose a JPEG file first.", "पहले एक JPEG चुनें।");
      const bytes = new Uint8Array(await file.arrayBuffer());
      let exif;
      try {
        exif = readExif(bytes);
      } catch (error) {
        throw new ToolError(error instanceof Error ? error.message : "Not readable.", "यह फ़ाइल पढ़ी नहीं जा सकी।");
      }
      if (exif === null) throw new ToolError("No EXIF metadata found in this JPEG.", "इस JPEG में कोई EXIF मेटाडेटा नहीं मिला।");
      const lines: string[] = [];
      if (exif.make || exif.model) lines.push(`Camera: ${[exif.make, exif.model].filter(Boolean).join(" ")}`);
      const taken = exif.dateTimeOriginal ?? exif.dateTime;
      if (taken) lines.push(`Taken: ${taken}`);
      if (exif.exposure || exif.fNumber !== undefined) {
        const parts = [exif.exposure, exif.fNumber !== undefined ? `f/${exif.fNumber}` : ""]
          .filter(Boolean).join(" at ");
        lines.push(`Exposure: ${parts}`);
      }
      if (exif.iso !== undefined) lines.push(`ISO: ${exif.iso}`);
      if (exif.focalLength !== undefined) lines.push(`Focal length: ${Math.round(exif.focalLength * 10) / 10} mm`);
      if (exif.gps) {
        const round = (value: number) => (Math.round(value * 10000) / 10000).toString();
        lines.push(`GPS: ${round(exif.gps.latitude)} ${exif.gps.latRef}, ${round(exif.gps.longitude)} ${exif.gps.lonRef}`);
      }
      return textOut(lines.join("\n"), "exif.txt");
    },
  },
  {
    id: "exif-strip",
    name: { en: "Strip EXIF", hi: "EXIF मिटाएँ" },
    summary: {
      en: "Re-encodes the picture through the canvas, dropping all metadata, including GPS.",
      hi: "चित्र को कैनवस से दोबारा बनाता है; सारा मेटाडेटा, GPS सहित, मिट जाता है।",
    },
    category: "convert",
    input: ["jpg", "png", "webp"], output: ["jpg", "png", "webp"],
    engine: "browser", runsIn: "browser", network: false, status: "ready",
    accepts: ["jpg", "jpeg", "png", "webp"],
    fields: [
      { type: "file", id: "file", label: { en: "Image", hi: "चित्र" }, accept: ["jpg", "jpeg", "png", "webp"] },
      {
        type: "select", id: "format", label: { en: "Output", hi: "आउटपुट" }, default: "keep",
        options: opts([["keep", "Same as input", "इनपुट जैसा"], ["jpg", "JPEG", "JPEG"], ["png", "PNG", "PNG"], ["webp", "WebP", "WebP"]]),
      },
    ],
    memory: (values: Input) => (fileOf(values, "file")?.size ?? 0) * 4,
    run: async (values, context) => {
      const file = fileOf(values, "file");
      if (!file) throw new ToolError("Choose an image first.", "पहले एक चित्र चुनें।");
      if (typeof createImageBitmap === "undefined" || typeof OffscreenCanvas === "undefined") {
        throw new ToolError("Decoding needs a browser with canvas support.", "डिकोडिंग के लिए कैनवस सहित ब्राउज़र चाहिए।");
      }
      let bitmap: ImageBitmap;
      // The strip re-encodes to a still image, so an animated GIF would lose
      // its animation; refuse with the fix instead.
      if (/\.gif$/i.test(file.name) || file.type === "image/gif") {
        if (await isAnimatedGif(file)) {
          throw new ToolError(
            "This GIF is animated; stripping EXIF would keep only one frame. Use a still image.",
            "यह GIF एनिमेटेड है; EXIF हटाने पर केवल एक फ़्रेम बचेगा। कोई स्थिर चित्र उपयोग करें।",
          );
        }
      }
      try {
        bitmap = await createImageBitmap(file);
      } catch {
        throw new ToolError("This browser cannot decode that image.", "यह ब्राउज़र वह चित्र नहीं खोल सकता।");
      }
      if (context.signal.aborted) throw new DOMException("Cancelled", "AbortError");
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
      const wanted = choice(values, "format", "keep");
      const source = file.type === "image/webp" ? "webp" : file.type === "image/png" ? "png" : "jpg";
      const format = wanted === "keep" ? source : wanted;
      const mime = format === "png" ? "image/png" : format === "webp" ? "image/webp" : "image/jpeg";
      const blob = await canvas.convertToBlob({ type: mime, quality: 0.92 });
      const base = safeFileName(file.name.replace(/\.[^.]+$/, "")) || "image";
      return { kind: "file" as const, blob, fileName: `${base}-clean.${format}` };
    },
  },
  {
    id: "md-table",
    name: { en: "Markdown table to CSV", hi: "मार्कडाउन तालिका से CSV" },
    summary: {
      en: "The first | pipe | table becomes CSV; escaped pipes survive.",
      hi: "पहली | पाइप | तालिका CSV बनती है; एस्केप किए पाइप बचते हैं।",
    },
    category: "dev",
    input: ["md", "txt"], output: ["csv"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    accepts: ["md", "txt"],
    fields: [CSV_FIELD, DELIMITER_FIELD],
    run: (values) => {
      const text = str(values, "text");
      let table;
      try {
        table = parseMarkdownTable(text);
      } catch (error) {
        throw new ToolError(error instanceof Error ? error.message : "No table found.", "कोई मार्कडाउन तालिका नहीं मिली।");
      }
      return textOut(toCsv([table.header, ...table.rows], choice(values, "delimiter", ",")), "table.csv");
    },
  },
  {
    id: "table-csv",
    name: { en: "HTML table to CSV", hi: "HTML तालिका से CSV" },
    summary: {
      en: "The first <table> becomes CSV; cell markup is stripped.",
      hi: "पहली <table> CSV बनती है; सेल का मार्कअप हटता है।",
    },
    category: "dev",
    input: ["html"], output: ["csv"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    accepts: ["html", "htm"],
    fields: [CSV_FIELD, DELIMITER_FIELD],
    run: (values) => {
      let rows;
      try {
        rows = parseHtmlTable(str(values, "text"));
      } catch (error) {
        throw new ToolError(error instanceof Error ? error.message : "No table found.", "कोई HTML तालिका नहीं मिली।");
      }
      return textOut(toCsv(rows, choice(values, "delimiter", ",")), "table.csv");
    },
  },
  {
    id: "csv-analyze",
    name: { en: "CSV analyzer", hi: "CSV विश्लेषक" },
    summary: {
      en: "Per-column stats: type, missing, unique, and range for numbers.",
      hi: "हर कॉलम के आँकड़े: प्रकार, ग़ायब, अनोखे, और संख्याओं की सीमा।",
    },
    category: "dev",
    input: ["csv"], output: ["text"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    accepts: ["csv"],
    fields: [CSV_FIELD, DELIMITER_FIELD],
    run: (values) => {
      const text = str(values, "text").trim();
      if (text === "") throw new ToolError("The CSV is empty.", "CSV खाली है।");
      const rows = csvToJson(text, choice(values, "delimiter", ","), true) as Record<string, unknown>[];
      if (!Array.isArray(rows) || rows.length === 0) throw new ToolError("The CSV has no data rows.", "CSV में कोई डेटा पंक्ति नहीं है।");
      const columns = Object.keys(rows[0]);
      const lines: string[] = [`${columns.length} columns, ${rows.length} rows`];
      for (const name of columns) {
        const cells = rows.map((row) => row[name]);
        const present = cells.filter((cell) => cell !== "" && cell !== undefined && cell !== null);
        const missing = cells.length - present.length;
        const unique = new Set(present.map((cell) => String(cell))).size;
        const numbers = present.filter((cell) => cell !== "" && Number.isFinite(Number(cell)));
        const booleans = present.filter((cell) => /^(true|false)$/i.test(String(cell)));
        let type = "string";
        if (present.length > 0 && numbers.length === present.length) type = "number";
        else if (present.length > 0 && booleans.length === present.length) type = "boolean";
        let stats = "";
        if (type === "number") {
          const values2 = numbers.map((cell) => Number(cell));
          const min = Math.min(...values2);
          const max = Math.max(...values2);
          const mean = values2.reduce((sum, value) => sum + value, 0) / values2.length;
          stats = `, min ${min}, max ${max}, mean ${Math.round(mean * 1000) / 1000}`;
        } else if (type === "boolean") {
          const trues = booleans.filter((cell) => String(cell).toLowerCase() === "true").length;
          stats = `, true ${trues}, false ${booleans.length - trues}`;
        }
        lines.push(`${name} — ${type}, missing ${missing}, unique ${unique}${stats}`);
      }
      return textOut(lines.join("\n"), "analysis.txt");
    },
  },
];
