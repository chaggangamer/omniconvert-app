// Batch: hashing and secrets. Text hashing is instant; file hashing streams
// in chunks with progress and cancel, never loading the whole file.
import {
  Crc32, Md5, Sha256, digestText, digestTextBase64, generateApiKey, generatePassword,
  hmacText, uuidV4, type DigestName,
} from "../lib/crypto.ts";
import { safeFileName } from "../lib/sanitize.ts";
import { choice, fileOf, flag, num, opts, str } from "./helpers.ts";
import type { Tool } from "./types.ts";
import { ToolError } from "./types.ts";

const INPUT = { en: "Input", hi: "इनपुट" };
const ALGORITHM = { en: "Algorithm", hi: "एल्गोरिदम" };
const MODE = { en: "Mode", hi: "मोड" };

const textOut = (text: string, fileName?: string) => ({ kind: "text", text, fileName } as const);

const hexToBase64 = (value: string) => {
  const bytes = new Uint8Array(value.length / 2);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = parseInt(value.slice(index * 2, index * 2 + 2), 16);
  }
  return btoa(String.fromCharCode(...bytes));
};

const HASHES = opts([
  ["SHA-256", "SHA-256", "SHA-256"], ["SHA-1", "SHA-1", "SHA-1"],
  ["SHA-384", "SHA-384", "SHA-384"], ["SHA-512", "SHA-512", "SHA-512"],
  ["MD5", "MD5 (checksum only)", "MD5 (सिर्फ़ चेकसम)"],
]);

const digest = async (algorithm: string, text: string, output: string): Promise<string> => {
  if (algorithm === "MD5") {
    const value = new Md5().update(new TextEncoder().encode(text)).digest();
    return output === "base64" ? hexToBase64(value) : value;
  }
  return output === "base64"
    ? digestTextBase64(algorithm as DigestName, text)
    : digestText(algorithm as DigestName, text);
};

