// Batch: PDF manipulation with pdf-lib (MIT). Everything runs in the page;
// documents are read whole, so the memory warning applies above ~100 MB.
// pdf-lib is a heavy library, so every run imports it dynamically and the
// first-load bundle stays light.
import { recognizeText } from "../lib/ocr.ts";
import { choice, fileOf, filesOf, flag, num, opts, str } from "./helpers.ts";
import { ToolError, type Field, type Input, type Tool } from "./types.ts";

type PdfLib = typeof import("pdf-lib");
type PdfDoc = Awaited<ReturnType<PdfLib["PDFDocument"]["load"]>>;

const FILE = { en: "PDF file", hi: "पीडीएफ फ़ाइल" };
const PAGES = { en: "Pages", hi: "पेज" };


const bytesOf = async (values: Input): Promise<Uint8Array> => {
  const file = fileOf(values, "file");
  if (!file) throw new ToolError("Choose a PDF file first.", "पहले एक पीडीएफ चुनें।");
  return new Uint8Array(await file.arrayBuffer());
};

/** "1,3-5" into zero-based page indexes, checked against the document. */
export function pageSelection(spec: string, count: number): number[] {
  const picked: number[] = [];
  for (const part of spec.split(",")) {
    const range = part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    if (!range) throw new ToolError(`"${part}" is not a page or range.`, `"${part}" कोई पेज या दायरा नहीं है।`);
    const first = Number(range[1]);
    const last = range[2] === undefined ? first : Number(range[2]);
    if (first < 1 || last < first || last > count) {
      throw new ToolError(`Pages ${first}-${last} do not exist (${count} pages).`, `पेज ${first}-${last} नहीं हैं (कुल ${count})।`);
    }
    for (let page = first; page <= last; page += 1) picked.push(page - 1);
  }
  if (picked.length === 0) throw new ToolError("No pages selected.", "कोई पेज नहीं चुना।");
  return picked;
}

/** One-based page numbers to walk: the listed pages, or all of them. */
export function pagePlan(spec: string, count: number): number[] {
  return spec.trim() === "" ? Array.from({ length: count }, (_, index) => index + 1) : pageSelection(spec, count).map((index) => index + 1);
}

/** Per-page OCR results joined with the same page markers pdf-text uses. */
export function assembleOcr(pages: { page: number; text: string }[]): string {
  return pages.map(({ page, text }) => `--- page ${page} ---\n${text.trim()}`).join("\n\n");
}

const fileBlob = (bytes: Uint8Array, fileName: string) => ({
  kind: "file", blob: new Blob([bytes], { type: "application/pdf" }), fileName,
} as const);

// pdfjs v6 runs parsing and text extraction in a worker. The CSP allows only
// same-origin scripts, so the worker must be served from the site itself:
// scripts/copy-ocr-assets.mjs copies it from node_modules into /pdfjs/, and
// the tools point GlobalWorkerOptions.workerSrc at that URL before any
// getDocument call. In Node (unit tests) pdfjs uses its fake worker instead,
// so the assignment is browser-only.
const env = import.meta.env as { BASE_URL?: string } | undefined;
export const PDF_WORKER_SRC = (env?.BASE_URL ?? "/") + "pdfjs/pdf.worker.min.mjs";

type PdfjsModule = typeof import("pdfjs-dist/legacy/build/pdf.mjs");

/** Open a PDF with pdfjs, with the same-origin worker wired up in browsers. */
const openPdfjs = async (values: Input): Promise<Awaited<ReturnType<PdfjsModule["getDocument"]>["promise"]>> => {
  const { getDocument, GlobalWorkerOptions } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  if (typeof document !== "undefined" && !GlobalWorkerOptions.workerSrc) {
    GlobalWorkerOptions.workerSrc = PDF_WORKER_SRC;
  }
  return getDocument({ data: await bytesOf(values) }).promise;
};

const openPdf = async (values: Input): Promise<PdfDoc> => {
  return openPdfBytes(await bytesOf(values));
};

/** Same guard for bytes that did not come from the form field (pdf-merge). */
const openPdfBytes = async (data: Uint8Array): Promise<PdfDoc> => {
  const { PDFDocument } = await import("pdf-lib");
  try {
    return await PDFDocument.load(data);
  } catch (error) {
    if (error instanceof ToolError) throw error;
    throw new ToolError("That file is not readable as a PDF.", "यह फ़ाइल पीडीएफ के रूप में नहीं खुली।");
  }
};

