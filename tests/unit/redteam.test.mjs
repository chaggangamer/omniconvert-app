// Red-team regressions: hostile fixtures built in this file and fired at the
// shipped guards. Anything that fails here is either a fix in the security
// layer or a routed report for another lane. Run with: node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import { Worker as NodeWorker } from "node:worker_threads";

import { zipSync, strToU8 } from "fflate";
import { checkArchiveEntry, mergePlain, jsonSafeParse } from "../../src/lib/caps.ts";
import { sanitizeSvg } from "../../src/lib/sanitize.ts";
import { askWorker } from "../../src/workers/client.ts";
import { MAX_LIMIT_MS, startDeadline } from "../../src/workers/limit.ts";
import { MATCH_LIMIT, listMatches } from "../../src/lib/regex.ts";
import { findTool } from "../../src/tools/registry.ts";

const context = { signal: new AbortController().signal, progress: () => {}, lang: "en" };
const run = async (id, values) => await findTool(id).run(values, context);
const rejectText = async (id, values) => {
  try {
    await run(id, values);
    return null;
  } catch (error) {
    return error.text ? error.text.en : error.message;
  }
};

// --- 1. zip bombs ----------------------------------------------------------

test("a highly compressible bomb is refused by the ratio cap", async () => {
  // 40 MiB of zeros deflate to a few KiB at level 9: far past the 200:1 cap.
  const bomb = zipSync({ "zeros.bin": [new Uint8Array(40 * 1024 * 1024), { level: 9 }] });
  assert.ok(bomb.length < 512 * 1024, "fixture must actually compress tiny");
  assert.match(await rejectText("zip-extract", { file: new File([bomb], "bomb.zip") }),
    /refused.*ratio/);
});

test("a layered zip bomb (zip inside zip) detonates only at the second layer", async () => {
  // The outer entry is just a small zip file, so layer 1 looks innocent and
  // extracts; the cap fires when the extracted inner archive is expanded.
  const inner = zipSync({ "zeros.bin": [new Uint8Array(8 * 1024 * 1024), { level: 9 }] });
  const outer = zipSync({ "nested.zip": [inner, { level: 9 }] });
  const layer1 = await run("zip-extract", { file: new File([outer], "layered.zip") });
  assert.equal(layer1.kind, "files");
  assert.match(await rejectText("zip-extract", { file: layer1.files[0].blob }), /refused.*ratio/);
});

test("an entry-count flood is refused at the cap", () => {
  // Synthetic declared sizes: the cap allows the 20,000th entry and refuses
  // the 20,001st.
  const legit = { name: "docs/x.txt", size: 10, compressedSize: 10, symlink: false };
  assert.equal(checkArchiveEntry(legit, 19_999, 100).ok, true);
  assert.deepEqual(checkArchiveEntry(legit, 20_000, 100), { ok: false, reason: "entry-count" });
});

// --- 2. zip-slip -----------------------------------------------------------

test("traversal entry names are refused by extraction", async () => {
  // TODO(lane-b): archives.ts is another lane's file; these document the cap.
  const cases = ["../evil.txt", "a/../../evil"];
  for (const name of cases) {
    const evil = zipSync({ [name]: strToU8("nope") });
    assert.match(await rejectText("zip-extract", { file: new File([evil], "evil.zip") }),
      /traversal/, name);
  }
  const drive = zipSync({ "C:\\evil.txt": strToU8("nope") });
  assert.match(await rejectText("zip-extract", { file: new File([drive], "drive.zip") }),
    /traversal/);
});

test("a backslash traversal name is flattened, never used as a path", async () => {
  // Browser extraction writes nothing to disk; the name only becomes a
  // download file name through safeFileName, so "..\\evil.txt" lands as
  // "evil.txt". Disk writes happen on the Rust side (zip crate), where the
  // cargo-audit zip advisories apply — see docs/THREAT_MODEL.md.
  const evil = zipSync({ "..\\evil.txt": strToU8("content") });
  const result = await run("zip-extract", { file: new File([evil], "bs.zip") });
  assert.equal(result.kind, "files");
  assert.deepEqual(result.files.map((item) => item.fileName), ["evil.txt"]);
  assert.equal(await result.files[0].blob.text(), "content");
});

// --- 3. malicious SVG ------------------------------------------------------

