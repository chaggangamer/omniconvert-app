// Batch: spreadsheets with exceljs (MIT). XLSX is read and written whole, so
// the memory warning applies above ~50 MB files.
import ExcelJS from "exceljs";
import { choice, fileOf, str } from "./helpers.ts";
import { ToolError, type Tool } from "./types.ts";

const FILE = { en: "File", hi: "फ़ाइल" };

const DELIMS = [
  { value: ",", label: { en: "Comma", hi: "कोमा" } },
  { value: ";", label: { en: "Semicolon", hi: "सेमीकोलन" } },
  { value: "\t", label: { en: "Tab", hi: "टैब" } },
  { value: "|", label: { en: "Pipe", hi: "पाइप" } },
];

const csvCell = (value: unknown, delimiter: string): string => {
  const text = value === null || value === undefined ? "" : String(value);
  return text.includes(delimiter) || text.includes('"') || /[\r\n]/.test(text)
    ? `"${text.replace(/"/g, '""')}"`
    : text;
};

/** Parse CSV text (RFC 4180: quotes, escaped quotes, newlines inside cells). */
export function parseCsv(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const endCell = () => { row.push(cell); cell = ""; };
  const endRow = () => { endCell(); rows.push(row); row = []; };
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char === '"') {
        if (text[index + 1] === '"') { cell += '"'; index += 1; }
        else quoted = false;
      } else cell += char;
    } else if (char === '"' && cell === "") quoted = true;
    else if (char === delimiter) endCell();
    else if (char === "\n") endRow();
    else if (char !== "\r") cell += char;
  }
  if (cell !== "" || row.length > 0) endRow();
  if (rows.length > 1 && rows[rows.length - 1].every((item) => item === "")) rows.pop();
  return rows;
}

export const sheetTools: Tool[] = [
  {
    id: "xlsx-csv",
    name: { en: "XLSX to CSV", hi: "XLSX से CSV" },
    summary: { en: "First worksheet to delimited text.", hi: "पहली वर्कशीट से सीमांकित टेक्स्ट।" },
    category: "convert",
    input: ["xlsx"], output: ["csv"],
    engine: "browser", runsIn: "browser", network: false, status: "ready",
    accepts: ["xlsx"],
    fields: [
      { type: "file", id: "file", label: FILE, accept: ["xlsx"] },
      { type: "select", id: "delimiter", label: { en: "Delimiter", hi: "विभाजक" }, default: ",", options: DELIMS },
    ],
    run: async (values) => {
      const file = fileOf(values, "file");
      if (!file) throw new ToolError("Choose an XLSX file first.", "पहले एक XLSX चुनें।");
      const book = new ExcelJS.Workbook();
      await book.xlsx.load(await file.arrayBuffer());
      const sheet = book.worksheets[0];
      if (!sheet) throw new ToolError("The workbook has no sheets.", "वर्कबुक में कोई शीट नहीं है।");
      const delimiter = choice(values, "delimiter", ",");
      const lines: string[] = [];
      sheet.eachRow((row) => {
        const cells: string[] = [];
        row.eachCell({ includeEmpty: true }, (cell) => {
          const text = cell.result ?? cell.value;
          cells.push(csvCell(text instanceof Date ? text.toISOString() : text, delimiter));
        });
        lines.push(cells.join(delimiter));
      });
      return { kind: "text", text: lines.join("\r\n") + "\r\n", fileName: "sheet.csv" };
    },
  },
  {
    id: "xlsx-json",
    name: { en: "XLSX to JSON", hi: "XLSX से JSON" },
    summary: { en: "First worksheet rows as JSON objects.", hi: "पहली वर्कशीट की पंक्तियाँ JSON में।" },
    category: "dev",
    input: ["xlsx"], output: ["json"],
    engine: "browser", runsIn: "browser", network: false, status: "ready",
    accepts: ["xlsx"],
    fields: [{ type: "file", id: "file", label: FILE, accept: ["xlsx"] }],
    run: async (values) => {
      const file = fileOf(values, "file");
      if (!file) throw new ToolError("Choose an XLSX file first.", "पहले एक XLSX चुनें।");
      const book = new ExcelJS.Workbook();
      await book.xlsx.load(await file.arrayBuffer());
      const sheet = book.worksheets[0];
      if (!sheet) throw new ToolError("The workbook has no sheets.", "वर्कबुक में कोई शीट नहीं है।");
      const rows: unknown[][] = [];
      sheet.eachRow((row) => {
        const cells: unknown[] = [];
        row.eachCell({ includeEmpty: true }, (cell) => {
          const value = cell.result ?? cell.value;
          cells.push(value instanceof Date ? value.toISOString() : value);
        });
        rows.push(cells);
      });
      const [header, ...data] = rows;
      const objects = data.map((row) => Object.fromEntries(
        header.map((name, index) => [String(name ?? `c${index + 1}`), row[index] ?? null])));
      return { kind: "text", text: JSON.stringify(objects, null, 2) + "\n", fileName: "sheet.json" };
    },
  },
  {
    id: "csv-xlsx",
    name: { en: "CSV to XLSX", hi: "CSV से XLSX" },
    summary: { en: "Delimited text into a real workbook.", hi: "सीमांकित टेक्स्ट से असली वर्कबुक।" },
    category: "convert",
    input: ["csv"], output: ["xlsx"],
    engine: "browser", runsIn: "browser", network: false, status: "ready",
    accepts: ["csv"],
    fields: [
      { type: "file", id: "file", label: { en: "CSV file", hi: "CSV फ़ाइल" }, accept: ["csv", "txt"] },
      { type: "select", id: "delimiter", label: { en: "Delimiter", hi: "विभाजक" }, default: ",", options: DELIMS },
    ],
    run: async (values) => {
      const file = fileOf(values, "file");
      if (!file) throw new ToolError("Choose a CSV file first.", "पहले एक CSV चुनें।");
      const rows = parseCsv(await file.text(), choice(values, "delimiter", ","));
      if (rows.length === 0) throw new ToolError("The file has no rows.", "फ़ाइल में कोई पंक्ति नहीं है।");
      const book = new ExcelJS.Workbook();
      const sheet = book.addWorksheet("Sheet1");
      for (const row of rows) sheet.addRow(row);
      const bytes = await book.xlsx.writeBuffer();
      return {
        kind: "file",
        blob: new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
        fileName: "book.xlsx",
      };
    },
  },
  {
    id: "json-xlsx",
    name: { en: "JSON to XLSX", hi: "JSON से XLSX" },
    summary: { en: "An array of objects becomes a worksheet.", hi: "वस्तुओं की सूची वर्कशीट बनती है।" },
    category: "dev",
    input: ["json"], output: ["xlsx"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    accepts: ["json"],
    fields: [{ type: "textarea", id: "text", label: { en: "JSON array", hi: "JSON सूची" }, placeholder: '[{"name":"Ada"}]' }],
    run: async (values) => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(str(values, "text"));
      } catch {
        throw new ToolError("Not valid JSON.", "मान्य JSON नहीं है।");
      }
      if (!Array.isArray(parsed) || parsed.some((row) => row === null || typeof row !== "object" || Array.isArray(row))) {
        throw new ToolError("JSON needs an array of objects.", "JSON में वस्तुओं की सूची चाहिए।");
      }
      const book = new ExcelJS.Workbook();
      const sheet = book.addWorksheet("Sheet1");
      for (const row of parsed as Record<string, unknown>[]) sheet.addRow(Object.values(row));
      const bytes = await book.xlsx.writeBuffer();
      return {
        kind: "file",
        blob: new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
        fileName: "book.xlsx",
      };
    },
  },
];