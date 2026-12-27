// Tests for the parity-wave tools (lane-4). Fixtures are built in plain code
// so the suite stays self-contained and node-runnable.
import test from "node:test";
import assert from "node:assert/strict";

import { findTool } from "../../src/tools/registry.ts";
import { readExif } from "../../src/lib/exif.ts";
import { parseMarkdownTable } from "../../src/lib/tables.ts";
import { parseHtmlTable } from "../../src/lib/tables.ts";

const context = { signal: new AbortController().signal, progress: () => {}, lang: "en" };
const run = async (id, values) => await findTool(id).run(values, context);
const outText = async (id, values) => {
  const out = await run(id, values);
  return out.kind === "text" ? out.text : null;
};
const failure = async (id, values) => {
  try {
    await run(id, values);
    return null;
  } catch (error) {
    return error.text ? error.text.en : error.message;
  }
};

// ---- EXIF JPEG fixture -----------------------------------------------------

/** Build a minimal JPEG with an APP1 EXIF segment, little-endian TIFF. */
function buildExifJpeg({ withGps = true } = {}) {
  const bytes = [];
  const put = (...xs) => bytes.push(...xs);
  const u16 = (v) => put(v & 255, (v >> 8) & 255);
  const u32 = (v) => put(v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255);
  const entry = (tag, type, count, valueOffset) => { u16(tag); u16(type); u32(count); u32(valueOffset); };
  const rational = (num, den) => { u32(num); u32(den); };
  let poolWritten = 0; // bytes of the value pool written so far
  const asciiFixed = (s, size) => {
    const fieldStart = poolWritten;
    for (const ch of s) put(ch.charCodeAt(0));
    put(0);
    poolWritten += s.length + 1;
    while (poolWritten - fieldStart < size) { put(0); poolWritten += 1; }
  };

  const ifd0Entries = withGps ? 5 : 4;
  const poolStart = 8 + 2 + ifd0Entries * 12 + 4;
  const oMake = poolStart;
  const oModel = oMake + 8;
  const oDateTime = oModel + 6;
  const oExposure = oDateTime + 20;
  const oFNumber = oExposure + 8;
  const oFocal = oFNumber + 8;
  const oDto = oFocal + 8;
  const oGpsLat = oDto + 20;
  const oGpsLon = oGpsLat + 24;
  const exifIfdOffset = withGps ? oGpsLon + 24 : oDto + 20;
  const exifIfdSize = 2 + 5 * 12 + 4;
  const gpsIfdOffset = exifIfdOffset + exifIfdSize;

  let start = 0; // start tracks the pool beginning for asciiFixed padding
  // TIFF header
  put(0x49, 0x49); u16(42); u32(8);
  // IFD0
  u16(ifd0Entries);
  entry(0x010f, 2, 8, oMake);
  entry(0x0110, 2, 6, oModel);
  entry(0x0132, 2, 20, oDateTime);
  entry(0x8769, 4, 1, exifIfdOffset);
  if (withGps) entry(0x8825, 4, 1, gpsIfdOffset);
  u32(0);
  start = bytes.length;
  poolWritten = 0;
  // Value pool (sequential, offsets above)
  asciiFixed("OmniCam", 8);
  asciiFixed("OC-1", 6);
  asciiFixed("2026:01:15 10:30:00", 20);
  rational(1, 125);
  rational(28, 10);
  rational(50, 1);
  asciiFixed("2026:01:15 10:30:00", 20);
  if (withGps) {
    rational(48, 1); rational(5216, 100); rational(0, 1);
    rational(2, 1); rational(2945, 100); rational(0, 1);
  }
  // Exif sub-IFD
  u16(5);
  entry(0x829a, 5, 1, oExposure);
  entry(0x829d, 5, 1, oFNumber);
  entry(0x8827, 3, 1, 200);
  entry(0x9003, 2, 20, oDto);
  entry(0x920a, 5, 1, oFocal);
  u32(0);
  if (withGps) {
    u16(4);
    entry(0x0001, 1, 1, 0x4e); // "N" inline byte
    entry(0x0002, 5, 3, oGpsLat);
    entry(0x0003, 1, 1, 0x45); // "E"
    entry(0x0004, 5, 3, oGpsLon);
    u32(0);
  }
  const tiff = Uint8Array.from(bytes);
  // JPEG wrap: SOI + APP1("Exif\0\0" + TIFF) + EOI
  const jpeg = [0xff, 0xd8, 0xff, 0xe1,
    ((6 + tiff.length + 2) >> 8) & 255, (6 + tiff.length + 2) & 255,
    ...[0x45, 0x78, 0x69, 0x66, 0, 0], ...tiff, 0xff, 0xd9];
  return Uint8Array.from(jpeg);
}

