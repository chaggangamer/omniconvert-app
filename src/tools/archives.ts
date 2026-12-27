// Batch: ZIP and TAR in the browser with fflate (MIT). Creation is in memory;
// every extracted entry passes the archive caps from src/lib/caps.ts first.
import { gunzipSync, gzipSync, unzipSync, zipSync } from "fflate";
import { checkArchiveEntry } from "../lib/caps.ts";
import { safeFileName } from "../lib/sanitize.ts";
import { choice, filesOf, num, opts } from "./helpers.ts";
import { ToolError, type Input, type Tool } from "./types.ts";

const fileBlob = (bytes: Uint8Array, fileName: string, mime = "application/octet-stream") => ({
  kind: "file", blob: new Blob([bytes], { type: mime }), fileName,
} as const);

export const archiveTools: Tool[] = [
  {
    id: "zip-create",
    name: { en: "Create ZIP", hi: "ZIP बनाएँ" },
    summary: {
      en: "Chosen files into one ZIP, level 0 (store) to 9 (smallest).",
      hi: "चुनी फ़ाइलें एक ZIP में, लेवल 0 (स्टोर) से 9 (सबसे छोटा)।",
    },
    category: "convert",
    input: [], output: ["zip"],
    engine: "browser", runsIn: "browser", network: false, status: "ready",
    fields: [
      { type: "file", id: "file", label: { en: "Files", hi: "फ़ाइलें" }, accept: [], multiple: true },
      { type: "number", id: "level", label: { en: "Compression level", hi: "कंप्रेशन लेवल" }, default: 6, min: 0, max: 9 },
    ],
    note: {
      en: "Video, music and photos barely shrink in a ZIP — they are already compressed. ZIP works best for text, documents and data.",
      hi: "वीडियो, संगीत और फ़ोटो ZIP में मुश्किल से घटते हैं — वे पहले से संपीड़ित हैं। ZIP लेख, दस्तावेज़ और डेटा के लिए सबसे अच्छा है।",
    },
    memory: (values: Input) => filesOf(values, "file").reduce((sum, file) => sum + file.size, 0),
    run: async (values, context) => {
      const files = filesOf(values, "file");
      if (files.length === 0) throw new ToolError("Choose at least one file.", "कम से कम एक फ़ाइल चुनें।");
      const level = num(values, "level", 6) as 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
      const entries: Record<string, [Uint8Array, { level: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 }]> = {};
      const used = new Set<string>();
      for (const file of files) {
        if (context.signal.aborted) throw new DOMException("Cancelled", "AbortError");
        let name = safeFileName(file.name);
        let suffix = 2;
        while (used.has(name)) name = `${safeFileName(file.name)}.${suffix++}`;
        used.add(name);
        entries[name] = [new Uint8Array(await file.arrayBuffer()), { level }];
      }
      return fileBlob(zipSync(entries), "archive.zip", "application/zip");
    },
  },
  {
    id: "epub-convert",
    name: { en: "EPUB to text", hi: "EPUB से टेक्स्ट" },
    summary: { en: "Unzips the book and extracts chapter text in order. DRM is unsupported.", hi: "किताब खोलकर अध्याय का टेक्स्ट क्रम से निकालता है। DRM असमर्थित।" },
    category: "convert",
    input: ["epub"], output: ["txt"],
    engine: "browser", runsIn: "browser", network: false, status: "ready",
    accepts: ["epub"],
    fields: [{ type: "file", id: "file", label: { en: "EPUB file", hi: "EPUB फ़ाइल" }, accept: ["epub"] }],
    run: async (values) => {
      const file = values.file;
      if (!(file instanceof File)) throw new ToolError("Choose an EPUB file first.", "पहले एक EPUB चुनें।");
      const bytes = new Uint8Array(await file.arrayBuffer());
      let entries: Record<string, Uint8Array>;
      try {
        entries = unzipSync(bytes, { filter: (info) => /\.x?html?$/i.test(info.name) });
      } catch {
        throw new ToolError("That file is not readable as an EPUB.", "यह फ़ाइल EPUB के रूप में नहीं खुली।");
      }
      const names = Object.keys(entries).filter((name) => !name.endsWith("/")).sort();
      if (names.length === 0) throw new ToolError("No HTML chapters inside.", "अंदर कोई HTML अध्याय नहीं।");
      const decode = new TextDecoder();
      const chapters = names.map((name) => {
        const html = decode.decode(entries[name]);
        const text = html
          .replace(/<[^>]+>/g, " ")
          .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
          .replace(/&quot;/g, "\"").replace(/&#39;/g, "'").replace(/&nbsp;/g, " ")
          .replace(/[ \t]+/g, " ")
          .replace(/\n\s*\n+/g, "\n\n")
          .trim();
        return text === "" ? null : `## ${name}\n\n${text}`;
      }).filter((chapter): chapter is string => chapter !== null);
      if (chapters.length === 0) throw new ToolError("No text found in the chapters.", "अध्यायों में कोई टेक्स्ट नहीं।");
      return { kind: "text" as const, text: chapters.join("\n\n"), fileName: `${safeFileName(file.name)}.txt` };
    },
  },
  {
    id: "zip-extract",
    name: { en: "Extract ZIP", hi: "ZIP खोलें" },
    summary: {
      en: "Every entry passes the caps: no traversal, symlinks or bombs.",
      hi: "हर एंट्री कैप्स से गुज़रती है: ट्रैवर्सल, सिमलिंक या बॉम नहीं।",
    },
    category: "convert",
    input: ["zip"], output: [],
    engine: "browser", runsIn: "browser", network: false, status: "ready",
    accepts: ["zip"],
    fields: [
      { type: "file", id: "file", label: { en: "ZIP file", hi: "ZIP फ़ाइल" }, accept: ["zip"] },
    ],
    run: async (values, context) => {
      const file = values.file;
      if (!(file instanceof Blob)) throw new ToolError("Choose a ZIP file first.", "पहले एक ZIP चुनें।");
      const bytes = new Uint8Array(await file.arrayBuffer());
      let seenEntries = 0;
      let seenBytes = 0;
      let extracted: Record<string, Uint8Array>;
      try {
        extracted = unzipSync(bytes, {
          filter: (info) => {
            if (context.signal.aborted) throw new DOMException("Cancelled", "AbortError");
            if (info.name.endsWith("/")) return false; // directory marker
            const check = checkArchiveEntry(
              { name: info.name, size: info.originalSize, compressedSize: info.size, symlink: false },
              seenEntries,
              seenBytes,
            );
            if (!check.ok) {
              throw new ToolError(`"${info.name}" was refused: ${check.reason}.`, `"${info.name}" अस्वीकृत: ${check.reason}।`);
            }
            seenEntries += 1;
            seenBytes += info.originalSize;
            return true;
          },
        });
      } catch (error) {
        if (error instanceof ToolError || error instanceof DOMException) throw error;
        throw new ToolError("That file is not readable as a ZIP.", "यह फ़ाइल ZIP के रूप में नहीं खुली।");
      }
      const names = Object.keys(extracted);
      if (names.length === 0) throw new ToolError("The archive holds no files.", "आर्काइव में कोई फ़ाइल नहीं है।");
      return {
        kind: "files",
        files: names.map((name) => ({
          blob: new Blob([extracted[name]]),
          fileName: safeFileName(name),
        })),
      };
    },
  },
  {
    id: "tar-gzip",
    name: { en: "TAR and GZIP", hi: "TAR और GZIP" },
    summary: {
      en: "Extracts TAR and TAR.GZ under the archive caps, or packs files into either.",
      hi: "TAR और TAR.GZ कैप्स के साथ खोलता है, या फ़ाइलों से बनाता है।",
    },
    category: "convert",
    input: ["tar", "gz", "tgz"], output: ["tar", "gz"],
    engine: "browser", runsIn: "browser", network: false, status: "ready",
    accepts: ["tar", "gz", "tgz"],
    fields: [
      { type: "file", id: "file", label: { en: "Files", hi: "फ़ाइलें" }, accept: ["tar", "gz", "tgz"], multiple: true },
      {
        type: "select", id: "mode", label: { en: "Action", hi: "काम" }, default: "extract",
        options: opts([
          ["extract", "Extract archive", "आर्काइव खोलें"],
          ["tar", "Pack into .tar", ".tar बनाएँ"],
          ["targz", "Pack into .tar.gz", ".tar.gz बनाएँ"],
        ]),
      },
    ],
    memory: (values: Input) => filesOf(values, "file").reduce((sum, file) => sum + file.size, 0) * 3,
    run: async (values, context) => {
      const mode = choice(values, "mode", "extract");
      if (mode === "extract") {
        const chosen = filesOf(values, "file");
        const file = chosen[0] ?? (values.file instanceof Blob ? values.file : null);
        if (!file) throw new ToolError("Choose a TAR or TAR.GZ file first.", "पहले TAR या TAR.GZ फ़ाइल चुनें।");
        let bytes = new Uint8Array(await file.arrayBuffer());
        if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
          try {
            bytes = gunzipSync(bytes);
          } catch {
            throw new ToolError("That file is not readable as a TAR.", "यह फ़ाइल TAR के रूप में नहीं खुली।");
          }
        }
        const entries = parseTar(bytes);
        let seenEntries = 0;
        let seenBytes = 0;
        const outputs: { blob: Blob; fileName: string }[] = [];
        for (const entry of entries) {
          if (context.signal.aborted) throw new DOMException("Cancelled", "AbortError");
          const symlink = entry.type === "1" || entry.type === "2";
          // Directories and special members (devices, FIFOs) are not extracted;
          // symlinks are refused loudly instead, like the ZIP path does.
          if (entry.type === "5" || entry.name.endsWith("/")) continue;
          if (!symlink && entry.type !== "0" && entry.type !== "\0") continue;
          const check = checkArchiveEntry(
            { name: entry.name, size: entry.size, compressedSize: entry.size, symlink },
            seenEntries,
            seenBytes,
          );
          if (!check.ok) {
            throw new ToolError(`"${entry.name}" was refused: ${check.reason}.`, `"${entry.name}" अस्वीकृत: ${check.reason}।`);
          }
          seenEntries += 1;
          seenBytes += entry.size;
          outputs.push({ blob: new Blob([entry.data]), fileName: safeFileName(entry.name) });
        }
        if (outputs.length === 0) throw new ToolError("The archive holds no files.", "आर्काइव में कोई फ़ाइल नहीं है।");
        return { kind: "files", files: outputs };
      }
      const files = filesOf(values, "file");
      if (files.length === 0) throw new ToolError("Choose at least one file.", "कम से कम एक फ़ाइल चुनें।");
      const entries: { name: string; data: Uint8Array }[] = [];
      for (const file of files) {
        if (context.signal.aborted) throw new DOMException("Cancelled", "AbortError");
        entries.push({ name: safeFileName(file.name), data: new Uint8Array(await file.arrayBuffer()) });
      }
      const tar = buildTar(entries);
      return mode === "targz"
        ? { kind: "file", blob: new Blob([gzipSync(tar)], { type: "application/gzip" }), fileName: "archive.tar.gz" }
        : { kind: "file", blob: new Blob([tar], { type: "application/x-tar" }), fileName: "archive.tar" };
    },
  },
];

