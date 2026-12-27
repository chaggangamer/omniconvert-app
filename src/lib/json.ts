// JSON and CSV converters plus a YAML emitter, a TypeScript type generator
// and JWT decoding. Pure functions, no DOM.
import { ToolError } from "../tools/types.ts";

export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    const reason = error instanceof Error ? error.message : "";
    throw new ToolError(`Not valid JSON. ${reason}`.trim(), "मान्य JSON नहीं है।");
  }
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortValue);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => [key, sortValue(item)]));
  }
  return value;
}

export function formatJson(text: string, indent: number, sortKeys: boolean, minify: boolean): string {
  const parsed = parseJson(text);
  const prepared = sortKeys ? sortValue(parsed) : parsed;
  return minify ? JSON.stringify(prepared) : JSON.stringify(prepared, null, indent) + "\n";
}

const quoteCell = (cell: string, delimiter: string) =>
  cell.includes(delimiter) || cell.includes('"') || /[\r\n]/.test(cell)
    ? `"${cell.replace(/"/g, '""')}"`
    : cell;

export function jsonToCsv(value: unknown, delimiter: string): string {
  if (!Array.isArray(value) ||
    value.some((row) => row === null || typeof row !== "object" || Array.isArray(row))) {
    throw new ToolError("CSV needs an array of objects.", "CSV के लिए वस्तुओं की सूची चाहिए।");
  }
  const rows = value as Record<string, unknown>[];
  const columns: string[] = [];
  for (const row of rows) {
    for (const key of Object.keys(row)) if (!columns.includes(key)) columns.push(key);
  }
  const cell = (item: unknown) => {
    const text = item === null || item === undefined ? ""
      : typeof item === "object" ? JSON.stringify(item) : String(item);
    return quoteCell(text, delimiter);
  };
  const lines = [columns.map((name) => quoteCell(name, delimiter)).join(delimiter)];
  for (const row of rows) lines.push(columns.map((name) => cell(row[name])).join(delimiter));
  return lines.join("\r\n") + "\r\n";
}

function splitCsvRows(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const endCell = () => {
    row.push(cell);
    cell = "";
  };
  const endRow = () => {
    endCell();
    rows.push(row);
    row = [];
  };
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          cell += '"';
          index += 1;
        } else quoted = false;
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

export function csvToJson(text: string, delimiter: string, headers: boolean): unknown {
  const rows = splitCsvRows(text, delimiter);
  if (rows.length === 0) return [];
  if (!headers) return rows;
  const columns = rows[0].map((name, index) => name === "" ? `column${index + 1}` : name);
  return rows.slice(1).map((row) =>
    Object.fromEntries(columns.map((name, index) => [name, row[index] ?? ""])));
}

// YAML emitting. Strings are quoted whenever a plain scalar could be
// misread as a number, boolean, null, comment or list.
const YAML_UNSAFE =
  /^$|^[\s#&*!|>'"%@`{}[\],]|[:#]\s|[\r\n]|^(true|false|null|~)$|^-?\d|^[-?:]|[\s:]$/;

function yamlScalar(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (typeof value === "boolean" || typeof value === "number" || typeof value === "bigint") {
    return String(value);
  }
  const text = String(value);
  return YAML_UNSAFE.test(text) || text !== text.trim() ? JSON.stringify(text) : text;
}

function yamlBlock(value: unknown, indent: number): string[] {
  const pad = "  ".repeat(indent);
  if (Array.isArray(value)) {
    if (value.length === 0) return [`${pad}[]`];
    return value.flatMap((item) => {
      if (item !== null && typeof item === "object") {
        const nested = yamlBlock(item, indent + 1);
        return [`${pad}- ${nested[0].trimStart()}`, ...nested.slice(1)];
      }
      return [`${pad}- ${yamlScalar(item)}`];
    });
  }
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length === 0) return [`${pad}{}`];
    return entries.flatMap(([key, item]) => {
      const label = /^[A-Za-z0-9_-]+$/.test(key) ? key : JSON.stringify(key);
      if (item !== null && typeof item === "object") {
        const nested = yamlBlock(item, indent + 1);
        if (nested[0].endsWith("{}") || nested[0].endsWith("[]")) {
          return [`${pad}${label}: ${nested[0].trimStart()}`];
        }
        return [`${pad}${label}:`, ...nested];
      }
      return [`${pad}${label}: ${yamlScalar(item)}`];
    });
  }
  return [`${pad}${yamlScalar(value)}`];
}

