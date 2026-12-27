// Tests for the ZIP batch: round trip plus the bomb and traversal refusals.
import test from "node:test";
import assert from "node:assert/strict";
import { zipSync, strToU8 } from "fflate";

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

test("zip-create and zip-extract round-trip file contents and names", async () => {
  const files = [
    new File([new TextEncoder().encode("hello zip")], "hello.txt", { type: "text/plain" }),
    new File([new Uint8Array([1, 2, 3, 4, 5])], "data.bin", { type: "application/octet-stream" }),
  ];
  const archive = await run("zip-create", { file: files, level: 6 });
  assert.equal(archive.kind, "file");
  assert.equal(archive.fileName, "archive.zip");
  const extracted = await run("zip-extract", { file: archive.blob });
  assert.equal(extracted.kind, "files");
  const byName = new Map(extracted.files.map((item) => [item.fileName, item.blob]));
  assert.equal(await byName.get("hello.txt").text(), "hello zip");
  assert.deepEqual(new Uint8Array(await byName.get("data.bin").arrayBuffer()), new Uint8Array([1, 2, 3, 4, 5]));
});

test("duplicate names in one drop are suffixed, not lost", async () => {
  const files = [
    new File([new TextEncoder().encode("one")], "same.txt", { type: "text/plain" }),
    new File([new TextEncoder().encode("two")], "same.txt", { type: "text/plain" }),
  ];
  const archive = await run("zip-create", { file: files, level: 6 });
  const extracted = await run("zip-extract", { file: archive.blob });
  assert.equal(extracted.files.length, 2);
  const names = extracted.files.map((item) => item.fileName).sort();
  assert.deepEqual(names, ["same.txt", "same.txt.2"]);
});

test("extraction refuses bombs, traversal and junk", async () => {
  // 4 MiB of zeros at level 9 is far beyond the 200:1 ratio cap.
  const bomb = zipSync({ "zeros.bin": [new Uint8Array(4 * 1024 * 1024), { level: 9 }] });
  assert.match(await rejectText("zip-extract", { file: new File([bomb], "bomb.zip") }), /refused/);
  const escape = zipSync({ "../evil.txt": strToU8("nope") });
  assert.match(await rejectText("zip-extract", { file: new File([escape], "evil.zip") }), /traversal/);
  const junk = new File([new Uint8Array([9, 9, 9, 9])], "junk.zip");
  assert.match(await rejectText("zip-extract", { file: junk }), /not readable as a ZIP/);
  await assert.rejects(run("zip-extract", { file: null }), /Choose a ZIP/);
  const empty = zipSync({ "only-a-folder/": strToU8("") });
  assert.match(await rejectText("zip-extract", { file: new File([empty], "empty.zip") }), /holds no files/);
});

test("zip-create refuses to run without files", async () => {
  await assert.rejects(run("zip-create", { file: [], level: 6 }), /at least one file/);
});


test('epub-convert extracts chapter text and refuses junk', async () => {
  // Build a minimal EPUB: a ZIP with an XHTML chapter.
  const epub = zipSync({ 'OEBPS/ch1.xhtml': strToU8('<html><body><p>Hello &amp; welcome</p></body></html>') });
  const text = await run('epub-convert', { file: new File([epub], 'book.epub') });
  assert.ok(text.text.includes('Hello & welcome'), 'entities decoded');
  assert.match(await rejectText('epub-convert', { file: new File([new Uint8Array([1,2,3])], 'j.epub') }), /not readable as an EPUB/);
});

// ---- tar-gzip ----
import { buildTar, parseTar } from "../../src/tools/archives.ts";

const utf8 = (text) => new TextEncoder().encode(text);

test("tar-gzip packs and extracts tar and tar.gz in file order", async () => {
  const files = [
    new File([utf8("hello tar")], "hello.txt", { type: "text/plain" }),
    new File([utf8("x".repeat(1000))], "big.bin", { type: "application/octet-stream" }),
  ];
  const tar = await run("tar-gzip", { file: files, mode: "tar" });
  assert.equal(tar.fileName, "archive.tar");
  const extracted = await run("tar-gzip", { file: tar.blob, mode: "extract" });
  assert.equal(extracted.kind, "files");
  assert.deepEqual(extracted.files.map((f) => f.fileName), ["hello.txt", "big.bin"]);
  assert.equal(await extracted.files[0].blob.text(), "hello tar");
  assert.equal((await extracted.files[1].blob.arrayBuffer()).byteLength, 1000, "multi-block entry size");

  const gz = await run("tar-gzip", { file: files, mode: "targz" });
  assert.equal(gz.fileName, "archive.tar.gz");
  const bytes = new Uint8Array(await gz.blob.arrayBuffer());
  assert.equal(bytes[0] === 0x1f && bytes[1] === 0x8b, true, "gzip magic");
  const fromGz = await run("tar-gzip", { file: gz.blob, mode: "extract" });
  assert.equal(fromGz.files.length, 2);
  assert.equal(await fromGz.files[0].blob.text(), "hello tar");
  await assert.rejects(run("tar-gzip", { file: [], mode: "tar" }), /at least one file/);
  await assert.rejects(run("tar-gzip", { file: null, mode: "extract" }), /Choose a TAR/);
});

test("parseTar reads ustar prefixes and the tool applies the archive caps", async () => {
  const longName = "deep/" + "folder/".repeat(18) + "file.txt";
  const entries = parseTar(buildTar([{ name: longName, data: utf8("deep") }]));
  assert.equal(entries[0].name, longName, "prefix field restores the long name");

  const escape = buildTar([{ name: "../evil.txt", data: utf8("nope") }]);
  assert.match(await rejectText("tar-gzip", { file: new File([escape], "evil.tar"), mode: "extract" }), /traversal/);
  const link = buildTar([{ name: "link.txt", data: utf8("") }]);
  link[156] = 50; // typeflag '2' — a symlink
  // Rewriting the typeflag invalidates the header checksum; restore it.
  let sum = 0;
  for (let index = 0; index < 512; index += 1) sum += index >= 148 && index < 156 ? 0x20 : link[index];
  link.set(new TextEncoder().encode(`${sum.toString(8).padStart(6, "0")}\0 `), 148);
  assert.match(await rejectText("tar-gzip", { file: new File([link], "link.tar"), mode: "extract" }), /symlink/);
  const junk = new File([new Uint8Array([9, 9, 9, 9])], "junk.tar");
  assert.match(await rejectText("tar-gzip", { file: junk, mode: "extract" }), /not readable as a TAR/);
  const empty = new File([buildTar([])], "empty.tar");
  assert.match(await rejectText("tar-gzip", { file: empty, mode: "extract" }), /holds no files/);
});