// ---- TAR (ustar). A 512-byte header parser and its reverse. ----

const TAR_BLOCK = 512;

export type TarEntry = { name: string; type: string; size: number; data: Uint8Array };

const readTarString = (block: Uint8Array, start: number, length: number): string => {
  const slice = block.subarray(start, start + length);
  const end = slice.indexOf(0);
  return new TextDecoder().decode(end < 0 ? slice : slice.subarray(0, end));
};

const tarChecksum = (block: Uint8Array): number => {
  // The checksum field itself counts as eight spaces, as POSIX tar does.
  let sum = 0;
  for (let index = 0; index < TAR_BLOCK; index += 1) {
    sum += index >= 148 && index < 156 ? 0x20 : block[index];
  }
  return sum;
};

export function parseTar(bytes: Uint8Array): TarEntry[] {
  if (bytes.length < TAR_BLOCK) {
    throw new ToolError("That file is not readable as a TAR.", "यह फ़ाइल TAR के रूप में नहीं खुली।");
  }
  const entries: TarEntry[] = [];
  let offset = 0;
  let longName: string | null = null;
  while (offset + TAR_BLOCK <= bytes.length) {
    const header = bytes.subarray(offset, offset + TAR_BLOCK);
    if (header.every((byte) => byte === 0)) break; // end-of-archive marker
    const stored = parseInt(readTarString(header, 148, 8).trim() || "0", 8) || 0;
    if (stored !== tarChecksum(header)) {
      throw new ToolError("That file is not readable as a TAR.", "यह फ़ाइल TAR के रूप में नहीं खुली।");
    }
    offset += TAR_BLOCK;
    const size = parseInt(readTarString(header, 124, 12).trim() || "0", 8) || 0;
    const type = String.fromCharCode(header[156] || 0x30);
    const data = bytes.subarray(offset, Math.min(offset + size, bytes.length));
    offset += Math.ceil(size / TAR_BLOCK) * TAR_BLOCK;
    if (type === "L") { // GNU long name: the data names the next entry
      longName = new TextDecoder().decode(data).replace(/\0+$/, "");
      continue;
    }
    const name = readTarString(header, 0, 100);
    const prefix = readTarString(header, 345, 155);
    entries.push({ name: longName ?? (prefix !== "" ? `${prefix}/${name}` : name), type, size, data });
    longName = null;
  }
  return entries;
}

