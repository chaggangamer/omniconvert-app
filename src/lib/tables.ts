// Pure table parsers for the md-table and table-csv tools. Both return a
// two-dimensional array of plain cell strings, so the tools only choose an
// output encoding.

/** A parsed table: the header cells and the body rows. */
export type ParsedTable = { header: string[]; rows: string[][] };

// ---- Markdown pipe tables --------------------------------------------------

/** Split one table row on unescaped pipes; "\|" is a literal pipe. */
function splitPipeRow(line: string): string[] {
  const cells: string[] = [];
  let cell = "";
  for (let index = 0; index < line.length; index += 1) {
    if (line[index] === "\\" && line[index + 1] === "|") {
      cell += "|";
      index += 1;
    } else if (line[index] === "|") {
      cells.push(cell.trim());
      cell = "";
    } else {
      cell += line[index];
    }
  }
  cells.push(cell.trim());
  // Drop the leading/trailing empty cells created by outer pipes.
  if (cells.length > 1 && cells[0] === "") cells.shift();
  if (cells.length > 1 && cells[cells.length - 1] === "") cells.pop();
  return cells;
}

const isSeparatorRow = (cells: string[]): boolean =>
  cells.length > 0 && cells.every((cell) => /^:?-{2,}:?$/.test(cell));

/**
 * Read the first pipe table in a Markdown text. Throws when the text holds no
 * table, so the tool can answer honestly instead of emitting an empty CSV.
 */
export function parseMarkdownTable(text: string): ParsedTable {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter((line) => line.includes("|"));
  for (let index = 0; index + 1 < lines.length; index += 1) {
    const header = splitPipeRow(lines[index]);
    if (header.length < 1 || header[0] === "") continue;
    if (!isSeparatorRow(splitPipeRow(lines[index + 1]))) continue;
    const rows: string[][] = [];
    for (const line of lines.slice(index + 2)) {
      const cells = splitPipeRow(line);
      if (cells.length === 1 && cells[0] === "") break; // a stray lone pipe ends it
      rows.push(cells);
    }
    return { header, rows };
  }
  throw new Error("No Markdown table found: expected a | header | row, a --- separator row, then body rows.");
}

// ---- HTML tables -----------------------------------------------------------

const ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—",
};

/** Decode the common named entities and numeric references. */
export function decodeEntities(text: string): string {
  return text.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (whole, body: string) => {
    if (body[0] === "#") {
      const code = body[1] === "x" || body[1] === "X"
        ? parseInt(body.slice(2), 16)
        : parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    return ENTITIES[body] ?? whole;
  });
}

/** Cell text: inner markup stripped, entities decoded, whitespace folded. */
function cellText(html: string): string {
  const text = html.replace(/<[^>]*>/g, "");
  return decodeEntities(text).replace(/\s+/g, " ").trim();
}

const cellPattern = /<t([dh])\b[^>]*>([\s\S]*?)<\/t\1>/gi;
const rowPattern = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;

/**
 * Read the first <table> in an HTML fragment. Header cells (<th>) in the
 * first row are kept as ordinary text; colspan is not expanded, so a merged
 * cell contributes one value per row it appears in.
 */
export function parseHtmlTable(html: string): string[][] {
  const table = /<table\b[^>]*>([\s\S]*?)<\/table>/i.exec(html);
  if (!table) {
    throw new Error("No HTML table found: expected a <table> with <tr> rows and <td>/<th> cells.");
  }
  const rows: string[][] = [];
  for (const row of table[1].matchAll(rowPattern)) {
    const cells: string[] = [];
    for (const cell of row[1].matchAll(cellPattern)) cells.push(cellText(cell[2]));
    if (cells.length > 0) rows.push(cells);
  }
  return rows;
}
