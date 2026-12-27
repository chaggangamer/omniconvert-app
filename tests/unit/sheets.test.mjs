// Tests for the spreadsheet batch: XLSX/CSV/JSON round trips with exceljs.
import test from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";

import { parseCsv } from "../../src/tools/sheets.ts";
import { findTool } from "../../src/tools/registry.ts";

const context = { signal: new AbortController().signal, progress: () => {}, lang: "en" };
const run = async (id, values) => await findTool(id).run(values, context);

async function makeXlsx(rows) {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("Data");
  for (const row of rows) sheet.addRow(row);
  const bytes = await book.xlsx.writeBuffer();
  return new File([bytes], "book.xlsx", {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}

test("parseCsv handles quotes, embedded newlines and delimiters", () => {
  assert.deepEqual(parseCsv('a,"b\nc",d', ","), [["a", "b\nc", "d"]]);
  assert.deepEqual(parseCsv("x;y", ";"), [["x", "y"]]);
  assert.deepEqual(parseCsv('"say ""hi"""', ","), [['say "hi"']]);
});

test("xlsx-csv converts the first sheet with a chosen delimiter", async () => {
  const out = await run("xlsx-csv", { file: await makeXlsx([["name", "year"], ["Ada", 1815]]), delimiter: "," });
  assert.equal(out.text, "name,year\r\nAda,1815\r\n");
  const semicolon = await run("xlsx-csv", { file: await makeXlsx([["a;b", 1]]), delimiter: ";" });
  assert.equal(semicolon.text, '"a;b";1\r\n');
});

test("xlsx-json maps header row to object keys", async () => {
  const out = await run("xlsx-json", { file: await makeXlsx([["name", "year"], ["Ada", 1815], ["Bob", null]]) });
  assert.deepEqual(JSON.parse(out.text), [{ name: "Ada", year: 1815 }, { name: "Bob", year: null }]);
});

test("csv-xlsx and json-xlsx build real workbooks", async () => {
  const csv = new File([new TextEncoder().encode("name,year\nAda,1815")], "t.csv", { type: "text/csv" });
  const book1 = await run("csv-xlsx", { file: csv, delimiter: "," });
  assert.equal(book1.fileName, "book.xlsx");
  const read = new ExcelJS.Workbook();
  await read.xlsx.load(await book1.blob.arrayBuffer());
  assert.equal(read.worksheets[0].rowCount, 2);

  const json = await run("json-xlsx", { text: '[{"name":"Ada","year":1815}]' });
  const read2 = new ExcelJS.Workbook();
  await read2.xlsx.load(await json.blob.arrayBuffer());
  assert.equal(read2.worksheets[0].rowCount, 1);

  await assert.rejects(run("json-xlsx", { text: '{"not":"array"}' }), /array of objects/);
  await assert.rejects(run("xlsx-csv", { file: null }), /Choose an XLSX/);
});