const writeTarOctal = (block: Uint8Array, offset: number, length: number, value: number) => {
  const text = `${value.toString(8).padStart(length - 1, "0")}\0`;
  block.set(new TextEncoder().encode(text), offset);
};

const padTarBlock = (data: Uint8Array): Uint8Array => {
  const rest = data.length % TAR_BLOCK;
  if (rest === 0) return data;
  const padded = new Uint8Array(data.length + TAR_BLOCK - rest);
  padded.set(data);
  return padded;
};

function tarHeader(name: Uint8Array, prefix: Uint8Array | null, size: number, type: string): Uint8Array {
  const block = new Uint8Array(TAR_BLOCK);
  const encode = new TextEncoder();
  block.set(name, 0);
  writeTarOctal(block, 100, 8, 0o644); // mode
  writeTarOctal(block, 108, 8, 0); // uid
  writeTarOctal(block, 116, 8, 0); // gid
  writeTarOctal(block, 124, 12, size);
  writeTarOctal(block, 136, 12, Math.floor(Date.now() / 1000)); // mtime
  block[156] = type.charCodeAt(0);
  block.set(encode.encode("ustar"), 257);
  block.set(encode.encode("00"), 263);
  if (prefix) block.set(prefix, 345);
  writeTarOctal(block, 148, 8, tarChecksum(block));
  return block;
}