test("readExif parses camera, date, exposure, ISO and GPS from a JPEG", () => {
  const exif = readExif(buildExifJpeg());
  assert.equal(exif.make, "OmniCam");
  assert.equal(exif.model, "OC-1");
  assert.equal(exif.dateTime, "2026:01:15 10:30:00");
  assert.equal(exif.exposure, "1/125 s");
  assert.equal(exif.fNumber, 2.8);
  assert.equal(exif.iso, 200);
  assert.equal(exif.focalLength, 50);
  assert.equal(exif.dateTimeOriginal, "2026:01:15 10:30:00");
  assert.ok(exif.gps);
  assert.ok(Math.abs(exif.gps.latitude - 48.8693) < 0.001, "latitude = deg + min/60");
  assert.ok(Math.abs(exif.gps.longitude - 2.4908) < 0.001, "longitude");
  assert.equal(exif.gps.latRef, "N");
  assert.equal(exif.gps.lonRef, "E");
});

test("readExif reports a JPEG without EXIF and refuses other files", () => {
  assert.equal(readExif(new Uint8Array([0xff, 0xd8, 0xff, 0xd9])), null);
  assert.throws(() => readExif(new Uint8Array([0x89, 0x50, 0x4e, 0x47])), /Not a JPEG/);
});

test("exif-view prints a readable report with a GPS line", async () => {
  const file = new File([buildExifJpeg()], "photo.jpg", { type: "image/jpeg" });
  const text = await outText("exif-view", { file });
  assert.match(text, /Camera: OmniCam OC-1/);
  assert.match(text, /Exposure: 1\/125 s at f\/2\.8/);
  assert.match(text, /ISO: 200/);
  assert.match(text, /GPS: 48\.8693 N, 2\.4908 E/);
  // Without the GPS IFD no GPS line appears.
  const plain = await outText("exif-view", {
    file: new File([buildExifJpeg({ withGps: false })], "p.jpg", { type: "image/jpeg" }),
  });
  assert.doesNotMatch(plain, /GPS:/);
  assert.match(plain, /Camera: OmniCam OC-1/);
  await assert.rejects(run("exif-view", { file: null }), /Choose/);
  await assert.rejects(
    run("exif-view", { file: new File([new Uint8Array([1, 2, 3])], "x.jpg") }),
    /Not a JPEG/,
  );
  await assert.rejects(
    run("exif-view", { file: new File([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], "bare.jpg") }),
    /No EXIF metadata/,
  );
});

// ---- exif-strip ------------------------------------------------------------

test("exif-strip names the browser it needs instead of pretending", async () => {
  // In node there is no createImageBitmap, so the tool must fail honestly.
  const file = new File([buildExifJpeg()], "photo.jpg", { type: "image/jpeg" });
  const error = await failure("exif-strip", { file });
  assert.match(error ?? "", /browser|decode/i);
  await assert.rejects(run("exif-strip", { file: null }), /Choose/);
});

// ---- md-table --------------------------------------------------------------

test("parseMarkdownTable reads pipes, escapes and ragged rows", () => {
  const table = parseMarkdownTable("| Name | Age |\n| --- | ---: |\n| Ada | 36 |\n| Grace | 45 |");
  assert.deepEqual(table.header, ["Name", "Age"]);
  assert.deepEqual(table.rows, [["Ada", "36"], ["Grace", "45"]]);
  const escaped = parseMarkdownTable("a | b\n--- | ---\n\\| pipe | x");
  assert.deepEqual(escaped.header, ["a", "b"]);
  assert.deepEqual(escaped.rows, [["| pipe", "x"]]);
  assert.throws(() => parseMarkdownTable("no table here"), /table/);
});