/**
 * Decode-expansion estimate for file inputs. A decoded page is RGBA
 * (4 bytes per pixel) and scanned pages compress roughly 10:1, so the file
 * size is a fair floor for the largest bitmap held at once.
 */
const decodeMemory = (values: Input): number => (fileOf(values, "file")?.size ?? 0) * 10;

const PAGE_FIELD: Extract<Field, { type: "file" }> = { type: "file", id: "file", label: FILE, accept: ["pdf"] };
const PAGES_FIELD: Extract<Field, { type: "text" }> = { type: "text", id: "pages", label: PAGES, placeholder: "1-3, 5" };

export const pdfTools: Tool[] = [
  {
    id: "pdf-merge",
    name: { en: "Merge PDF", hi: "पीडीएफ जोड़ें" },
    summary: { en: "Several PDFs into one, in the order shown.", hi: "कई पीडीएफ एक में, इसी क्रम में।" },
    category: "pdf",
    input: ["pdf"], output: ["pdf"],
    engine: "browser", runsIn: "browser", network: false, status: "ready",
    accepts: ["pdf"],
    fields: [{ type: "file", id: "file", label: { en: "PDF files", hi: "पीडीएफ फ़ाइलें" }, accept: ["pdf"], multiple: true }],
    run: async (values) => {
      const { PDFDocument } = await import("pdf-lib");
      const files = Array.isArray(values.file) ? values.file : [values.file];
      const list = files.filter((item): item is File => item instanceof File);
      if (list.length < 2) throw new ToolError("Choose at least two PDFs.", "कम से कम दो पीडीएफ चुनें।");
      const merged = await PDFDocument.create();
      for (const file of list) {
        // Some broken files parse far enough for load() to succeed and fail
        // later in copyPages ("reading 'Pages'"); the guard covers the whole
        // per-file step so every path ends in a readable message.
        try {
          const doc = await openPdfBytes(new Uint8Array(await file.arrayBuffer()));
          const pages = await merged.copyPages(doc, doc.getPageIndices());
          pages.forEach((page) => merged.addPage(page));
        } catch (error) {
          if (error instanceof ToolError) throw error;
          throw new ToolError(
            `Could not read "${file.name}" as a PDF. Remove it from the list or replace the file.`,
            `"${file.name}" को PDF के रूप में नहीं पढ़ा जा सका। इसे सूची से हटाएँ या फ़ाइल बदलें।`,
          );
        }
      }
      return fileBlob(await merged.save(), "merged.pdf");
    },
  },
  {
    id: "pdf-split",
    name: { en: "Split PDF", hi: "पीडीएफ बाँटें" },
    summary: { en: "One file per page.", hi: "हर पेज की अलग फ़ाइल।" },
    category: "pdf",
    input: ["pdf"], output: ["pdf"],
    engine: "browser", runsIn: "browser", network: false, status: "ready",
    accepts: ["pdf"],
    fields: [PAGE_FIELD],
    run: async (values) => {
      const { PDFDocument } = await import("pdf-lib");
      const doc = await openPdf(values);
      const outputs: { blob: Blob; fileName: string }[] = [];
      for (const index of doc.getPageIndices()) {
        const single = await PDFDocument.create();
        const [page] = await single.copyPages(doc, [index]);
        single.addPage(page);
        outputs.push(fileBlob(await single.save(), `page-${index + 1}.pdf`));
      }
      return { kind: "files", files: outputs };
    },
  },
  {
    id: "pdf-extract",
    name: { en: "Extract pages", hi: "पेज निकालें" },
    summary: { en: "Keep the pages you list, e.g. 1-3, 5.", hi: "चुने पेज रखें, जैसे 1-3, 5।" },
    category: "pdf",
    input: ["pdf"], output: ["pdf"],
    engine: "browser", runsIn: "browser", network: false, status: "ready",
    accepts: ["pdf"],
    fields: [PAGE_FIELD, PAGES_FIELD],
    run: async (values) => {
      const { PDFDocument } = await import("pdf-lib");
      const doc = await openPdf(values);
      const picked = pageSelection(str(values, "pages"), doc.getPageCount());
      const out = await PDFDocument.create();
      const pages = await out.copyPages(doc, picked);
      pages.forEach((page) => out.addPage(page));
      return fileBlob(await out.save(), "extracted.pdf");
    },
  },
  {
    id: "pdf-delete",
    name: { en: "Delete pages", hi: "पेज हटाएँ" },
    summary: { en: "Remove the pages you list, e.g. 2, 7-9.", hi: "चुने पेज हटाएँ, जैसे 2, 7-9।" },
    category: "pdf",
    input: ["pdf"], output: ["pdf"],
    engine: "browser", runsIn: "browser", network: false, status: "ready",
    accepts: ["pdf"],
    fields: [PAGE_FIELD, PAGES_FIELD],
    run: async (values) => {
      const { PDFDocument } = await import("pdf-lib");
      const doc = await openPdf(values);
      const picked = pageSelection(str(values, "pages"), doc.getPageCount());
      const keep = doc.getPageIndices().filter((index) => !picked.includes(index));
      if (keep.length === 0) throw new ToolError("That would remove every page.", "इससे सारे पेज हट जाएँगे।");
      const out = await PDFDocument.create();
      const pages = await out.copyPages(doc, keep);
      pages.forEach((page) => out.addPage(page));
      return fileBlob(await out.save(), "trimmed.pdf");
    },
  },
  {
    id: "pdf-rotate",
    name: { en: "Rotate PDF", hi: "पीडीएफ घुमाएँ" },
    summary: { en: "Turn pages by 90, 180 or 270 degrees.", hi: "पेज 90, 180 या 270 डिग्री घुमाएँ।" },
    category: "pdf",
    input: ["pdf"], output: ["pdf"],
    engine: "browser", runsIn: "browser", network: false, status: "ready",
    accepts: ["pdf"],
    fields: [
      PAGE_FIELD,
      {
        type: "select", id: "angle", label: { en: "Angle", hi: "कोण" }, default: "90",
        options: opts([["90", "90° clockwise", "90° दाएँ"], ["180", "180°", "180°"], ["270", "90° anticlockwise", "90° बाएँ"]]),
      },
      PAGES_FIELD,
    ],
    run: async (values) => {
      const { degrees } = await import("pdf-lib");
      const doc = await openPdf(values);
      const picked = str(values, "pages").trim() === ""
        ? doc.getPageIndices()
        : pageSelection(str(values, "pages"), doc.getPageCount());
      const turn = num(values, "angle", 90);
      const pages = doc.getPages();
      for (const index of picked) {
        const current = pages[index].getRotation().angle;
        pages[index].setRotation(degrees((current + turn) % 360));
      }
      return fileBlob(await doc.save(), "rotated.pdf");
    },
  },
  {
    id: "pdf-number",
    name: { en: "Number pages", hi: "पेज नंबर लगाएँ" },
    summary: { en: "Stamps 1, 2, 3 … bottom-centre.", hi: "नीचे बीच में 1, 2, 3 … लगाता है।" },
    category: "pdf",
    input: ["pdf"], output: ["pdf"],
    engine: "browser", runsIn: "browser", network: false, status: "ready",
    accepts: ["pdf"],
    fields: [PAGE_FIELD],
    run: async (values) => {
      const { StandardFonts, rgb } = await import("pdf-lib");
      const doc = await openPdf(values);
      const font = await doc.embedFont(StandardFonts.Helvetica);
      doc.getPages().forEach((page, index) => {
        const { width } = page.getSize();
        const label = String(index + 1);
        const size = 11;
        page.drawText(label, {
          x: width / 2 - font.widthOfTextAtSize(label, size) / 2,
          y: 18, size, font, color: rgb(0.25, 0.25, 0.25),
        });
      });
      return fileBlob(await doc.save(), "numbered.pdf");
    },
  },
  {
    id: "pdf-watermark",
    name: { en: "Watermark PDF", hi: "पीडीएफ वॉटरमार्क" },
    summary: { en: "Diagonal text across every page.", hi: "हर पेज पर तिरछा टेक्स्ट।" },
    category: "pdf",
    input: ["pdf"], output: ["pdf"],
    engine: "browser", runsIn: "browser", network: false, status: "ready",
    accepts: ["pdf"],
    fields: [PAGE_FIELD, { type: "text", id: "text", label: { en: "Watermark text", hi: "वॉटरमार्क टेक्स्ट" }, placeholder: "DRAFT" }],
    run: async (values) => {
      const { StandardFonts, rgb, degrees } = await import("pdf-lib");
      const label = str(values, "text").trim();
      if (label === "") throw new ToolError("Enter the watermark text.", "वॉटरमार्क टेक्स्ट लिखें।");
      const doc = await openPdf(values);
      const font = await doc.embedFont(StandardFonts.HelveticaBold);
      for (const page of doc.getPages()) {
        const { width, height } = page.getSize();
        const size = Math.min(width, height) / 6;
        page.drawText(label, {
          x: width / 2 - font.widthOfTextAtSize(label, size) / 2,
          y: height / 2 - size / 3,
          size, font, color: rgb(0.6, 0.6, 0.6), opacity: 0.35, rotate: degrees(35),
        });
      }
      return fileBlob(await doc.save(), "watermarked.pdf");
    },
  },
  {
    id: "pdf-organize",
    name: { en: "Organize pages", hi: "पेज का क्रम बदलें" },
    summary: { en: "Reorder pages by a list, e.g. 3,1,2.", hi: "सूची से पेज क्रम बदलें, जैसे 3,1,2।" },
    category: "pdf",
    input: ["pdf"], output: ["pdf"],
    engine: "browser", runsIn: "browser", network: false, status: "ready",
    accepts: ["pdf"],
    fields: [PAGE_FIELD, PAGES_FIELD],
    run: async (values) => {
      const { PDFDocument } = await import("pdf-lib");
      const doc = await openPdf(values);
      const order = pageSelection(str(values, "pages"), doc.getPageCount());
      const out = await PDFDocument.create();
      const pages = await out.copyPages(doc, order);
      pages.forEach((page) => out.addPage(page));
      return fileBlob(await out.save(), "reordered.pdf");
    },
  },
  {
    id: "pdf-text",
    name: { en: "PDF text", hi: "पीडीएफ टेक्स्ट" },
    summary: { en: "Extracts the text layer with pdfjs. Scans stay empty.", hi: "pdfjs से टेक्स्ट परत निकालता है। स्कैन खाली रहेंगे।" },
    category: "pdf",
    input: ["pdf"], output: ["txt"],
    engine: "browser", runsIn: "browser", network: false, status: "ready",
    accepts: ["pdf"],
    fields: [PAGE_FIELD],
    run: async (values) => {
      const pdf = await openPdfjs(values);
      const lines: string[] = [];
      for (let index = 1; index <= pdf.numPages; index += 1) {
        const page = await pdf.getPage(index);
        const content = await page.getTextContent();
        const pageText = content.items.map((item) => ("str" in item ? item.str : "")).join(" ");
        lines.push(`--- page ${index} ---\n${pageText}`);
      }
      return { kind: "text" as const, text: lines.join("\n\n"), fileName: "text.txt" };
    },
  },
  {
    id: "image-pdf",
    name: { en: "Image to PDF", hi: "चित्र से पीडीएफ" },
    summary: { en: "JPG or PNG images, one per page, in order.", hi: "JPG या PNG चित्र, क्रम से हर पेज पर एक।" },
    category: "pdf",
    input: ["jpg", "png"], output: ["pdf"],
    engine: "browser", runsIn: "browser", network: false, status: "ready",
    accepts: ["jpg", "jpeg", "png"],
    fields: [{ type: "file", id: "file", label: { en: "Images", hi: "चित्र" }, accept: ["jpg", "jpeg", "png"], multiple: true }],
    run: async (values) => {
      const { PDFDocument } = await import("pdf-lib");
      const files = Array.isArray(values.file) ? values.file : [values.file];
      const list = files.filter((item): item is File => item instanceof File);
      if (list.length === 0) throw new ToolError("Choose at least one image.", "कम से कम एक चित्र चुनें।");
      const doc = await PDFDocument.create();
      for (const file of list) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const isPng = file.type === "image/png" || bytes[0] === 0x89;
        const image = isPng ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
        const page = doc.addPage([image.width, image.height]);
        page.drawImage(image, { x: 0, y: 0, width: image.width, height: image.height });
      }
      return fileBlob(await doc.save(), "images.pdf");
    },
  },
  {
    id: "pdf-images",
    name: { en: "PDF to images", hi: "पीडीएफ से चित्र" },
    summary: { en: "Renders the chosen pages to PNG or JPEG pictures.", hi: "चुने पेज PNG या JPEG चित्रों में बदलता है।" },
    category: "pdf",
    input: ["pdf"], output: ["png", "jpg"],
    engine: "browser", runsIn: "browser", network: false, status: "ready",
    accepts: ["pdf"],
    fields: [
      PAGE_FIELD,
      {
        type: "select", id: "format", label: { en: "Image format", hi: "चित्र प्रारूप" }, default: "png",
        options: opts([["png", "PNG", "PNG"], ["jpg", "JPEG", "JPEG"]]),
      },
      { type: "number", id: "scale", label: { en: "Zoom (1 = 72 dpi)", hi: "ज़ूम (1 = 72 dpi)" }, default: 2, min: 0.5, max: 4, step: 0.5 },
      PAGES_FIELD,
    ],
    memory: decodeMemory,
    run: async (values, context) => {
      const pdf = await openPdfjs(values);
      const picked = pagePlan(str(values, "pages"), pdf.numPages).map((page) => page - 1);
      const format = choice(values, "format", "png");
      const scale = num(values, "scale", 2);
      const outputs: { blob: Blob; fileName: string }[] = [];
      for (let step = 0; step < picked.length; step += 1) {
        if (context.signal.aborted) throw new DOMException("Cancelled", "AbortError");
        const page = await pdf.getPage(picked[step] + 1);
        const viewport = page.getViewport({ scale });
        const canvas = new OffscreenCanvas(viewport.width, viewport.height);
        const draw = canvas.getContext("2d")!;
        // pdfjs v6 wants the canvas alongside the context; with an
        // OffscreenCanvas it is the same object the context points at.
        await page.render({
          canvas: canvas as unknown as HTMLCanvasElement,
          canvasContext: draw as unknown as CanvasRenderingContext2D,
          viewport,
        }).promise;
        const blob = await canvas.convertToBlob({
          type: format === "jpg" ? "image/jpeg" : "image/png", quality: 0.92,
        });
        outputs.push({ blob, fileName: `page-${picked[step] + 1}.${format}` });
        page.cleanup();
        context.progress((step + 1) / picked.length);
      }
      return outputs.length === 1
        ? { kind: "file" as const, ...outputs[0] }
        : { kind: "files" as const, files: outputs };
    },
  },
  {
    id: "pdf-forms",
    name: { en: "Fill PDF forms", hi: "पीडीएफ फ़ॉर्म भरें" },
    summary: {
      en: "Lists form fields, or fills them from name=value lines.",
      hi: "फ़ॉर्म फ़ील्ड बताता है, या name=value पंक्तियों से भरता है।",
    },
    category: "pdf",
    input: ["pdf"], output: ["pdf", "txt"],
    engine: "browser", runsIn: "browser", network: false, status: "ready",
    accepts: ["pdf"],
    fields: [
      PAGE_FIELD,
      { type: "toggle", id: "list", label: { en: "List fields only", hi: "सिर्फ़ फ़ील्ड बताएँ" }, default: false },
      {
        type: "textarea", id: "values", label: { en: "Values (name=value per line)", hi: "मान (हर पंक्ति name=value)" },
        placeholder: "fullname=Ada Lovelace\nagree=true",
      },
    ],
    memory: decodeMemory,
    run: async (values) => {
      const { PDFTextField, PDFCheckBox } = await import("pdf-lib");
      const doc = await openPdf(values);
      const fields = doc.getForm().getFields();
      const labelOf = (field: { constructor: { name: string } }) =>
        field.constructor.name.replace(/^PDF/, "").replace(/Field$/, "").toLowerCase();
      if (flag(values, "list")) {
        const names = fields.map((field) => `${field.getName()} — ${labelOf(field)}`);
        return { kind: "text" as const, text: names.join("\n"), fileName: "fields.txt" };
      }
      if (fields.length === 0) {
        throw new ToolError("This PDF has no form fields.", "इस पीडीएफ में कोई फ़ॉर्म फ़ील्ड नहीं है।");
      }
      const lines = str(values, "values").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
      if (lines.length === 0) {
        throw new ToolError('Add at least one "name=value" line, or tick "List fields only".',
          'कम से कम एक "name=value" पंक्ति लिखें, या "सिर्फ़ फ़ील्ड बताएँ" चुनें।');
      }
      const known = new Map(fields.map((field) => [field.getName(), field]));
      for (const line of lines) {
        const equals = line.indexOf("=");
        if (equals < 1) throw new ToolError(`"${line}" is not a name=value line.`, `"${line}" कोई name=value पंक्ति नहीं है।`);
        const name = line.slice(0, equals).trim();
        const value = line.slice(equals + 1).trim();
        const field = known.get(name);
        if (!field) throw new ToolError(`No form field named "${name}".`, `"${name}" नाम का कोई फ़ील्ड नहीं।`);
        if (field instanceof PDFTextField) field.setText(value);
        else if (field instanceof PDFCheckBox) {
          if (/^(true|yes|on|1)$/i.test(value)) field.check();
          else if (/^(false|no|off|0)$/i.test(value)) field.uncheck();
          else throw new ToolError(`"${name}" is a checkbox; use true or false.`, `"${name}" चेकबॉक्स है; true या false लिखें।`);
        } else {
          throw new ToolError(`"${name}" is a ${labelOf(field)} field; only text and checkbox fields are filled.`,
            `"${name}" एक ${labelOf(field)} फ़ील्ड है; सिर्फ़ टेक्स्ट और चेकबॉक्स भरे जाते हैं।`);
        }
      }
      return fileBlob(await doc.save(), "filled.pdf");
    },
  },
  {
    id: "pdf-scan",
    name: { en: "Scan to PDF", hi: "स्कैन से पीडीएफ" },
    summary: {
      en: "Image files into one PDF, one per page, in file order.",
      hi: "चित्र फ़ाइलें एक पीडीएफ में, क्रम से हर पेज पर एक।",
    },
    category: "pdf",
    input: ["jpg", "png"], output: ["pdf"],
    engine: "browser", runsIn: "browser", network: false, status: "ready",
    accepts: ["jpg", "jpeg", "png"],
    fields: [
      { type: "file", id: "file", label: { en: "Images", hi: "चित्र" }, accept: ["jpg", "jpeg", "png"], multiple: true },
      {
        type: "select", id: "size", label: { en: "Page size", hi: "पेज आकार" }, default: "original",
        options: opts([["original", "Same as the image", "चित्र जितना"], ["a4", "A4 with a margin", "A4, मार्जिन सहित"]]),
      },
    ],
    memory: (values: Input) => filesOf(values, "file").reduce((sum, file) => sum + file.size, 0) * 4,
    run: async (values) => {
      const { PDFDocument } = await import("pdf-lib");
      const files = filesOf(values, "file");
      if (files.length === 0) throw new ToolError("Choose at least one image.", "कम से कम एक चित्र चुनें।");
      const doc = await PDFDocument.create();
      const a4 = choice(values, "size", "original") === "a4";
      for (const file of files) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const isPng = file.type === "image/png" || bytes[0] === 0x89;
        const image = isPng ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
        if (a4) {
          const margin = 24;
          const width = 595.28;
          const height = 841.89;
          const fit = Math.min((width - margin * 2) / image.width, (height - margin * 2) / image.height);
          const page = doc.addPage([width, height]);
          page.drawImage(image, {
            x: (width - image.width * fit) / 2,
            y: (height - image.height * fit) / 2,
            width: image.width * fit, height: image.height * fit,
          });
        } else {
          const page = doc.addPage([image.width, image.height]);
          page.drawImage(image, { x: 0, y: 0, width: image.width, height: image.height });
        }
      }
      return fileBlob(await doc.save(), "scanned.pdf");
    },
  },
  {
    id: "pdf-ocr",
    name: { en: "OCR PDF", hi: "पीडीएफ OCR" },
    summary: {
      en: "Reads scanned pages with the on-device OCR engine. Needs the eng/hin traineddata files.",
      hi: "स्कैन किए पेज इसी डिवाइस के OCR इंजन से पढ़ता है। eng/hin traineddata फ़ाइलें चाहिए।",
    },
    category: "pdf",
    input: ["pdf"], output: ["txt"],
    engine: "browser", runsIn: "browser", network: false, status: "ready",
    accepts: ["pdf"],
    fields: [
      PAGE_FIELD,
      {
        type: "select", id: "lang", label: { en: "Language", hi: "भाषा" }, default: "eng",
        options: opts([
          ["eng", "English", "अंग्रेज़ी"],
          ["hin", "Hindi", "हिन्दी"],
          ["eng+hin", "English + Hindi", "अंग्रेज़ी + हिन्दी"],
        ]),
      },
      PAGES_FIELD,
    ],
    memory: decodeMemory,
    run: async (values, context) => {
      const pdf = await openPdfjs(values);
      const picked = pagePlan(str(values, "pages"), pdf.numPages);
      const lang = choice(values, "lang", "eng");
      const results: { page: number; text: string }[] = [];
      for (let step = 0; step < picked.length; step += 1) {
        if (context.signal.aborted) throw new DOMException("Cancelled", "AbortError");
        const page = await pdf.getPage(picked[step]);
        const viewport = page.getViewport({ scale: 2 });
        const canvas = new OffscreenCanvas(viewport.width, viewport.height);
        const draw = canvas.getContext("2d")!;
        await page.render({
          canvas: canvas as unknown as HTMLCanvasElement,
          canvasContext: draw as unknown as CanvasRenderingContext2D,
          viewport,
        }).promise;
        const blob = await canvas.convertToBlob({ type: "image/png" });
        const image = new File([blob], `page-${picked[step]}.png`, { type: "image/png" });
        page.cleanup();
        const text = await recognizeText(image, lang, {
          signal: context.signal,
          progress: (within) => context.progress((step + within) / picked.length),
          lang: context.lang,
        });
        results.push({ page: picked[step], text });
      }
      return { kind: "text" as const, text: assembleOcr(results), fileName: "ocr.txt" };
    },
  },
  {
    id: "pdf-crop",
    name: { en: "Crop PDF", hi: "पीडीएफ काटें" },
    summary: {
      en: "Shrinks the crop box of the chosen pages by insets; no content is deleted.",
      hi: "चुने पेजों का क्रॉप बॉक्स इनसेट से घटाता है; कोई सामग्री नहीं मिटती।",
    },
    category: "pdf",
    input: ["pdf"], output: ["pdf"],
    engine: "browser", runsIn: "browser", network: false, status: "ready",
    accepts: ["pdf"],
    fields: [
      PAGE_FIELD,
      PAGES_FIELD,
      {
        type: "select", id: "unit", label: { en: "Unit", hi: "इकाई" }, default: "pt",
        options: opts([["pt", "Points (1/72 in)", "पॉइंट (1/72 इंच)"], ["mm", "Millimetres", "मिलीमीटर"]]),
      },
      { type: "number", id: "left", label: { en: "Left", hi: "बाएँ" }, default: 0, min: 0 },
      { type: "number", id: "top", label: { en: "Top", hi: "ऊपर" }, default: 0, min: 0 },
      { type: "number", id: "right", label: { en: "Right", hi: "दाएँ" }, default: 0, min: 0 },
      { type: "number", id: "bottom", label: { en: "Bottom", hi: "नीचे" }, default: 0, min: 0 },
    ],
    memory: decodeMemory,
    run: async (values, context) => {
      const doc = await openPdf(values);
      const scale = choice(values, "unit", "pt") === "mm" ? 72 / 25.4 : 1;
      const insets = {
        left: num(values, "left", 0) * scale,
        top: num(values, "top", 0) * scale,
        right: num(values, "right", 0) * scale,
        bottom: num(values, "bottom", 0) * scale,
      };
      if (insets.left < 0 || insets.top < 0 || insets.right < 0 || insets.bottom < 0) {
        throw new ToolError("Insets cannot be negative.", "इनसेट ऋणात्मक नहीं हो सकते।");
      }
      if (insets.left === 0 && insets.top === 0 && insets.right === 0 && insets.bottom === 0) {
        throw new ToolError("Nothing to crop: all insets are zero.", "काटने को कुछ नहीं: सभी इनसेट शून्य हैं।");
      }
      const picked = pagePlan(str(values, "pages"), doc.getPageCount());
      for (let step = 0; step < picked.length; step += 1) {
        if (context.signal.aborted) throw new DOMException("Cancelled", "AbortError");
        const page = doc.getPage(picked[step] - 1);
        const box = page.getCropBox();
        const width = box.width - insets.left - insets.right;
        const height = box.height - insets.top - insets.bottom;
        if (width <= 0 || height <= 0) {
          throw new ToolError(`The insets are larger than the page on page ${picked[step]}.`,
            `पेज ${picked[step]} पर इनसेट पेज से बड़े हैं।`);
        }
        page.setCropBox(box.x + insets.left, box.y + insets.bottom, width, height);
        context.progress((step + 1) / picked.length);
      }
      return fileBlob(await doc.save(), "cropped.pdf");
    },
  },
];
