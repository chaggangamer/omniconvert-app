// Tests for the PDF batch. Fixtures are built with pdf-lib itself, so the
// suite stays self-contained.
import test from "node:test";
import assert from "node:assert/strict";
import zlib from "node:zlib";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

import { pageSelection } from "../../src/tools/pdf.ts";
import { findTool } from "../../src/tools/registry.ts";

const context = { signal: new AbortController().signal, progress: () => {}, lang: "en" };
const run = async (id, values) => await findTool(id).run(values, context);
const failure = async (id, values) => {
  try {
    await run(id, values);
    return null;
  } catch (error) {
    return error.text ? error.text.en : error.message;
  }
};

async function makePdf(pages, label = "P") {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let index = 0; index < pages; index += 1) {
    const page = doc.addPage([300 + index * 10, 400]);
    page.drawText(`${label}${index + 1}`, { x: 20, y: 380, size: 12, font, color: rgb(0, 0, 0) });
  }
  return doc.save();
}

const pdfFile = async (pages, name = "doc.pdf") =>
  new File([await makePdf(pages)], name, { type: "application/pdf" });

const pageCount = async (blob) => (await PDFDocument.load(new Uint8Array(await blob.arrayBuffer()))).getPageCount();

test("pageSelection parses lists and ranges and rejects the impossible", () => {
  assert.deepEqual(pageSelection("1, 3-5", 6), [0, 2, 3, 4]);
  assert.deepEqual(pageSelection("2", 3), [1]);
  assert.throws(() => pageSelection("4-2", 6), /not a page or range|do not exist/);
  assert.throws(() => pageSelection("7", 6), /do not exist/);
  assert.throws(() => pageSelection("x", 6), /not a page/);
});

test("pdf-merge concatenates pages in order", async () => {
  const merged = await run("pdf-merge", { file: [await pdfFile(3, "a.pdf"), await pdfFile(2, "b.pdf")] });
  assert.equal(merged.kind, "file");
  assert.equal(merged.fileName, "merged.pdf");
  assert.equal(await pageCount(merged.blob), 5);
  await assert.rejects(run("pdf-merge", { file: [await pdfFile(1)] }), /at least two/);
});

test("pdf-split emits one file per page", async () => {
  const out = await run("pdf-split", { file: await pdfFile(3) });
  assert.equal(out.kind, "files");
  assert.deepEqual(out.files.map((f) => f.fileName), ["page-1.pdf", "page-2.pdf", "page-3.pdf"]);
  for (const item of out.files) assert.equal(await pageCount(item.blob), 1);
});

test("pdf-extract and pdf-delete honour the page list", async () => {
  const extracted = await run("pdf-extract", { file: await pdfFile(3), pages: "1, 3" });
  assert.equal(await pageCount(extracted.blob), 2);
  const trimmed = await run("pdf-delete", { file: await pdfFile(3), pages: "2" });
  assert.equal(await pageCount(trimmed.blob), 2);
  assert.match(await failure("pdf-delete", { file: await pdfFile(1), pages: "1" }), /remove every page/);
  assert.match(await failure("pdf-extract", { file: await pdfFile(3), pages: "9" }), /do not exist/);
});

test("pdf-rotate turns the whole document or single pages, cumulatively", async () => {
  const once = await run("pdf-rotate", { file: await pdfFile(2), angle: "90", pages: "" });
  const doc = await PDFDocument.load(new Uint8Array(await once.blob.arrayBuffer()));
  assert.deepEqual(doc.getPages().map((page) => page.getRotation().angle), [90, 90]);
  const turned = new File([await once.blob.arrayBuffer()], "r.pdf", { type: "application/pdf" });
  const twice = await run("pdf-rotate", { file: turned, angle: "90", pages: "1" });
  const doc2 = await PDFDocument.load(new Uint8Array(await twice.blob.arrayBuffer()));
  assert.deepEqual(doc2.getPages().map((page) => page.getRotation().angle), [180, 90]);
});

test("pdf-number and pdf-watermark stamp every page", async () => {
  const numbered = await run("pdf-number", { file: await pdfFile(2) });
  assert.equal(await pageCount(numbered.blob), 2);
  const watermarked = await run("pdf-watermark", { file: await pdfFile(2), text: "DRAFT" });
  assert.equal(await pageCount(watermarked.blob), 2);
  assert.match(await failure("pdf-watermark", { file: await pdfFile(1), text: "  " }), /watermark text/i);
});