export const secretTools: Tool[] = [
  {
    id: "hash-text",
    name: { en: "Hash text", hi: "टेक्स्ट हैश" },
    summary: { en: "SHA family through the browser's crypto; MD5 for checksums.", hi: "SHA परिवार ब्राउज़र क्रिप्टो से; चेकसम के लिए MD5।" },
    category: "dev",
    input: ["text"], output: ["text"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    fields: [
      { type: "textarea", id: "text", label: INPUT, placeholder: "text to hash" },
      { type: "select", id: "algorithm", label: ALGORITHM, default: "SHA-256", options: HASHES },
      {
        type: "select", id: "output", label: { en: "Output", hi: "आउटपुट रूप" }, default: "hex",
        options: opts([["hex", "Hex", "हेक्स"], ["base64", "Base64", "Base64"]]),
      },
    ],
    run: async (values) => textOut(await digest(choice(values, "algorithm", "SHA-256"),
      str(values, "text"), choice(values, "output", "hex"))),
  },
  {
    id: "hash-file",
    name: { en: "Hash file", hi: "फ़ाइल हैश" },
    summary: { en: "Reads in chunks, so a huge file never fills the memory.", hi: "टुकड़ों में पढ़ता है, बड़ी फ़ाइल से मेमोरी नहीं भरती।" },
    category: "dev",
    input: ["file"], output: ["text"],
    engine: "browser", runsIn: "browser", network: false, status: "ready",
    fields: [
      { type: "file", id: "file", label: { en: "File", hi: "फ़ाइल" }, accept: ["pdf", "zip", "jpg", "png", "iso", "exe", "mp4", "gz", "7z", "bin"] },
      {
        type: "select", id: "hash", label: ALGORITHM, default: "sha256",
        options: opts([["sha256", "SHA-256", "SHA-256"], ["md5", "MD5", "MD5"], ["crc32", "CRC-32", "CRC-32"]]),
      },
    ],
    memory: () => 8 * 1024 * 1024,
    run: async (values, context) => {
      const file = fileOf(values, "file");
      if (!file) throw new ToolError("Choose a file first.", "पहले एक फ़ाइल चुनें।");
      const hasher = choice(values, "hash", "sha256") === "md5" ? new Md5()
        : choice(values, "hash", "sha256") === "crc32" ? new Crc32() : new Sha256();
      const chunkSize = 4 * 1024 * 1024;
      for (let offset = 0; offset < file.size; offset += chunkSize) {
        if (context.signal.aborted) throw new DOMException("Cancelled", "AbortError");
        hasher.update(new Uint8Array(await file.slice(offset, offset + chunkSize).arrayBuffer()));
        context.progress(offset / file.size);
      }
      context.progress(1);
      return textOut(hasher.digest(), `${safeFileName(file.name)}.hash.txt`);
    },
  },
  {
    id: "hmac",
    name: { en: "HMAC", hi: "HMAC" },
    summary: { en: "Keyed hash for signatures between two parties.", hi: "कुंजी सहित हैश, दो पक्षों के हस्ताक्षर के लिए।" },
    category: "dev",
    input: ["text"], output: ["text"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    fields: [
      { type: "textarea", id: "message", label: { en: "Message", hi: "संदेश" }, placeholder: "message" },
      { type: "text", id: "key", label: { en: "Key", hi: "कुंजी" }, placeholder: "secret key" },
      { type: "select", id: "algorithm", label: ALGORITHM, default: "SHA-256", options: HASHES },
    ],
    run: async (values) => textOut(await hmacText(choice(values, "algorithm", "SHA-256") as DigestName,
      str(values, "key"), str(values, "message"))),
  },
  {
    id: "uuid",
    name: { en: "UUID", hi: "UUID" },
    summary: { en: "Random v4 identifiers from the system's source of chance.", hi: "सिस्टम के रैंडम स्रोत से v4 पहचानकर्ता।" },
    category: "dev",
    input: ["text"], output: ["text"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    fields: [
      { type: "number", id: "count", label: { en: "How many", hi: "कितने" }, default: 5, min: 1, max: 100 },
    ],
    run: (values) => textOut(Array.from({ length: num(values, "count", 5) }, uuidV4).join("\n")),
  },
  {
    id: "password",
    name: { en: "Password", hi: "पासवर्ड" },
    summary: { en: "Random password with its entropy in bits.", hi: "रैंडम पासवर्ड, साथ में एन्ट्रॉपी (बिट्स)।" },
    category: "dev",
    input: ["text"], output: ["text"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    fields: [
      { type: "number", id: "length", label: { en: "Length", hi: "लंबाई" }, default: 16, min: 8, max: 128 },
      { type: "toggle", id: "lower", label: { en: "a-z", hi: "a-z" }, default: true },
      { type: "toggle", id: "upper", label: { en: "A-Z", hi: "A-Z" }, default: true },
      { type: "toggle", id: "digits", label: { en: "0-9", hi: "0-9" }, default: true },
      { type: "toggle", id: "symbols", label: { en: "Symbols", hi: "चिह्न" }, default: true },
      { type: "toggle", id: "clear", label: { en: "Avoid look-alikes (I l 1 O 0)", hi: "समान दिखने वाले (I l 1 O 0) हटाएँ" }, default: false },
    ],
    run: (values, context) => {
      const { password, entropyBits } = generatePassword({
        length: num(values, "length", 16),
        lower: flag(values, "lower"), upper: flag(values, "upper"),
        digits: flag(values, "digits"), symbols: flag(values, "symbols"),
        avoidAmbiguous: flag(values, "clear"),
      });
      const label = context.lang === "hi" ? "एन्ट्रॉपी" : "Entropy";
      return textOut(`${password}\n${label}: ${entropyBits} bits`);
    },
  },
  {
    id: "api-key",
    name: { en: "API key", hi: "API कुंजी" },
    summary: { en: "Random key with your prefix, like sk_live_…", hi: "आपके प्रीफ़िक्स के साथ रैंडम कुंजी, जैसे sk_live_…" },
    category: "dev",
    input: ["text"], output: ["text"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    fields: [
      { type: "text", id: "prefix", label: { en: "Prefix", hi: "प्रीफ़िक्स" }, placeholder: "sk_live" },
      {
        type: "select", id: "kind", label: { en: "Format", hi: "प्रारूप" }, default: "hex32",
        options: opts([["hex32", "Hex, 32 chars", "हेक्स, 32 अक्षर"], ["base62", "Base62, 32 chars", "Base62, 32 अक्षर"], ["uuid", "UUID", "UUID"]]),
      },
    ],
    run: (values) => textOut(generateApiKey(str(values, "prefix"),
      choice(values, "kind", "hex32") as "hex32" | "base62" | "uuid")),
  },
  {
    id: "jwt-sign",
    name: { en: "JWT sign", hi: "JWT साइन" },
    summary: {
      en: "Signs header and payload JSON into an HS256/384/512 token; claims stay exactly as given.",
      hi: "हेडर और पेलोड JSON से HS256/384/512 टोकन; claims वैसे ही रहते हैं।",
    },
    category: "dev",
    input: ["text"], output: ["text"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    fields: [
      { type: "textarea", id: "header", label: { en: "Header JSON", hi: "हेडर JSON" }, placeholder: '{"alg":"HS256","typ":"JWT"}' },
      { type: "textarea", id: "payload", label: { en: "Payload JSON", hi: "पेलोड JSON" }, placeholder: '{"sub":"user-1"}' },
      { type: "text", id: "secret", label: { en: "Secret key", hi: "सीक्रेट कुंजी" }, placeholder: "shared secret" },
      {
        type: "select", id: "algorithm", label: ALGORITHM, default: "HS256",
        options: opts([["HS256", "HS256", "HS256"], ["HS384", "HS384", "HS384"], ["HS512", "HS512", "HS512"]]),
      },
    ],
    run: async (values) => textOut(await signJwt(
      str(values, "header"), str(values, "payload"), str(values, "secret"),
      choice(values, "algorithm", "HS256") as JwtAlgorithm)),
  },
  {
    id: "aes-crypt",
    name: { en: "AES encrypt and decrypt", hi: "AES एन्क्रिप्ट और डिक्रिप्ट" },
    summary: {
      en: "AES-256-GCM with a password: PBKDF2-SHA-256, random salt and IV, all carried in the output.",
      hi: "पासवर्ड से AES-256-GCM: PBKDF2-SHA-256, रैंडम सॉल्ट और IV, सब आउटपुट में सहेजे।",
    },
    category: "dev",
    input: ["text"], output: ["text"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: false,
    fields: [
      {
        type: "select", id: "mode", label: MODE, default: "encrypt",
        options: opts([["encrypt", "Encrypt", "एन्क्रिप्ट"], ["decrypt", "Decrypt", "डिक्रिप्ट"]]),
      },
      { type: "textarea", id: "text", label: INPUT, placeholder: "text to protect, or an encrypted blob" },
      { type: "text", id: "password", label: { en: "Password", hi: "पासवर्ड" }, placeholder: "passphrase" },
      {
        type: "number", id: "iterations", label: { en: "PBKDF2 iterations", hi: "PBKDF2 इटरेशन" },
        default: 200000, min: 150000, max: 2000000,
      },
    ],
    run: async (values) => textOut(await aesCrypt(
      choice(values, "mode", "encrypt") as "encrypt" | "decrypt",
      str(values, "text"), str(values, "password"), num(values, "iterations", 200000))),
  },
];

// ---- JWT (HS family through WebCrypto HMAC). ----

const encoder = new TextEncoder();

type JwtAlgorithm = "HS256" | "HS384" | "HS512";
const JWT_HASH: Record<JwtAlgorithm, "SHA-256" | "SHA-384" | "SHA-512"> = {
  "HS256": "SHA-256", "HS384": "SHA-384", "HS512": "SHA-512",
};

/** Base64url without padding, safe for any byte length. */
const encodeBase64Url = (bytes: Uint8Array): string => {
  let binary = "";
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

const parseJwtPart = (raw: string, what: "header" | "payload"): object => {
  const text = raw.trim();
  const hi = what === "header" ? "हेडर" : "पेलोड";
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new ToolError(`The ${what} is not valid JSON.`, `${hi} सही JSON नहीं है।`);
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new ToolError(`The ${what} must be a JSON object.`, `${hi} एक JSON ऑब्जेक्ट हो।`);
  }
  return parsed as object;
};

async function signJwt(headerRaw: string, payloadRaw: string, secret: string, algorithm: JwtAlgorithm): Promise<string> {
  if (secret.trim() === "") {
    throw new ToolError("Enter the secret key to sign with.", "हस्ताक्षर के लिए सीक्रेट कुंजी लिखें।");
  }
  const header = headerRaw.trim() === ""
    ? { alg: algorithm, typ: "JWT" }
    : parseJwtPart(headerRaw, "header");
  const payload = parseJwtPart(payloadRaw, "payload");
  const head = encodeBase64Url(encoder.encode(JSON.stringify(header)));
  const body = encodeBase64Url(encoder.encode(JSON.stringify(payload)));
  const signature = await hmacBytes(JWT_HASH[algorithm], secret, `${head}.${body}`);
  return `${head}.${body}.${encodeBase64Url(signature)}`;
}

async function hmacBytes(hash: "SHA-256" | "SHA-384" | "SHA-512", key: string, message: string): Promise<Uint8Array> {
  const imported = await crypto.subtle.importKey(
    "raw", encoder.encode(key), { name: "HMAC", hash }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", imported, encoder.encode(message)));
}

// ---- AES-256-GCM with a password. Format: one header line, then the
// base64 of salt(16) || iv(12) || ciphertext, so the blob carries everything. ----

const CRYPT_HEADER = /^OMNICONVERT-AES-GCM v1 pbkdf2-sha256 (\d{1,9})$/;
const SALT_BYTES = 16;
const IV_BYTES = 12;
const MIN_ITERATIONS = 150000;

const decodeBase64Blob = (text: string): Uint8Array => {
  try {
    return Uint8Array.from(atob(text.replace(/\s+/g, "")), (char) => char.charCodeAt(0));
  } catch {
    throw new ToolError("That is not valid base64.", "यह सही base64 नहीं है।");
  }
};

const deriveAesKey = async (password: string, salt: Uint8Array, iterations: number, usages: KeyUsage[]) => {
  const base = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: salt as BufferSource, iterations, hash: "SHA-256" },
    base, { name: "AES-GCM", length: 256 }, false, usages);
};

async function aesCrypt(mode: "encrypt" | "decrypt", text: string, password: string, iterations: number): Promise<string> {
  if (password === "") throw new ToolError("Enter a password.", "पासवर्ड लिखें।");
  if (text.trim() === "") {
    throw new ToolError(mode === "encrypt" ? "Paste text to encrypt." : "Paste the encrypted blob to decrypt.",
      mode === "encrypt" ? "एन्क्रिप्ट के लिए टेक्स्ट लिखें।" : "डिक्रिप्ट के लिए डेटा लिखें।");
  }
  if (mode === "encrypt") {
    if (!Number.isFinite(iterations) || iterations < MIN_ITERATIONS) {
      throw new ToolError(`Iterations must be at least ${MIN_ITERATIONS}.`, `इटरेशन कम से कम ${MIN_ITERATIONS} रखें।`);
    }
    const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
    const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
    const key = await deriveAesKey(password, salt, iterations, ["encrypt"]);
    const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: iv as BufferSource }, key, encoder.encode(text)));
    const blob = new Uint8Array(SALT_BYTES + IV_BYTES + cipher.length);
    blob.set(salt, 0);
    blob.set(iv, SALT_BYTES);
    blob.set(cipher, SALT_BYTES + IV_BYTES);
    let binary = "";
    for (let index = 0; index < blob.length; index += 0x8000) {
      binary += String.fromCharCode(...blob.subarray(index, index + 0x8000));
    }
    return `OMNICONVERT-AES-GCM v1 pbkdf2-sha256 ${iterations}\n${btoa(binary)}`;
  }
  const [headerLine, ...rest] = text.trim().split("\n");
  const match = CRYPT_HEADER.exec(headerLine.trim());
  if (!match) {
    throw new ToolError("This is not an OmniConvert encrypted blob (missing header line).",
      "यह OmniConvert एन्क्रिप्टेड डेटा नहीं है (हेडर लाइन नहीं)।");
  }
  const storedIterations = Number(match[1]);
  if (storedIterations < 1 || storedIterations > 50000000) {
    throw new ToolError("The header's iteration count is out of range.", "हेडर का इटरेशन सीमा से बाहर है।");
  }
  const blob = decodeBase64Blob(rest.join(""));
  if (blob.length < SALT_BYTES + IV_BYTES + 16) {
    throw new ToolError("Wrong password or the data is corrupted.", "गलत पासवर्ड या डेटा दूषित है।");
  }
  const salt = blob.slice(0, SALT_BYTES);
  const iv = blob.slice(SALT_BYTES, SALT_BYTES + IV_BYTES);
  const cipher = blob.slice(SALT_BYTES + IV_BYTES);
  try {
    const key = await deriveAesKey(password, salt, storedIterations, ["decrypt"]);
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: iv as BufferSource }, key, cipher as BufferSource);
    return new TextDecoder().decode(plain);
  } catch {
    throw new ToolError("Wrong password or the data is corrupted.", "गलत पासवर्ड या डेटा दूषित है।");
  }
}
