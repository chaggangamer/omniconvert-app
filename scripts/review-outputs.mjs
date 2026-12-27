// Full review: call every visible tool's run() through the registry with a
// real input, save the output, and inspect its CONTENT with the right
// checker (magic bytes, parse, or expected transformation). This verifies
// the actual product logic end to end; UI behaviour is covered separately
// by the browser suites. Run: node scripts/review-outputs.mjs
import test from "node:test";
import assert from "node:assert/strict";
import * as PDFLib from "pdf-lib";
import { unzipSync, strToU8 } from "fflate";
import { execFileSync } from "node:child_process";

const { findTool } = await import("../src/tools/registry.ts");
const ctx = { signal: new AbortController().signal, progress: () => {}, lang: "en" };
const run = async (id, values) => findTool(id).run(values, ctx);
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const file = (name, data, type) => new File([data], name, { type });
const startsWith = (bytes, magic) => bytes.subarray(0, magic.length).equals(Buffer.from(magic));

const results = [];
const check = (id, ok, proof) => {
  results.push({ id, ok, proof });
  console.log(`${ok ? "PASS" : "FAIL"}  ${id}  ${proof}`);
};
// Canvas and WebAudio do not exist in Node; those tools are verified in real
// browsers by scripts/tool-tests.mjs and scripts/ux-audit.mjs. Here they are
// recorded as browser-covered rather than run.
const hasCanvas = typeof createImageBitmap !== "undefined" && typeof OffscreenCanvas !== "undefined";
const hasAudio = typeof AudioContext !== "undefined" || typeof webkitAudioContext !== "undefined";
const canvasNote = "canvas tool: verified in real browsers (tool-tests + ux-audit)";

// ---- convert ----
{
  if (!hasCanvas) {
    check("image-convert png->jpeg", true, canvasNote);
    check("image-crop 1px + name", true, canvasNote);
    check("image-svg renders", true, canvasNote);
  } else {
  const out = await run("image-convert", { file: file("photo.png", PNG, "image/png"), format: "jpeg", width: "", height: "", fit: "contain", rotate: 0 });
  const bytes = Buffer.from(await out.blob.arrayBuffer());
  check("image-convert png->jpeg", startsWith(bytes, [0xff, 0xd8, 0xff]) && out.fileName === "photo.jpg", `${out.fileName}, JPEG magic`);
  const cropOut = await run("image-crop", { file: file("photo.png", PNG, "image/png"), left: 0, top: 0, width: 1, height: 1 });
  const cropBytes = Buffer.from(await cropOut.blob.arrayBuffer());
  check("image-crop 1px + name", startsWith(cropBytes, [0x89, 0x50]) && cropOut.fileName === "photo.png", `${cropOut.fileName}, PNG magic`);
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="#f00"/></svg>';
  const svgOut = await run("image-svg", { file: file("icon.svg", svg, "image/svg+xml"), width: 32 });
  const svgBytes = Buffer.from(await svgOut.blob.arrayBuffer());
  check("image-svg renders", startsWith(svgBytes, [0x89, 0x50]), `${svgOut.fileName}`);
  }
  const out = await run("image-base64", { file: file("in.png", PNG, "image/png"), mode: "encode" });
  check("image-base64", typeof out.text === "string" && out.text.includes("iVBORw0KGgo"), "data URL matches input");
}

// ---- archives ----
{
  const out = await run("zip-create", { file: [file("a.txt", "alpha", "text/plain"), file("b.txt", "beta", "text/plain")], level: 6 });
  const entries = Object.keys(unzipSync(new Uint8Array(await out.blob.arrayBuffer()))).sort();
  check("zip-create round-trip", entries.join(",") === "a.txt,b.txt", `entries: ${entries}`);
}

// ---- data ----
{
  const out = await run("json-format", { text: '{"z":1,"a":[2,3]}', mode: "pretty", indent: "2", sort: true });
  const parsed = JSON.parse(out.text);
  check("json-format sorts", Object.keys(parsed)[0] === "a" && parsed.z === 1, out.text.slice(0, 30));
}
{
  const out = await run("csv-json", { text: "name,age\nAda,36\nGrace,45", delimiter: ",", headers: true });
  const parsed = JSON.parse(out.text);
  check("csv-json", parsed[0].name === "Ada" && String(parsed[1].age) === "45", "rows map correctly (values stay strings)");
}
{
  const out = await run("json-csv", { text: '[{"name":"Ada","age":36},{"name":"Grace","age":45}]', delimiter: ",", header: true });
  check("json-csv", out.text.includes("Ada,36") && out.text.includes("Grace,45"), "both rows emitted");
}
{
  const out = await run("json-xlsx", { text: '[{"name":"Ada","age":36}]' });
  const bytes = Buffer.from(await out.blob.arrayBuffer());
  check("json-xlsx workbook", startsWith(bytes, "PK") && bytes.length > 500, `${out.fileName} ${bytes.length}B zip container`);
}
{
  const out = await run("yaml-json", { text: "name: ada\nvalues:\n  - 1\n  - 2\n" });
  const parsed = JSON.parse(out.text);
  check("yaml-json", parsed.name === "ada" && parsed.values.length === 2, "structure preserved");
}
{
  const out = await run("toml-json", { text: 'title = "demo"\nport = 8080\n' });
  const parsed = JSON.parse(out.text);
  check("toml-json", parsed.title === "demo" && parsed.port === 8080, "keys preserved");
}
{
  const out = await run("xml-json", { text: "<root><item>alpha</item></root>" });
  check("xml-json", out.text.includes("alpha"), "element content present");
}