// A real PNG (RGB, one grey pixel per row) built with node zlib.
function makePng() {
  const table = [...Array(256)].map((_, n) => {
    let c = n;
    for (let bit = 0; bit < 8; bit += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buffer) => {
    let c = 0xffffffff;
    for (const byte of buffer) c = table[(c ^ byte) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const out = Buffer.alloc(8 + data.length + 4);
    out.writeUInt32BE(data.length, 0);
    out.write(type, 4, "ascii");
    data.copy(out, 8);
    out.writeUInt32BE(crc(out.subarray(4, 8 + data.length)), 8 + data.length);
    return out;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(1, 0);
  ihdr.writeUInt32BE(1, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type RGB
  const raw = Buffer.from([0, 128, 128, 128]); // filter byte + one RGB pixel
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([
    signature, chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0)),
  ]);
}

test("image-pdf embeds PNGs one per page", async () => {
  const files = [
    new File([makePng()], "one.png", { type: "image/png" }),
    new File([makePng()], "two.png", { type: "image/png" }),
  ];
  const out = await run("image-pdf", { file: files });
  assert.equal(await pageCount(out.blob), 2);
  await assert.rejects(run("image-pdf", { file: [] }), /at least one image/);
});

test("corrupt input is refused with a readable message", async () => {
  const junk = new File([Uint8Array.from([1, 2, 3, 4])], "junk.pdf", { type: "application/pdf" });
  assert.match(await failure("pdf-split", { file: junk }), /not readable as a PDF/);
  assert.match(await failure("pdf-split", { file: null }), /Choose a PDF/);
});


test('pdf-organize reorders and pdf-text extracts the text layer', async () => {
  const reordered = await run('pdf-organize', { file: await pdfFile(3), pages: '3,1,2' });
  assert.equal(await pageCount(reordered.blob), 3);
  const text = await run('pdf-text', { file: await pdfFile(2, 't.pdf') });
  assert.ok(text.text.includes('--- page 1 ---'), 'per-page markers');
  assert.ok(text.text.includes('P1') && text.text.includes('P2'), 'page labels extracted');
  assert.match(await rejectText2('pdf-text', { file: null }), /Choose a PDF/);
});

async function rejectText2(id, values) {
  try { await findTool(id).run(values, context); return null; }
  catch (error) { return error.text ? error.text.en : error.message; }
}

// ---- batch 1: pdf-images, pdf-forms, pdf-scan, pdf-ocr ----

async function makeFormPdf() {
  const doc = await PDFDocument.create();
  const page = doc.addPage([200, 200]);
  const form = doc.getForm();
  form.createTextField("fullname");
  form.createCheckBox("agree");
  form.createTextField("city");
  // A checkbox only has on/off states once it has a widget; real forms always
  // carry one, so the fixture adds it to the page like a form editor would.
  form.getCheckBox("agree").addToPage(page);
  return new File([await doc.save()], "form.pdf", { type: "application/pdf" });
}

test("pdf-forms lists field names with their types", async () => {
  const listed = await run("pdf-forms", { file: await makeFormPdf(), list: true });
  assert.equal(listed.kind, "text");
  assert.ok(listed.text.includes("fullname — text"), "text field named");
  assert.ok(listed.text.includes("agree — checkbox"), "checkbox named");
  assert.ok(listed.text.includes("city — text"), "second text field named");
});

test("pdf-forms fills text fields and toggles checkboxes", async () => {
  const out = await run("pdf-forms", {
    file: await makeFormPdf(),
    values: "fullname = Ada Lovelace\nagree=true\ncity=London",
  });
  assert.equal(out.kind, "file");
  assert.equal(out.fileName, "filled.pdf");
  const doc = await PDFDocument.load(new Uint8Array(await out.blob.arrayBuffer()));
  const form = doc.getForm();
  assert.equal(form.getTextField("fullname").getText(), "Ada Lovelace");
  assert.equal(form.getCheckBox("agree").isChecked(), true);
  assert.equal(form.getTextField("city").getText(), "London");
});

test("pdf-forms unchecks on false and refuses unknown or malformed lines", async () => {
  const filled = await run("pdf-forms", { file: await makeFormPdf(), values: "agree=false" });
  const doc = await PDFDocument.load(new Uint8Array(await filled.blob.arrayBuffer()));
  assert.equal(doc.getForm().getCheckBox("agree").isChecked(), false);
  assert.match(await failure("pdf-forms", { file: await makeFormPdf(), values: "nope=1" }), /No form field named/);
  assert.match(await failure("pdf-forms", { file: await makeFormPdf(), values: "fullname" }), /name=value/);
  assert.match(await failure("pdf-forms", { file: await makeFormPdf(), values: "   " }), /name=value/);
  assert.match(await failure("pdf-forms", { file: await makeFormPdf(), values: "agree=maybe" }), /checkbox/);
});

test("pdf-scan packs images in file order, original size or A4", async () => {
  const png = makePng();
  const out = await run("pdf-scan", {
    file: [
      new File([png], "first.png", { type: "image/png" }),
      new File([png], "second.png", { type: "image/png" }),
    ],
  });
  assert.equal(out.fileName, "scanned.pdf");
  const doc = await PDFDocument.load(new Uint8Array(await out.blob.arrayBuffer()));
  assert.equal(doc.getPageCount(), 2, "one page per image");
  const a4 = await run("pdf-scan", { file: [new File([png], "p.png", { type: "image/png" })], size: "a4" });
  const a4doc = await PDFDocument.load(new Uint8Array(await a4.blob.arrayBuffer()));
  const size = a4doc.getPage(0).getSize();
  assert.ok(Math.abs(size.width - 595.28) < 0.5 && Math.abs(size.height - 841.89) < 0.5, "A4 page box");
  await assert.rejects(run("pdf-scan", { file: [] }), /at least one image/);
});

test("pdf-images registers ready with a memory estimate and refuses a missing file", async () => {
  const tool = findTool("pdf-images");
  assert.equal(tool.status, "ready");
  assert.ok(tool.memory({ file: new File([new Uint8Array(1000)], "a.pdf") }) > 1000,
    "decoded pages are larger than the compressed file");
  assert.match(await failure("pdf-images", { file: null }), /Choose a PDF/);
});

test("pdf-ocr plans pages from the pdfjs document and assembles markers", async () => {
  const { pagePlan, assembleOcr } = await import("../../src/tools/pdf.ts");
  const file = await pdfFile(3);
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const pdf = await getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  assert.deepEqual(pagePlan("1, 3", pdf.numPages), [1, 3]);
  assert.deepEqual(pagePlan("", pdf.numPages), [1, 2, 3]);
  assert.throws(() => pagePlan("9", pdf.numPages), /do not exist/);
  const text = assembleOcr([{ page: 2, text: "  hello  " }, { page: 1, text: "first" }]);
  assert.ok(text.includes("--- page 2 ---\nhello"), "marker with trimmed text");
  assert.ok(text.startsWith("--- page 2 ---"), "kept the OCR order, not the page order");
  assert.match(await failure("pdf-ocr", { file: null }), /Choose a PDF/);
});

test("pdf-crop insets the crop box of the chosen pages and leaves the rest", async () => {
  const file = await pdfFile(2);
  const out = await run("pdf-crop", { file, pages: "1", left: 50, bottom: 50 });
  assert.equal(out.fileName, "cropped.pdf");
  const doc = await PDFDocument.load(new Uint8Array(await out.blob.arrayBuffer()));
  const first = doc.getPage(0).getCropBox();
  const second = doc.getPage(1).getCropBox();
  assert.ok(Math.abs(first.x - 50) < 0.01 && Math.abs(first.y - 50) < 0.01, "insets move the origin");
  assert.ok(Math.abs(first.width - 250) < 0.01 && Math.abs(first.height - 350) < 0.01, "box shrinks by the insets");
  assert.ok(Math.abs(second.x) < 0.01 && Math.abs(second.width - 310) < 0.01, "unselected pages keep their box");
  const mm = await run("pdf-crop", { file, pages: "", unit: "mm", left: 25.4 });
  const mmDoc = await PDFDocument.load(new Uint8Array(await mm.blob.arrayBuffer()));
  const mmBox = mmDoc.getPage(0).getCropBox();
  assert.ok(Math.abs(mmBox.x - 72) < 0.01 && Math.abs(mmBox.width - 228) < 0.01, "25.4 mm is 72 pt");
  await assert.rejects(run("pdf-crop", { file, left: 0, top: 0, right: 0, bottom: 0 }), /Nothing to crop/);
  await assert.rejects(run("pdf-crop", { file, left: 500 }), /larger than the page/);
  await assert.rejects(run("pdf-crop", { file, left: -5 }), /negative/);
  await assert.rejects(run("pdf-crop", { file: null }), /Choose a PDF/);
  const junk = new File([Uint8Array.from([1, 2, 3, 4])], "junk.pdf", { type: "application/pdf" });
  await assert.rejects(run("pdf-crop", { file: junk }), /not readable as a PDF/);
});

test("the pdfjs worker ships as a same-origin asset and workerSrc points at it", async () => {
  const { readFileSync } = await import("node:fs");
  // The build copies the worker from node_modules into the served asset tree,
  // exactly like the tesseract worker; no CDN under the CSP.
  const script = readFileSync("scripts/copy-ocr-assets.mjs", "utf8");
  assert.match(script, /pdf\.worker\.min\.mjs/);
  // The tools set GlobalWorkerOptions.workerSrc to the same-origin URL, but
  // only in the browser: Node tests keep pdfjs on its fake worker.
  const source = readFileSync("src/tools/pdf.ts", "utf8");
  assert.match(source, /GlobalWorkerOptions\.workerSrc = PDF_WORKER_SRC/);
  assert.match(source, /typeof document !== "undefined"/);
  const { PDF_WORKER_SRC } = await import("../../src/tools/pdf.ts");
  assert.match(PDF_WORKER_SRC, /\/pdfjs\/pdf\.worker\.min\.mjs$/);
});
