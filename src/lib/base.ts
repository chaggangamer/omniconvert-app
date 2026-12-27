// Radix encodings: Base64, Base64URL, Base32 and Base58. Pure functions over
// UTF-8 text so they behave the same in the browser and under node --test.
import { ToolError } from "../tools/types.ts";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000; // stay below the argument-count limit
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

export function encodeBase64(text: string, urlSafe = false): string {
  const value = bytesToBase64(encoder.encode(text));
  return urlSafe ? value.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") : value;
}

export function decodeBase64(text: string, urlSafe = false): string {
  let value = text.trim().replace(/\s+/g, "");
  if (urlSafe) value = value.replace(/-/g, "+").replace(/_/g, "/");
  while (value.length % 4 !== 0) value += "=";
  let bytes: Uint8Array;
  try {
    bytes = base64ToBytes(value);
  } catch {
    throw new ToolError("That is not valid Base64.", "यह मान्य Base64 नहीं है।");
  }
  return decoder.decode(bytes);
}

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function encodeBase32(text: string): string {
  const bytes = encoder.encode(text);
  let bits = 0;
  let value = 0;
  let output = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += BASE32[(value << (5 - bits)) & 31];
  return output + "=".repeat((8 - (output.length % 8)) % 8);
}

export function decodeBase32(text: string): string {
  const clean = text.toUpperCase().replace(/[\s=]/g, "");
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const char of clean) {
    const index = BASE32.indexOf(char);
    if (index < 0) throw new ToolError("That is not valid Base32.", "यह मान्य Base32 नहीं है।");
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return decoder.decode(Uint8Array.from(bytes));
}

const BASE58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const BASE58_INDEX = new Map([...BASE58].map((char, index) => [char, index]));

export function encodeBase58(text: string): string {
  const bytes = encoder.encode(text);
  let zeros = 0;
  while (zeros < bytes.length && bytes[zeros] === 0) zeros += 1;
  let value = 0n;
  for (const byte of bytes) value = (value << 8n) | BigInt(byte);
  let output = "";
  while (value > 0n) {
    output = BASE58[Number(value % 58n)] + output;
    value /= 58n;
  }
  return "1".repeat(zeros) + output;
}

export function decodeBase58(text: string): string {
  const clean = text.trim();
  let zeros = 0;
  while (zeros < clean.length && clean[zeros] === "1") zeros += 1;
  let value = 0n;
  for (const char of clean) {
    const index = BASE58_INDEX.get(char);
    if (index === undefined) throw new ToolError("That is not valid Base58.", "यह मान्य Base58 नहीं है।");
    value = value * 58n + BigInt(index);
  }
  const bytes: number[] = [];
  while (value > 0n) {
    bytes.unshift(Number(value % 256n));
    value /= 256n;
  }
  return decoder.decode(Uint8Array.from([...Array(zeros).fill(0), ...bytes]));
}
