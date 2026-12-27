// Hashing, HMAC and generators. The SHA family uses the platform WebCrypto;
// MD5, CRC32 and a streaming SHA-256 are implemented here so a file can be
// hashed in chunks with progress and cancel instead of loading whole.
import { ToolError } from "../tools/types.ts";

const encoder = new TextEncoder();

const toHex = (bytes: Uint8Array): string =>
  [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");

export type DigestName = "SHA-1" | "SHA-256" | "SHA-384" | "SHA-512";

export async function digestText(algorithm: DigestName, text: string): Promise<string> {
  const bytes = await crypto.subtle.digest(algorithm, encoder.encode(text));
  return toHex(new Uint8Array(bytes));
}

export async function digestTextBase64(algorithm: DigestName, text: string): Promise<string> {
  const bytes = await crypto.subtle.digest(algorithm, encoder.encode(text));
  return btoa(String.fromCharCode(...new Uint8Array(bytes)));
}

export async function hmacText(algorithm: DigestName, key: string, message: string): Promise<string> {
  const secret = await crypto.subtle.importKey(
    "raw", encoder.encode(key), { name: "HMAC", hash: algorithm }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", secret, encoder.encode(message));
  return toHex(new Uint8Array(signature));
}

const rotl = (value: number, shift: number) => (value << shift) | (value >>> (32 - shift));
const rotr = (value: number, shift: number) => (value >>> shift) | (value << (32 - shift));

// MD5 (RFC 1321), written from the spec. For checksums only, never security.
const MD5_K = Uint32Array.from({ length: 64 }, (_, i) =>
  Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296));
// The shift amounts cycle inside each round of 16 steps.
const MD5_CYCLES = [[7, 12, 17, 22], [5, 9, 14, 20], [4, 11, 16, 23], [6, 10, 15, 21]];
const MD5_S = Uint8Array.from({ length: 64 }, (_, i) => MD5_CYCLES[Math.floor(i / 16)][i % 4]);

export class Md5 {
  #a = 0x67452301;
  #b = 0xefcdab89;
  #c = 0x98badcfe;
  #d = 0x10325476;
  #buffer = new Uint8Array(64);
  #buffered = 0;
  #length = 0;

  update(chunk: Uint8Array): this {
    this.#length += chunk.length;
    let offset = 0;
    if (this.#buffered > 0) {
      const take = Math.min(64 - this.#buffered, chunk.length);
      this.#buffer.set(chunk.subarray(0, take), this.#buffered);
      this.#buffered += take;
      offset = take;
      if (this.#buffered === 64) {
        this.#block(this.#buffer);
        this.#buffered = 0;
      }
    }
    while (offset + 64 <= chunk.length) {
      this.#block(chunk.subarray(offset, offset + 64));
      offset += 64;
    }
    if (offset < chunk.length) {
      this.#buffer.set(chunk.subarray(offset), 0);
      this.#buffered = chunk.length - offset;
    }
    return this;
  }

  digest(): string {
    const saved = [this.#a, this.#b, this.#c, this.#d];
    const total = this.#length;
    const padLength = this.#buffered < 56 ? 64 - this.#buffered : 128 - this.#buffered;
    const pad = new Uint8Array(padLength);
    pad[0] = 0x80;
    const bits = total * 8;
    const view = new DataView(pad.buffer);
    // Little-endian: the low 32 bits of the bit length come first.
    view.setUint32(padLength - 8, bits >>> 0, true);
    view.setUint32(padLength - 4, Math.floor(bits / 4294967296), true);
    this.update(pad);
    this.#length = total;
    // A word may be negative after the |0 sums; make it unsigned for hex.
    const word = (value: number) =>
      (value >>> 0).toString(16).padStart(8, "0").replace(/(..)(..)(..)(..)/, "$4$3$2$1");
    const result = word(this.#a) + word(this.#b) + word(this.#c) + word(this.#d);
    [this.#a, this.#b, this.#c, this.#d] = saved;
    return result;
  }

  #block(m: Uint8Array): void {
    const view = new DataView(m.buffer, m.byteOffset, 64);
    let a = this.#a;
    let b = this.#b;
    let c = this.#c;
    let d = this.#d;
    for (let i = 0; i < 64; i += 1) {
      let f: number;
      let g: number;
      if (i < 16) {
        f = (b & c) | (~b & d);
        g = i;
      } else if (i < 32) {
        f = (d & b) | (~d & c);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        f = b ^ c ^ d;
        g = (3 * i + 5) % 16;
      } else {
        f = c ^ (b | ~d);
        g = (7 * i) % 16;
      }
      const next = (b + rotl((a + f + MD5_K[i] + view.getUint32(g * 4, true)) | 0, MD5_S[i])) | 0;
      a = d;
      d = c;
      c = b;
      b = next;
    }
    this.#a = (this.#a + a) | 0;
    this.#b = (this.#b + b) | 0;
    this.#c = (this.#c + c) | 0;
    this.#d = (this.#d + d) | 0;
  }
}

// CRC-32 (the zip flavour, reflected, polynomial 0xEDB88320).
const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value >>> 0;
});

export class Crc32 {
  #value = 0xffffffff;
  #length = 0;

  update(chunk: Uint8Array): this {
    this.#length += chunk.length;
    for (const byte of chunk) {
      this.#value = CRC_TABLE[(this.#value ^ byte) & 0xff] ^ (this.#value >>> 8);
    }
    return this;
  }

  digest(): string {
    return ((this.#value ^ 0xffffffff) >>> 0).toString(16).padStart(8, "0");
  }
}

// Streaming SHA-256 (FIPS 180-4) for large files. Same result as WebCrypto.
const SHA256_H = Uint32Array.from([
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
  0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
]);
const SHA256_K = Uint32Array.from([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

export class Sha256 {
  #h = Uint32Array.from(SHA256_H);
  #buffer = new Uint8Array(64);
  #buffered = 0;
  #length = 0;

  update(chunk: Uint8Array): this {
    this.#length += chunk.length;
    let offset = 0;
    if (this.#buffered > 0) {
      const take = Math.min(64 - this.#buffered, chunk.length);
      this.#buffer.set(chunk.subarray(0, take), this.#buffered);
      this.#buffered += take;
      offset = take;
      if (this.#buffered === 64) {
        this.#block(this.#buffer);
        this.#buffered = 0;
      }
    }
    while (offset + 64 <= chunk.length) {
      this.#block(chunk.subarray(offset, offset + 64));
      offset += 64;
    }
    if (offset < chunk.length) {
      this.#buffer.set(chunk.subarray(offset), 0);
      this.#buffered = chunk.length - offset;
    }
    return this;
  }

  digest(): string {
    const saved = Uint32Array.from(this.#h);
    const total = this.#length;
    const padLength = this.#buffered < 56 ? 64 - this.#buffered : 128 - this.#buffered;
    const pad = new Uint8Array(padLength);
    pad[0] = 0x80;
    const bits = total * 8;
    const view = new DataView(pad.buffer);
    view.setUint32(padLength - 8, Math.floor(bits / 4294967296));
    view.setUint32(padLength - 4, bits >>> 0);
    this.update(pad);
    this.#length = total;
    const result = [...this.#h].map((word) => word.toString(16).padStart(8, "0")).join("");
    this.#h.set(saved);
    return result;
  }

  #block(m: Uint8Array): void {
    const view = new DataView(m.buffer, m.byteOffset, 64);
    const w = new Uint32Array(64);
    for (let i = 0; i < 16; i += 1) w[i] = view.getUint32(i * 4);
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
    }
    let [a, b, c, d, e, f, g, h] = this.#h;
    for (let i = 0; i < 64; i += 1) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + s1 + ch + SHA256_K[i] + w[i]) | 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) | 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) | 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) | 0;
    }
    const state = this.#h;
    state[0] = (state[0] + a) | 0;
    state[1] = (state[1] + b) | 0;
    state[2] = (state[2] + c) | 0;
    state[3] = (state[3] + d) | 0;
    state[4] = (state[4] + e) | 0;
    state[5] = (state[5] + f) | 0;
    state[6] = (state[6] + g) | 0;
    state[7] = (state[7] + h) | 0;
  }
}

function randomInt(limit: number): number {
  const range = 4294967296 - (4294967296 % limit);
  const bytes = new Uint32Array(1);
  let value: number;
  do {
    crypto.getRandomValues(bytes);
    value = bytes[0];
  } while (value >= range);
  return value % limit;
}

export function uuidV4(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const value = toHex(bytes);
  return `${value.slice(0, 8)}-${value.slice(8, 12)}-${value.slice(12, 16)}-${value.slice(16, 20)}-${value.slice(20)}`;
}

const CHARSETS = {
  lower: "abcdefghijklmnopqrstuvwxyz",
  upper: "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
  digits: "0123456789",
  symbols: "!@#$%^&*()-_=+[]{};:,.?/",
};
const AMBIGUOUS = /[Il1O0o]/g;

export type PasswordOptions = {
  length: number;
  lower: boolean;
  upper: boolean;
  digits: boolean;
  symbols: boolean;
  avoidAmbiguous: boolean;
};

export function generatePassword(options: PasswordOptions): { password: string; entropyBits: number } {
  if (options.length < 1 || options.length > 4096) {
    throw new ToolError("Length must be between 1 and 4096.", "लंबाई 1 से 4096 के बीच रखें।");
  }
  const selected = Object.entries(CHARSETS)
    .filter(([name]) => options[name as keyof typeof CHARSETS] === true)
    .map(([name, set]) => ({ name, set: options.avoidAmbiguous ? set.replace(AMBIGUOUS, "") : set }))
    .filter(({ set }) => set.length > 0);
  if (selected.length === 0) {
    throw new ToolError("Pick at least one character set.", "कम से कम एक अक्षर सेट चुनें।");
  }
  const pool = selected.map(({ set }) => set).join("");
  // One character from every chosen set, the rest from the whole pool.
  const chars = selected.map(({ set }) => set[randomInt(set.length)]);
  while (chars.length < options.length) chars.push(pool[randomInt(pool.length)]);
  for (let index = chars.length - 1; index > 0; index -= 1) {
    const swap = randomInt(index + 1);
    [chars[index], chars[swap]] = [chars[swap], chars[index]];
  }
  const password = chars.slice(0, options.length).join("");
  return { password, entropyBits: Math.round(options.length * Math.log2(pool.length) * 10) / 10 };
}

export function generateApiKey(prefix: string, kind: "hex32" | "base62" | "uuid"): string {
  const base62 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  const body = () => {
    if (kind === "uuid") return uuidV4();
    if (kind === "hex32") {
      return toHex(crypto.getRandomValues(new Uint8Array(16)));
    }
    return Array.from({ length: 32 }, () => base62[randomInt(62)]).join("");
  };
  const clean = prefix.trim().replace(/[^A-Za-z0-9_-]/g, "");
  return clean ? `${clean}_${body()}` : body();
}