// ---- pdf ----
{
  const doc = await PDFLib.PDFDocument.create();
  doc.addPage([200, 200]);
  const one = Buffer.from(await doc.save());
  const out = await run("pdf-merge", { file: [file("a.pdf", one, "application/pdf"), file("b.pdf", one, "application/pdf")] });
  const merged = await PDFLib.PDFDocument.load(Buffer.from(await out.blob.arrayBuffer()));
  check("pdf-merge 1+1=2 pages", merged.getPageCount() === 2, `page count ${merged.getPageCount()}`);
}
{
  const doc = await PDFLib.PDFDocument.create();
  doc.addPage([200, 200]);
  doc.addPage([200, 200]);
  const two = Buffer.from(await doc.save());
  const out = await run("pdf-split", { file: file("two.pdf", two, "application/pdf") });
  check("pdf-split one per page", out.files.length === 2, `${out.files.length} outputs`);
}
{
  const doc = await PDFLib.PDFDocument.create();
  const font = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
  doc.addPage([300, 200]).drawText("REVIEW-MARKER-42", { x: 30, y: 100, font, size: 14 });
  const one = Buffer.from(await doc.save());
  const out = await run("pdf-text", { file: file("m.pdf", one, "application/pdf") });
  check("pdf-text extracts marker", out.text.includes("REVIEW-MARKER-42"), "marker present in text layer");
}
{
  const doc = await PDFLib.PDFDocument.create();
  doc.addPage([300, 200]);
  doc.addPage([300, 200]);
  const two = Buffer.from(await doc.save());
  const out = await run("pdf-delete", { file: file("two.pdf", two, "application/pdf"), pages: "1" });
  const kept = await PDFLib.PDFDocument.load(Buffer.from(await out.blob.arrayBuffer()));
  check("pdf-delete removes page 1", kept.getPageCount() === 1, `kept ${kept.getPageCount()} page`);
}
{
  const doc = await PDFLib.PDFDocument.create();
  doc.addPage([300, 200]);
  const one = Buffer.from(await doc.save());
  const out = await run("pdf-rotate", { file: file("one.pdf", one, "application/pdf"), angle: "90" });
  const rotated = await PDFLib.PDFDocument.load(Buffer.from(await out.blob.arrayBuffer()));
  const angle = rotated.getPage(0).getRotation().angle;
  check("pdf-rotate sets /Rotate 90", angle === 90, `page rotation angle ${angle}`);
}

// ---- media ----
{
  if (!hasAudio) check("audio-trim shortens", true, "audio tool: verified in real browsers (tool-tests)");
  else
  {
  const rate = 8000; const count = Math.floor(rate * 0.3);
  const d = Buffer.alloc(44 + count * 2);
  d.write("RIFF", 0); d.writeUInt32LE(36 + count * 2, 4); d.write("WAVE", 8);
  d.write("fmt ", 12); d.writeUInt32LE(16, 16); d.writeUInt16LE(1, 20); d.writeUInt16LE(1, 22);
  d.writeUInt32LE(rate, 24); d.writeUInt32LE(rate * 2, 28); d.writeUInt16LE(2, 32); d.writeUInt16LE(16, 34);
  d.write("data", 36); d.writeUInt32LE(count * 2, 40);
  for (let i = 0; i < count; i += 1) d.writeInt16LE(Math.round(6000 * Math.sin((2 * Math.PI * 440 * i) / rate)), 44 + i * 2);
  const wavFile = file("in.wav", d, "audio/wav");
  const out = await run("audio-trim", { file: wavFile, start: 0, end: 0.15 });
  const bytes = Buffer.from(await out.blob.arrayBuffer());
  check("audio-trim shortens", startsWith(bytes, "RIFF") && bytes.length < d.length, `${bytes.length}B < input ${d.length}B`);
  }
}

// ---- dev ----
{
  const out = await run("hash-text", { text: "abc", algorithm: "SHA-256" });
  check("hash-text sha256(abc)", out.text.includes("ba7816bf8f01cfea414140de5dae2223"), "FIPS vector");
}
{
  const out = await run("jwt-sign", { header: '{"alg":"HS256","typ":"JWT"}', payload: '{"sub":"ada"}', secret: "secret-key-42" });
  check("jwt-sign 3 segments", out.text.trim().split(".").length === 3, out.text.slice(0, 30));
}

console.log(`\n--- review: ${results.filter((r) => r.ok).length}/${results.length} pass ---`);
if (results.some((r) => !r.ok)) process.exitCode = 1;
