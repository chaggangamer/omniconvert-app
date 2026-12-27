// Copies the tesseract.js worker, the three LSTM cores and the eng and hin
// language data into brand/ocr/. vite's publicDir is brand/, so both the dev
// server and every build then serve /ocr/* with nothing fetched from a CDN.
// The tracked copies of the language data stay in public/ocr (source of
// truth); everything in brand/ocr/ is generated.
// It also copies the pdf.js worker into brand/pdfjs/, because pdfjs v6 needs
// GlobalWorkerOptions.workerSrc pointed at a same-origin script under the
// CSP (src/tools/pdf.ts does that).
import { copyFileSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const publicOcr = join(root, "public", "ocr");
const brandOcr = join(root, "brand", "ocr");
mkdirSync(brandOcr, { recursive: true });

// src/lib/ocr.ts starts the worker with OEM 1 (LSTM_ONLY) and never sets
// legacyCore, so tesseract.js only ever loads a "*-lstm.wasm.js" core and
// picks one by CPU support (relaxed SIMD, SIMD or plain) in
// tesseract.js/src/worker-script/browser/getCore.js. Each .wasm.js embeds
// its wasm as base64, so the plain .wasm files and the non-LSTM cores are
// never requested. Serving them anyway cost about 24 MB per build.
const copies = [
  ["tesseract.js", "dist/worker.min.js", "worker.min.js"],
  ["tesseract.js-core", "tesseract-core-relaxedsimd-lstm.wasm.js", "tesseract-core-relaxedsimd-lstm.wasm.js"],
  ["tesseract.js-core", "tesseract-core-simd-lstm.wasm.js", "tesseract-core-simd-lstm.wasm.js"],
  ["tesseract.js-core", "tesseract-core-lstm.wasm.js", "tesseract-core-lstm.wasm.js"],
];

for (const [from, file, to] of copies) {
  copyFileSync(join(root, "node_modules", from, file), join(brandOcr, to));
  console.log(`ocr asset: brand/ocr/${to}`);
}

// The language data is hand-fetched once and tracked in public/ocr; every
// run refreshes the generated copy that actually gets served from /ocr/.
const traineddata = readdirSync(publicOcr).filter((name) => name.endsWith(".traineddata"));
for (const name of traineddata) {
  copyFileSync(join(publicOcr, name), join(brandOcr, name));
  console.log(`ocr asset: brand/ocr/${name}`);
}
console.log(traineddata.length > 0
  ? `language data present: ${traineddata.join(", ")}`
  : "language data missing: drop eng.traineddata and hin.traineddata into public/ocr/");

// vite copies all of brand/ into the build, so a file an earlier version of
// this script left in brand/ocr would keep shipping. Remove every file the
// app cannot request.
const expected = new Set([...copies.map(([, , to]) => to), ...traineddata]);
for (const name of readdirSync(brandOcr)) {
  const stale = join(brandOcr, name);
  if (!expected.has(name) && statSync(stale).isFile()) {
    rmSync(stale);
    console.log(`removed stale brand/ocr/${name}`);
  }
}

// The pdf.js worker for pdf-text, pdf-images and pdf-ocr. Legacy build, ESM:
// the tools load it as a module worker from /pdfjs/.
const pdfWorker = join(root, "node_modules", "pdfjs-dist", "legacy", "build", "pdf.worker.min.mjs");
const brandPdfjs = join(root, "brand", "pdfjs");
mkdirSync(brandPdfjs, { recursive: true });
copyFileSync(pdfWorker, join(brandPdfjs, "pdf.worker.min.mjs"));
console.log("pdf asset: brand/pdfjs/pdf.worker.min.mjs");