test("md-table converts a markdown table to CSV with a chosen delimiter", async () => {
  const md = "| Name | Age |\n| --- | --- |\n| Ada | 36 |\n| Grace | 45 |";
  assert.equal(await outText("md-table", { text: md }), "Name,Age\nAda,36\nGrace,45\n");
  assert.equal(
    await outText("md-table", { text: md, delimiter: ";" }),
    "Name;Age\nAda;36\nGrace;45\n",
  );
  const quoted = "| Note |\n| --- |\n| has, comma |";
  assert.equal(await outText("md-table", { text: quoted }), 'Note\n"has, comma"\n');
  await assert.rejects(run("md-table", { text: "plain text" }), /table/);
});

// ---- table-csv -------------------------------------------------------------

test("parseHtmlTable reads cells, drops tags and decodes entities", () => {
  const table = parseHtmlTable("<table><tr><th>Name</th><th>Age</th></tr>" +
    '<tr><td>Ada &amp; Ben</td><td>3<b>6</b></td></tr></table>');
  assert.deepEqual(table, [["Name", "Age"], ["Ada & Ben", "36"]]);
  const multiple = parseHtmlTable('<div><table><tr><td>a</td></tr></table><table><tr><td>b</td></tr></table>');
  assert.deepEqual(multiple, [["a"]]);
  assert.throws(() => parseHtmlTable("<p>no table</p>"), /table/);
});

test("table-csv converts an HTML table to CSV", async () => {
  const html = "<table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2,5</td></tr></table>";
  assert.equal(await outText("table-csv", { text: html }), 'A,B\n1,"2,5"\n');
  assert.equal(await outText("table-csv", { text: html, delimiter: "\t" }), "A\tB\n1\t2,5\n");
  await assert.rejects(run("table-csv", { text: "<div>nothing</div>" }), /table/);
});

// ---- csv-analyze -----------------------------------------------------------

test("csv-analyze infers column types and counts", async () => {
  const csv = "name,age,ok\nAda,36,true\nGrace,45,false\nBob,,true";
  const text = await outText("csv-analyze", { text: csv });
  assert.match(text, /3 columns, 3 rows/);
  assert.match(text, /name — string, missing 0, unique 3/);
  assert.match(text, /age — number, missing 1, unique 2, min 36, max 45, mean 40\.5/);
  assert.match(text, /ok — boolean, missing 0, unique 2/);
  await assert.rejects(run("csv-analyze", { text: "   " }), /empty/i);
});

// ---- Batch B ---------------------------------------------------------------

