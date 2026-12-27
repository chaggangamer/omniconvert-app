// Small pure tools that need no library — text extras, statistics, mock data.
// Deterministic PRNG so mock data is reproducible from a seed.
import { ToolError } from "../tools/types.ts";

function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

/** Shannon entropy of the whole text, in bits (total, not per character). */
export function shannonEntropyBits(text: string): number {
  if (text === "") return 0;
  const counts = new Map<string, number>();
  for (const char of text) counts.set(char, (counts.get(char) ?? 0) + 1);
  let bits = 0;
  for (const count of counts.values()) {
    const p = count / [...text].length;
    bits -= p * Math.log2(p);
  }
  return Math.round(bits * [...text].length * 10) / 10;
}

export function replaceAll(
  text: string, find: string, replacement: string, useRegex: boolean, flags: string,
): string {
  if (find === "") return text;
  if (!useRegex) return text.split(find).join(replacement);
  try {
    return text.replace(new RegExp(find, flags.includes("g") ? flags : `${flags}g`), replacement);
  } catch (error) {
    throw new ToolError(`Bad pattern. ${error instanceof Error ? error.message : ""}`.trim(), "पैटर्न ग़लत है।");
  }
}

export function describeStats(numbers: number[]): Record<string, number> {
  if (numbers.length === 0) throw new ToolError("No numbers found.", "कोई संख्या नहीं मिली।");
  const sorted = [...numbers].sort((a, b) => a - b);
  const sum = numbers.reduce((total, value) => total + value, 0);
  const mean = sum / numbers.length;
  const variance = numbers.reduce((total, value) => total + (value - mean) ** 2, 0) / numbers.length;
  return {
    count: numbers.length,
    sum: Math.round(sum * 1e6) / 1e6,
    mean: Math.round(mean * 1e6) / 1e6,
    median: sorted.length % 2
      ? sorted[(sorted.length - 1) / 2]
      : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2,
    min: sorted[0],
    max: sorted[sorted.length - 1],
    stdev: Math.round(Math.sqrt(variance) * 1e6) / 1e6,
  };
}

const FIRST = ["Ada", "Ravi", "Mia", "Arjun", "Lena", "Omar", "Sana", "Nils", "Zara", "Ivan"];
const LAST = ["Lovelace", "Sharma", "Chen", "Okafor", "Novak", "Haddad", "Lind", "Rossi"];

export function mockData(kind: "people" | "emails" | "ints", count: number, seed: number): unknown[] {
  const next = seeded(seed || 1);
  const pick = (list: string[]) => list[Math.floor(next() * list.length)];
  return Array.from({ length: Math.max(1, Math.min(count, 1000)) }, () => {
    if (kind === "people") return { name: `${pick(FIRST)} ${pick(LAST)}`, age: 18 + Math.floor(next() * 60) };
    if (kind === "emails") return `${pick(FIRST).toLowerCase()}.${pick(LAST).toLowerCase()}@example.com`;
    return Math.floor(next() * 100000);
  });
}