test("a hostile SVG comes out inert through the svg-clean tool", async () => {
  const dirty = [
    "<svg xmlns='http://www.w3.org/2000/svg' onload='alert(1)'>",
    "<SCRIPT>alert(2)</SCRIPT>",
    "<script type='text/ecmascript' src='https://evil.example/x.js'/>",
    "<rect width='10' OnClick =alert(3) onmouseover='alert(4)'/>",
    "<a xlink:href='&#106;avascript:alert(5)'>x</a>",
    "<a href='jav&#x09;ascript:alert(6)'>y</a>",
    "<foreignObject><body><img src=x onerror=alert(7)></body></foreignObject>",
    "<set attributeName='onmouseover' to='alert(8)'/>",
    "<animate attributeName='href' values='javascript:alert(9)'/>",
    "</svg>",
  ].join("\n");
  const result = await run("svg-clean", { text: dirty });
  assert.equal(result.kind, "text");
  const clean = result.text;
  for (const forbidden of [
    "<script", "onload", "OnClick", "onmouseover", "onerror", "javascript:",
    "foreignObject", "<set", "<animate", "alert(", "evil.example",
  ]) {
    assert.ok(!clean.toLowerCase().includes(forbidden.toLowerCase()), `must strip: ${forbidden}`);
  }
  assert.ok(clean.includes("<rect"), "shapes stay");
  assert.ok(clean.includes("</svg>"), "the document itself stays");
});

// --- 4. regex denial of service -------------------------------------------

test("match output is capped, not unbounded", () => {
  const text = Array.from({ length: 5_000 }, (_, i) => `abc${i}`).join("\n");
  const pattern = /abc/g;
  const result = listMatches(text, pattern);
  assert.equal(result.capped, true);
  assert.equal(result.matches.length, MATCH_LIMIT);
});

test("the regex tool deadline terminates a stuck worker within 2s", async () => {
  // The regex-tools suite already proves (a+)+$ termination at a 400ms
  // deadline; this pins the deadline the tool actually passes (2000ms) and
  // that termination stays within it on a real worker thread.
  const port = nodePort(
    "const {parentPort}=require('node:worker_threads');parentPort.on('message',()=>{/* hang */});");
  const started = Date.now();
  await assert.rejects(askWorker(port, { pattern: "(a+)+$", flags: "", text: "a".repeat(30_000) }, 2_000),
    (error) => error.name === "DeadlineError");
  const elapsed = Date.now() - started;
  assert.ok(elapsed < 3_000, `termination took ${elapsed}ms, past the limit`);
  assert.equal(port.terminated, true, "the port must be terminated, not left running");
  await port.terminate();
  // The tool-side ceiling: a caller cannot request more than MAX_LIMIT_MS.
  assert.equal(startDeadline(MAX_LIMIT_MS * 100), Date.now() + MAX_LIMIT_MS);
});

function nodePort(source) {
  const worker = new NodeWorker(source, { eval: true });
  const port = {
    terminated: false,
    postMessage(message) { worker.postMessage(message); },
    terminate() { this.terminated = true; return worker.terminate(); },
    onmessage: null,
    onmessageerror: null,
    onerror: null,
  };
  worker.on("message", (data) => port.onmessage?.({ data }));
  worker.on("error", (error) => port.onerror?.({ message: error.message }));
  worker.on("messageerror", () => port.onmessageerror?.({}));
  return port;
}

// --- 5. prototype pollution ------------------------------------------------

test("mergePlain refuses __proto__, constructor and prototype at any depth", () => {
  const hostile = JSON.parse(
    '{"__proto__":{"x":1},"constructor":{"prototype":{"y":2}},"nested":{"__proto__":{"z":3},"deep":{"constructor":{"prototype":{"w":4}}}}}',
  );
  const merged = mergePlain({}, hostile);
  assert.equal(merged.x, undefined);
  assert.equal(merged.y, undefined);
  assert.equal(merged.z, undefined);
  assert.equal(merged.w, undefined);
  assert.equal(Object.prototype.x, undefined, "Object.prototype stays clean");
  assert.equal(Object.prototype.y, undefined, "Object.prototype stays clean");
  assert.equal(Object.prototype.z, undefined, "Object.prototype stays clean");
  assert.equal(Object.prototype.w, undefined, "Object.prototype stays clean");
  assert.equal(({}).x, undefined);
  assert.ok(!Object.keys(merged).includes("__proto__"));
  assert.ok(!Object.keys(merged).includes("constructor"));
  assert.deepEqual(merged.nested.deep, {}, "constructor-only subobjects merge to empty");
});