export function buildTar(entries: { name: string; data: Uint8Array }[]): Uint8Array {
  const encode = new TextEncoder();
  const out: Uint8Array[] = [];
  for (const entry of entries) {
    const nameBytes = encode.encode(entry.name);
    let headerName = nameBytes;
    let prefix: Uint8Array | null = null;
    if (nameBytes.length > 100) {
      const cut = entry.name.lastIndexOf("/", 99);
      if (cut > 0 && cut <= 155 && nameBytes.length - cut - 1 <= 100) {
        prefix = encode.encode(entry.name.slice(0, cut));
        headerName = encode.encode(entry.name.slice(cut + 1));
      } else {
        // GNU long-name member: the data carries the full name.
        const longBytes = nameBytes;
        out.push(tarHeader(encode.encode("././@LongLink"), null, longBytes.length, "L"), padTarBlock(longBytes));
        headerName = encode.encode(entry.name.slice(entry.name.lastIndexOf("/") + 1));
      }
    }
    out.push(tarHeader(headerName, prefix, entry.data.length, "0"), padTarBlock(entry.data));
  }
  out.push(new Uint8Array(TAR_BLOCK * 2)); // end-of-archive marker
  const total = out.reduce((sum, part) => sum + part.length, 0);
  const archive = new Uint8Array(total);
  let written = 0;
  for (const part of out) {
    archive.set(part, written);
    written += part.length;
  }
  return archive;
}