test("url-parse splits every part and tabulates query parameters", async () => {
  const url = "https://user:pw@example.com:8443/a/b?x=1&y=a%20b#frag";
  const text = await outText("url-parse", { text: url });
  assert.match(text, /protocol: https:/);
  assert.match(text, /host: example\.com:8443/);
  assert.match(text, /path: \/a\/b/);
  assert.match(text, /hash: #frag/);
  assert.match(text, /x = 1/);
  assert.match(text, /y = a b/);
  assert.match(String(await failure("url-parse", { text: "not a url" })), /not a valid URL/i);
});

test("query-json walks dot, bracket, wildcard and filter paths", async () => {
  const doc = '{"items":[{"name":"a","price":5},{"name":"b","price":15}],"n":2}';
  const pick = async (path) => JSON.parse(await outText("query-json", { text: doc, path }));
  assert.deepEqual(await pick("$.n"), [2]);
  assert.deepEqual(await pick("items[0].name"), ["a"]);
  assert.deepEqual(await pick("$['items'][*].name"), ["a", "b"]);
  assert.deepEqual(await pick("$.items[?(@.price>10)].name"), ["b"]);
  assert.deepEqual(await pick("$.items[?(@.price>=15)].price"), [15]);
  assert.deepEqual(await pick("$.missing[*]"), []);
  await assert.rejects(
    run("query-json", { text: doc, path: "$..name" }),
    /not supported/i,
  );
  await assert.rejects(run("query-json", { text: "{nope", path: "$.n" }), /valid JSON/);
  await assert.rejects(run("query-json", { text: doc, path: "items[?(@.x" }), /path/i);
});

test("headers-parse builds an object and curl lines, folding continuations", async () => {
  const block = "Content-Type: text/html; charset=utf-8\nSet-Cookie: a=1;\n  Path=/\nBad Line No Colon";
  assert.match(String(await failure("headers-parse", { text: block, mode: "object" })), /Bad Line No Colon/);
  const good = "Content-Type: text/html\nSet-Cookie: a=1;\n  Path=/";
  const object = await outText("headers-parse", { text: good, mode: "object" });
  assert.deepEqual(JSON.parse(object), { "Content-Type": "text/html", "Set-Cookie": "a=1; Path=/" });
  const curl = await outText("headers-parse", { text: good, mode: "curl" });
  assert.match(curl, /-H 'Content-Type: text\/html'/);
  assert.match(curl, /-H 'Set-Cookie: a=1; Path=\/'/);
});

test("string-escape escapes and unescapes the five flavours", async () => {
  const cases = [
    ["json", 'quote " backslash \\ newline \n', '"quote \\" backslash \\\\ newline \\n"'],
    ["html", "a<b> & \"c\"", "a&lt;b&gt; &amp; &quot;c&quot;"],
    ["url", "a b&c=d", "a%20b%26c%3Dd"],
    ["regex", "a.b*c", "a\\.b\\*c"],
    ["sql", "O'Brien", "'O''Brien'"],
  ];
  for (const [mode, plain, escaped] of cases) {
    assert.equal(await outText("string-escape", { text: plain, mode, direction: "escape" }), escaped, mode);
    assert.equal(await outText("string-escape", { text: escaped, mode, direction: "unescape" }), plain, mode);
  }
  await assert.rejects(run("string-escape", { text: "x", mode: "json", direction: "unescape" }), /valid/i);
});

test("hex-view dumps offsets, hex pairs and an ASCII gutter", async () => {
  const bytes = Uint8Array.from([0x48, 0x69, 0x00, 0x7f, 0x1f, 0x2c, 0x3e, 0x4b,
    0x5a, 0x69, 0x78, 0x87, 0x96, 0xa5, 0xb4, 0xc3, 0x21]);
  const out = await run("hex-view", { file: new File([bytes], "blob.bin") });
  assert.equal(out.kind, "text");
  assert.match(out.text, /^00000000 /);
  assert.match(out.text, /48 69 00 7f/);
  assert.match(out.text, /Hi\./); // printable run in the gutter
  assert.match(out.text, /\./);   // unprintables become dots
  assert.match(out.text, /00000010/); // the 17th byte starts a second line
  const trimmed = await run("hex-view", { file: new File([bytes], "blob.bin"), limit: 8 });
  assert.ok(!trimmed.text.includes("00000011"), "limit trims the dump");
  await assert.rejects(run("hex-view", { file: null }), /Choose/);
});

// ---- Batch C ---------------------------------------------------------------

test("file-detect identifies uploads and pasted hex headers", async () => {
  const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
  const text = await outText("file-detect", { file: new File([png], "mystery.bin") });
  assert.match(text, /png/i);
  assert.match(text, /image\/png/);
  const hex = await outText("file-detect", { hex: "25 50 44 46 2d 31 2e 34" });
  assert.match(hex, /pdf/i);
  const zip = await outText("file-detect", { hex: "504b0304" });
  assert.match(zip, /zip/i);
  const unknown = await outText("file-detect", { hex: "00 01 02" });
  assert.match(unknown, /unknown|no match/i);
  await assert.rejects(run("file-detect", {}), /(Choose|paste)/i);
});

test("subnet calculates network, broadcast, mask, wildcard, hosts and class", async () => {
  const text = await outText("subnet", { text: "192.168.1.130/26" });
  assert.match(text, /network: 192\.168\.1\.128/);
  assert.match(text, /broadcast: 192\.168\.1\.191/);
  assert.match(text, /mask: 255\.255\.255\.192/);
  assert.match(text, /wildcard: 0\.0\.0\.63/);
  assert.match(text, /first host: 192\.168\.1\.129/);
  assert.match(text, /last host: 192\.168\.1\.190/);
  assert.match(text, /62 (usable|host)/);
  assert.match(text, /class: C/i);
  assert.match(text, /private/i);
  const host = await outText("subnet", { text: "8.8.8.8" });
  assert.match(host, /\/32/);
  assert.match(host, /public/i);
  assert.match(String(await failure("subnet", { text: "300.1.1.1/24" })), /valid/i);
  assert.match(String(await failure("subnet", { text: "10.0.0.0/33" })), /prefix/i);
});

test("number-words spells numbers in English and Hindi with both groupings", async () => {
  assert.equal(await outText("number-words", { value: "1234567", lang: "en", grouping: "international" }),
    "one million, two hundred thirty-four thousand, five hundred sixty-seven");
  assert.equal(await outText("number-words", { value: "1234567", lang: "en", grouping: "indian" }),
    "twelve lakh, thirty-four thousand, five hundred sixty-seven");
  assert.equal(await outText("number-words", { value: "1234567", lang: "hi", grouping: "indian" }),
    "बारह लाख, चौंतीस हज़ार, पाँच सौ सड़सठ");
  assert.equal(await outText("number-words", { value: "21", lang: "hi", grouping: "international" }), "इक्कीस");
  assert.equal(await outText("number-words", { value: "0", lang: "en", grouping: "international" }), "zero");
  assert.equal(await outText("number-words", { value: "100", lang: "en", grouping: "international" }), "one hundred");
  assert.equal(await outText("number-words", { value: "-45", lang: "en", grouping: "international" }), "minus forty-five");
  assert.equal(await outText("number-words", { value: "1000000000", lang: "en", grouping: "indian" }), "one arab");
  assert.equal(await outText("number-words", { value: "100000000000", lang: "en", grouping: "indian" }), "one kharab");
  assert.match(String(await failure("number-words", { value: "12.5" })), /whole number/i);
  assert.match(String(await failure("number-words", { value: "abc" })), /whole number/i);
});

test("roman numerals convert both ways and stay in range", async () => {
  assert.equal(await outText("roman", { text: "2026" }), "MMXXVI");
  assert.equal(await outText("roman", { text: "3999" }), "MMMCMXCIX");
  assert.equal(await outText("roman", { text: "mmxxvi" }), "2026");
  assert.equal(await outText("roman", { text: "MCMXCIV" }), "1994");
  assert.equal(await outText("roman", { text: "19" }), "XIX");
  assert.match(String(await failure("roman", { text: "4000" })), /1 to 3999/i);
  assert.match(String(await failure("roman", { text: "IIII" })), /not a valid/i);
  assert.match(String(await failure("roman", { text: "hello" })), /number or a Roman/i);
});

test("chmod converts octal and symbolic modes both ways", async () => {
  assert.equal(await outText("chmod", { text: "755" }), "rwxr-xr-x (755)\nu=rwx,go=rx");
  assert.equal(await outText("chmod", { text: "640" }), "rw-r----- (640)\nu=rw,g=r,o=");
  assert.equal(await outText("chmod", { text: "rwxr-x---" }), "rwxr-x--- (750)\nu=rwx,g=rx,o=");
  assert.equal(await outText("chmod", { text: "1777" }), "rwxrwxrwt (1777)\nu=rwx,go=rwx,+t");
  assert.equal(await outText("chmod", { text: "4755" }), "rwsr-xr-x (4755)\nu=rwx,go=rx,+s");
  assert.match(String(await failure("chmod", { text: "999" })), /digit/i);
  assert.match(String(await failure("chmod", { text: "rwx" })), /rwx|9 characters|not a valid/i);
  assert.match(String(await failure("chmod", { text: "rwxrwxrwz" })), /not a valid/i);
});

// ---- Batch D ---------------------------------------------------------------

test("calc evaluates arithmetic without eval and reports its errors", async () => {
  assert.equal(await outText("calc", { text: "2+3*4" }), "= 14");
  assert.equal(await outText("calc", { text: "(2+3)*4" }), "= 20");
  assert.equal(await outText("calc", { text: "2^10" }), "= 1024");
  assert.equal(await outText("calc", { text: "10 % 3" }), "= 1");
  assert.equal(await outText("calc", { text: "-5 + 2" }), "= -3");
  assert.equal(await outText("calc", { text: "7/2" }), "= 3.5");
  assert.match(String(await failure("calc", { text: "1/0" })), /zero/i);
  assert.match(String(await failure("calc", { text: "2+" })), /Incomplete/i);
  assert.match(String(await failure("calc", { text: "alert(1)" })), /not part|arithmetic/i);
});

test("random makes uuids, integers, picks and passwords", async () => {
  const uuids = (await outText("random", { mode: "uuid", count: 3 })).trim().split("\n");
  assert.equal(uuids.length, 3);
  for (const line of uuids) assert.match(line, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  const ints = (await outText("random", { mode: "integers", count: 5, min: 1, max: 6 })).trim().split("\n").map(Number);
  assert.equal(ints.length, 5);
  for (const value of ints) assert.ok(value >= 1 && value <= 6, "in range");
  const picked = await outText("random", { mode: "pick", items: "alpha\nbeta\ngamma", count: 2 });
  assert.equal(picked.trim().split("\n").length, 2);
  const password = await outText("random", { mode: "password", count: 1, length: 20 });
  assert.ok(password.trim().length >= 20, "password length");
  assert.match(String(await failure("random", { mode: "pick", items: "  ", count: 1 })), /item/i);
  assert.match(String(await failure("random", { mode: "integers", min: 5, max: 5, count: 1 })), /range/i);
});

test("token-estimate reports a labelled chars/4 estimate with a word count", async () => {
  const text = await outText("token-estimate", { text: "one two three four five six seven eight" });
  assert.match(text, /estimate/i);
  assert.match(text, /words: 8/);
  assert.match(text, /~10 tokens/);
});

test("image-base64 encodes files to data URLs and decodes them back", async () => {
  const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const encoded = await outText("image-base64", {
    file: new File([png], "dot.png", { type: "image/png" }),
  });
  assert.match(encoded, /^data:image\/png;base64,/);
  const decoded = await run("image-base64", {
    data: encoded.trim(), direction: "decode",
  });
  assert.equal(decoded.kind, "file");
  assert.equal(decoded.fileName, "decoded.png");
  assert.deepEqual(new Uint8Array(await decoded.blob.arrayBuffer()), png);
  await assert.rejects(run("image-base64", { direction: "encode", file: null }), /Choose/);
  await assert.rejects(run("image-base64", { direction: "decode", data: "not a data url" }), /data/i);
});

test("json-view builds a sanitized collapsible tree with a depth cap", async () => {
  const deep = { a: { b: { c: { d: { e: { f: { g: { h: { i: 1 } } } } } } } } };
  const out = await run("json-view", { text: JSON.stringify(deep) });
  assert.equal(out.kind, "html");
  assert.match(out.html, /<details/);
  assert.match(out.html, /<summary>&quot;a&quot;<\/summary>/);
  assert.match(out.html, /depth limit/i);
  const hostile = await run("json-view", { text: '{"x":"<script>alert(1)</script>"}' });
  assert.doesNotMatch(hostile.html, /<script>/);
  assert.match(hostile.html, /&lt;script&gt;/);
  await assert.rejects(run("json-view", { text: "{nope" }), /valid JSON/);
});

async function makePlainPdf() {
  const { PDFDocument, StandardFonts } = await import("pdf-lib");
  const doc = await PDFDocument.create();
  const page = doc.addPage([300, 400]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText("plain page", { x: 20, y: 380, size: 12, font });
  return doc.save();
}


// ---- Batch E ---------------------------------------------------------------

test("badge renders a shields-style SVG with escaped text", async () => {
  const out = await run("badge", { label: "build", value: "passing", color: "brightgreen" });
  assert.equal(out.kind, "text");
  assert.match(out.text, /^<svg /);
  assert.match(out.text, />build</);
  assert.match(out.text, />passing</);
  assert.match(out.text, /#4c1/);
  const hostile = await run("badge", { label: "<script>", value: "x&y" });
  assert.doesNotMatch(hostile.text, /<script>/);
  assert.match(hostile.text, /&lt;script&gt;/);
  assert.match(String(await failure("badge", { label: "", value: "" })), /label/i);
});

test("meta-tags emits title, description, Open Graph and Twitter tags", async () => {
  const html = await outText("meta-tags", {
    title: "My Page", description: "A local-first toolbox", url: "https://example.com/p",
    image: "https://example.com/cover.png", siteName: "OmniConvert",
  });
  assert.match(html, /<title>My Page<\/title>/);
  assert.match(html, /<meta name="description" content="A local-first toolbox">/);
  assert.match(html, /<meta property="og:title" content="My Page">/);
  assert.match(html, /<meta property="og:url" content="https:\/\/example.com\/p">/);
  assert.match(html, /<meta name="twitter:card" content="summary_large_image">/);
  const hostile = await outText("meta-tags", { title: 'x" onload="alert(1)', description: "d" });
  assert.doesNotMatch(hostile, /onload="alert/);
  assert.match(String(await failure("meta-tags", { title: "", description: "" })), /title/i);
});

test("licence-picker produces the four licence texts with holder and year", async () => {
  const mit = await outText("licence-picker", { licence: "MIT", year: "2026", holder: "Ada Lovelace" });
  assert.match(mit, /Permission is hereby granted/);
  assert.match(mit, /Copyright \(c\) 2026 Ada Lovelace/);
  const apache = await outText("licence-picker", { licence: "Apache-2.0", year: "2026", holder: "Ada" });
  assert.match(apache, /Apache License/);
  assert.match(apache, /Version 2\.0, January 2004/);
  const bsd = await outText("licence-picker", { licence: "BSD-3-Clause", holder: "Ada" });
  assert.match(bsd, /Redistributions of source code/);
  assert.match(bsd, /Neither the name/);
  const isc = await outText("licence-picker", { licence: "ISC", holder: "Ada" });
  assert.match(isc, /Permission to use, copy, modify/);
  assert.match(String(await failure("licence-picker", { licence: "WTFPL" })), /MIT|Apache|BSD|ISC/i);
});

test("git-explain explains commands, warns on force, and reads diffs", async () => {
  const push = await outText("git-explain", { text: "git push --force origin main" });
  assert.match(push, /upload/i);
  assert.match(push, /[Ff]orce.*overwrit|overwrit/i);
  const commit = await outText("git-explain", { text: "git commit -m \"add egress check\"" });
  assert.match(commit, /commit/i);
  assert.match(commit, /add egress check/);
  const unknown = await outText("git-explain", { text: "git frobnicate --now" });
  assert.match(unknown, /not (recognized|in the supported list)|could not/i);
  const diff = await outText("git-explain", { text: "diff --git a/x.ts b/x.ts\n+++ b/x.ts\n@@ -1,2 +1,3 @@\n old line\n+new line" });
  assert.match(diff, /added/i);
  assert.match(diff, /new line/);
  await assert.rejects(run("git-explain", { text: "   " }), /command|diff/i);
});

test("pdf-flatten bakes form fields into static text", async () => {
  const { PDFDocument, StandardFonts } = await import("pdf-lib");
  const doc = await PDFDocument.create();
  const page = doc.addPage([200, 200]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText("form:", { x: 20, y: 150, size: 12, font });
  const field = doc.getForm().createTextField("name");
  field.setText("Ada");
  field.addToPage(page);
  const file = new File([await doc.save()], "form.pdf", { type: "application/pdf" });
  const out = await run("pdf-flatten", { file });
  const flat = await PDFDocument.load(new Uint8Array(await out.blob.arrayBuffer()));
  assert.equal(flat.getForm().getFields().length, 0, "no fields left");
  await assert.rejects(run("pdf-flatten", { file: null }), /Choose/);
  const noForm = new File([await makePlainPdf()], "plain.pdf", { type: "application/pdf" });
  await assert.rejects(run("pdf-flatten", { file: noForm }), /no form fields/i);
});

test("text-pdf lays text onto real PDF pages", async () => {
  const lines = Array.from({ length: 80 }, (_, index) => `Line ${index + 1} of the story.`).join("\n");
  const out = await run("text-pdf", { text: lines });
  assert.equal(out.fileName, "text.pdf");
  const { PDFDocument } = await import("pdf-lib");
  const doc = await PDFDocument.load(new Uint8Array(await out.blob.arrayBuffer()));
  assert.ok(doc.getPageCount() >= 2, "80 lines need more than one page");
  const short = await run("text-pdf", { text: "Hello OmniConvert" });
  const one = await PDFDocument.load(new Uint8Array(await short.blob.arrayBuffer()));
  assert.equal(one.getPageCount(), 1);
  await assert.rejects(run("text-pdf", { text: "   " }), /text/i);
});

test("pdf-annotate appends a notes page with the wrapped text", async () => {
  const file = new File([await makePlainPdf()], "doc.pdf", { type: "application/pdf" });
  const out = await run("pdf-annotate", { file, notes: "Reviewed on 2026-12-17.\nSecond line of the note." });
  const { PDFDocument } = await import("pdf-lib");
  const doc = await PDFDocument.load(new Uint8Array(await out.blob.arrayBuffer()));
  assert.equal(doc.getPageCount(), 2, "one page added");
  await assert.rejects(run("pdf-annotate", { file, notes: "  " }), /note/i);
  await assert.rejects(run("pdf-annotate", { file: null, notes: "x" }), /Choose/);
});
