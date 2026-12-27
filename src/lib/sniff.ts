// Detect a file's type from its magic bytes, not from the extension an upload
// claims. Returns null when nothing matches; callers treat null as "unknown"
// and must not trust the declared extension.

export type Sniffed = { mime: string; ext: string };

function startsWith(bytes: Uint8Array, signature: number[], offset = 0): boolean {
  if (bytes.length < offset + signature.length) return false;
  return signature.every((byte, index) => bytes[offset + index] === byte);
}

function ascii(bytes: Uint8Array, offset: number, text: string): boolean {
  if (bytes.length < offset + text.length) return false;
  for (let index = 0; index < text.length; index += 1) {
    if (bytes[offset + index] !== text.charCodeAt(index)) return false;
  }
  return true;
}

export function sniff(bytes: Uint8Array): Sniffed | null {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return { mime: "image/jpeg", ext: "jpg" };
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { mime: "image/png", ext: "png" };
  if (startsWith(bytes, [0x47, 0x49, 0x46, 0x38])) return { mime: "image/gif", ext: "gif" };
  if (startsWith(bytes, [0x42, 0x4d])) return { mime: "image/bmp", ext: "bmp" };
  if (startsWith(bytes, [0x00, 0x00, 0x01, 0x00])) return { mime: "image/x-icon", ext: "ico" };
  if (startsWith(bytes, [0x49, 0x49, 0x2a, 0x00]) || startsWith(bytes, [0x4d, 0x4d, 0x00, 0x2a])) {
    return { mime: "image/tiff", ext: "tiff" };
  }
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46])) {
    if (ascii(bytes, 8, "WEBP")) return { mime: "image/webp", ext: "webp" };
    if (ascii(bytes, 8, "WAVE")) return { mime: "audio/wav", ext: "wav" };
  }
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) return { mime: "application/pdf", ext: "pdf" };
  if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]) || startsWith(bytes, [0x50, 0x4b, 0x05, 0x06])) {
    // A ZIP container: could be .zip, docx, epub, xlsx — callers decide.
    return { mime: "application/zip", ext: "zip" };
  }
  if (startsWith(bytes, [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c])) return { mime: "application/x-7z-compressed", ext: "7z" };
  if (startsWith(bytes, [0x1f, 0x8b])) return { mime: "application/gzip", ext: "gz" };
  if (ascii(bytes, 0, "OggS")) return { mime: "audio/ogg", ext: "ogg" };
  if (ascii(bytes, 0, "fLaC")) return { mime: "audio/flac", ext: "flac" };
  if (ascii(bytes, 0, "ID3")) return { mime: "audio/mpeg", ext: "mp3" };
  if (bytes.length >= 2 && bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0) {
    return { mime: "audio/mpeg", ext: "mp3" };
  }
  if (bytes.length >= 12 && ascii(bytes, 4, "ftyp")) {
    const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
    if (brand.startsWith("M4A")) return { mime: "audio/mp4", ext: "m4a" };
    return { mime: "video/mp4", ext: "mp4" };
  }
  if (ascii(bytes, 0, "\u0000asm")) return { mime: "application/wasm", ext: "wasm" };
  if (startsWith(bytes, [0x42, 0x4f, 0x4f, 0x4b, 0x4d, 0x4f, 0x42, 0x49])) {
    return { mime: "application/x-mobipocket-ebook", ext: "mobi" };
  }
  return null;
}