test("a hostile JSON document parses and merges without polluting", () => {
  const parsed = jsonSafeParse('{"data":{"__proto__":{"polluted":true}}}');
  assert.equal(Object.prototype.polluted, undefined);
  const merged = mergePlain({}, parsed);
  assert.equal(Object.prototype.polluted, undefined);
  assert.deepEqual(merged.data, {}, "a __proto__-only payload merges to an empty object");
  assert.equal(JSON.stringify({}), "{}");
});

// --- 6. PDF with embedded JavaScript ---------------------------------------

/** Hand-built minimal PDF: one page, plus an OpenAction JavaScript action. */
function makePdfWithJavaScript() {
  const objects = [
    "<</Type/Catalog/Pages 2 0 R/OpenAction 4 0 R>>",
    "<</Type/Pages/Kids[3 0 R]/Count 1>>",
    "<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]/Contents 5 0 R>>",
    "<</Type/Action/S/JavaScript/JS (app.alert\\(\"pwned\"\\))>>",
    "<</Length 30>>\nstream\nBT /F1 12 Tf (hi) Tj ET\nendstream",
  ];
  let body = "%PDF-1.4\n";
  const offsets = [];
  objects.forEach((object, index) => {
    offsets.push(body.length);
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xrefStart = body.length;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) xref += `${String(offset).padStart(10, "0")} 00000 n \n`;
  body += `${xref}trailer\n<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${xrefStart}\n%%EOF\n`;
  return new TextEncoder().encode(body);
}

test("a PDF with an OpenAction JavaScript payload parses to its text layer only", async () => {
  const pdf = makePdfWithJavaScript();
  assert.equal(String.fromCharCode(...pdf.slice(0, 5)), "%PDF-");
  const result = await run("pdf-text", { file: new File([pdf], "hostile.pdf") });
  assert.equal(result.kind, "text");
  // The parser never executes document JavaScript: the payload is inert
  // metadata and must not surface in the extracted text either.
  assert.ok(!result.text.includes("pwned"), "the JS payload must not leak into text");
  assert.ok(result.text.includes("hi"), "the normal text layer still extracts");
  // No assertion here can prove non-execution inside pdfjs; the mitigation is
  // by construction — pdf.js has no script engine and the project only calls
  // getDocument/getPage/getTextContent (src/tools/pdf.ts). See
  // docs/THREAT_MODEL.md; browser behaviour is additionally behind the CSP.
});

// --- 7. oversized files ----------------------------------------------------

test("a 2 GiB dropped file is refused at the cap before any byte is read", async () => {
  const { assembleFromChunks } = await import("../../src/lib/drops.ts");
  let reads = 0;
  const readChunk = async () => { reads += 1; return new Uint8Array(0); };
  const size = 2 * 1024 * 1024 * 1024; // what a browser Blob reports; no bytes exist
  await assert.rejects(
    assembleFromChunks(size, readChunk),
    /Browser tools read at most.*desktop/,
  );
  assert.equal(reads, 0, "the cap must fire before the first chunk read");
});

test("the streaming hash path handles a 5 MB buffer in bounded chunks", async () => {
  // Deterministic pseudo-random 5 MB: hash-file reads it in 4 MiB slices, so
  // the hasher sees more than one update. Compared against a one-shot digest.
  const buffer = new Uint8Array(5 * 1024 * 1024);
  let seed = 0x12345678;
  for (let index = 0; index < buffer.length; index += 1) {
    seed = (seed * 1103515245 + 12345) >>> 0;
    buffer[index] = seed & 0xff;
  }
  const result = await run("hash-file", {
    file: new File([buffer], "big.bin", { type: "application/octet-stream" }),
    hash: "sha256",
  });
  const oneShot = await crypto.subtle.digest("SHA-256", buffer);
  const expected = [...new Uint8Array(oneShot)].map((b) => b.toString(16).padStart(2, "0")).join("");
  assert.equal(result.text.trim().split("\n")[0], expected, "chunked hash equals one-shot hash");
  // The 2 GB-in-a-browser-tab case cannot exist in node: it is covered by the
  // design (64 MiB drop-read cap above, 4 MiB hash slices, no whole-file
  // arrayBuffer) and is a MANUAL check — see docs/THREAT_MODEL.md.
});