export function jsonToYaml(value: unknown): string {
  return yamlBlock(value, 0).join("\n") + "\n";
}

const pascalName = (name: string) => {
  const joined = name.split(/[^\p{L}\p{N}]+/u).filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join("");
  return /^[A-Za-z]/.test(joined) ? joined : `X${joined}`;
};

type TypeContext = {
  /** Interface body (the field lines) to the name that renders it. */
  bodies: Map<string, string>;
  names: Set<string>;
  defs: { name: string; body: string }[];
};

function typeOf(value: unknown, name: string, depth: number, ctx: TypeContext): string {
  if (value === null) return "null";
  if (Array.isArray(value)) {
    if (value.length === 0) return "unknown[]";
    const singular = name.replace(/(ies|s)$/, (match) => match === "ies" ? "y" : "");
    const kinds = [...new Set(value.map((item) => typeOf(item, singular, depth, ctx)))];
    return kinds.length === 1 ? `${kinds[0]}[]` : `(${kinds.join(" | ")})[]`;
  }
  if (typeof value === "object") {
    if (depth >= 8) return "Record<string, unknown>";
    const body = Object.entries(value as Record<string, unknown>).map(([key, item]) => {
      const field = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(key) ? key : JSON.stringify(key);
      return `  ${field}: ${typeOf(item, key, depth + 1, ctx)};`;
    }).join("\n");
    const existing = ctx.bodies.get(body);
    if (existing !== undefined) return existing;
    const base = pascalName(name) || "Item";
    let used = base;
    let suffix = 2;
    while (ctx.names.has(used)) {
      used = `${base}${suffix}`;
      suffix += 1;
    }
    ctx.names.add(used);
    ctx.bodies.set(body, used);
    ctx.defs.push({ name: used, body });
    return used;
  }
  if (typeof value === "boolean") return "boolean";
  if (typeof value === "number") return "number";
  return "string";
}

export function jsonToTypes(value: unknown, rootName = "Root"): string {
  const ctx: TypeContext = { bodies: new Map(), names: new Set(), defs: [] };
  const root = typeOf(value, rootName, 0, ctx);
  const label = pascalName(rootName) || "Root";
  const render = (def: { name: string; body: string }) => `interface ${def.name} {\n${def.body}\n}`;
  if (ctx.defs.length === 0) return `export type ${label} = ${root};\n`;
  if (root === label) return ctx.defs.map(render).join("\n\n") + "\n";
  return `export type ${label} = ${root};\n\n${ctx.defs.map(render).join("\n\n")}\n`;
}

export type DecodedJwt = { header: unknown; payload: unknown; signature: string };

export function decodeJwt(token: string): DecodedJwt {
  const parts = token.trim().split(".");
  if (parts.length !== 3) {
    throw new ToolError("A JWT has three dot-separated parts.", "JWT के तीन भाग होते हैं, बीच में बिंदु।");
  }
  const read = (value: string, label: string): unknown => {
    try {
      const json = atob(value.replace(/-/g, "+").replace(/_/g, "/")
        + "=".repeat((4 - (value.length % 4)) % 4));
      return JSON.parse(json);
    } catch {
      throw new ToolError(`The ${label} part is not valid.`, `"${label}" भाग मान्य नहीं है।`);
    }
  };
  return { header: read(parts[0], "header"), payload: read(parts[1], "payload"), signature: parts[2] };
}
