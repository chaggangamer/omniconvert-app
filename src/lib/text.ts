// Text transformations: case, slugs, counts, line operations, filler text,
// entity and URL escaping. Pure functions, no DOM.
import { ToolError } from "../tools/types.ts";

export type CaseMode =
  | "lower" | "upper" | "title" | "sentence"
  | "camel" | "pascal" | "snake" | "kebab" | "constant" | "dot" | "path";

/** Word pieces: camelCase boundaries count as separators, Devanagari words stay whole. */
function words(text: string): string[] {
  return text
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

const capitalize = (word: string) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();

export function changeCase(text: string, mode: CaseMode): string {
  const parts = words(text);
  switch (mode) {
    case "lower": return text.toLowerCase();
    case "upper": return text.toUpperCase();
    case "title": return parts.map(capitalize).join(" ");
    case "sentence": return text.toLowerCase().replace(/(^\s*\p{L}|[.!?]\s+\p{L})/gu, (match) => match.toUpperCase());
    case "camel": return parts.map((word, index) => index === 0 ? word.toLowerCase() : capitalize(word)).join("");
    case "pascal": return parts.map(capitalize).join("");
    case "snake": return parts.map((word) => word.toLowerCase()).join("_");
    case "kebab": return parts.map((word) => word.toLowerCase()).join("-");
    case "constant": return parts.map((word) => word.toUpperCase()).join("_");
    case "dot": return parts.map((word) => word.toLowerCase()).join(".");
    case "path": return parts.map((word) => word.toLowerCase()).join("/");
  }
}

export function slugify(text: string, separator: string): string {
  // NFKD splits accented Latin letters; the marks are then removed.
  const normalized = text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const escaped = separator.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return normalized
    // Combining marks count as word characters, so Devanagari matras survive.
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, separator)
    .replace(new RegExp(`^${escaped}+|${escaped}+$`, "g"), "");
}

export type TextCounts = {
  characters: number;
  withoutSpaces: number;
  words: number;
  lines: number;
  sentences: number;
  paragraphs: number;
  readingMinutes: number;
};

export function countText(text: string): TextCounts {
  const wordList = text.split(/\s+/).filter(Boolean);
  const sentences = text.split(/[.!?]+/).filter((part) => part.trim() !== "");
  const paragraphs = text.split(/\n\s*\n/).filter((part) => part.trim() !== "");
  return {
    characters: [...text].length,
    withoutSpaces: text.replace(/\s/g, "").length,
    words: wordList.length,
    lines: text === "" ? 0 : text.split(/\r\n|\r|\n/).length,
    sentences: sentences.length,
    paragraphs: paragraphs.length,
    readingMinutes: Math.ceil(wordList.length / 200),
  };
}

export type LineOperation = "sort" | "unique" | "trim" | "remove-empty" | "reverse" | "number";

export function changeLines(text: string, operation: LineOperation): string {
  const lines = text.split(/\r\n|\r|\n/);
  switch (operation) {
    case "sort": return lines.sort((left, right) => left.localeCompare(right)).join("\n");
    case "unique": {
      const seen = new Set<string>();
      const kept: string[] = [];
      for (const line of lines) {
        const key = line.trim();
        if (seen.has(key)) continue;
        seen.add(key);
        kept.push(line);
      }
      return kept.join("\n");
    }
    case "trim": return lines.map((line) => line.trim()).join("\n");
    case "remove-empty": return lines.filter((line) => line.trim() !== "").join("\n");
    case "reverse": return lines.reverse().join("\n");
    case "number": return lines.map((line, index) => `${index + 1}. ${line}`).join("\n");
  }
}

const LOREM_WORDS = [
  "lorem", "ipsum", "dolor", "sit", "amet", "consectetur", "adipiscing", "elit", "sed", "do",
  "eiusmod", "tempor", "incididunt", "ut", "labore", "et", "dolore", "magna", "aliqua", "enim",
  "ad", "minim", "veniam", "quis", "nostrud", "exercitation", "ullamco", "laboris", "nisi",
  "aliquip", "ex", "ea", "commodo", "consequat", "duis", "aute", "irure", "in", "reprehenderit",
  "voluptate", "velit", "esse", "cillum", "fugiat", "nulla", "pariatur", "excepteur", "sint",
  "occaecat", "cupidatat", "non", "proident", "sunt", "culpa", "qui", "officia", "deserunt",
  "mollit", "anim", "id", "est", "laborum",
];

/** Deterministic generator: the same request always gives the same text. */
function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

export function lorem(kind: "paragraphs" | "sentences" | "words", count: number, startWithLorem: boolean): string {
  const next = seededRandom(1234);
  const word = () => LOREM_WORDS[Math.floor(next() * LOREM_WORDS.length)];
  const sentence = () => {
    const parts = Array.from({ length: 6 + Math.floor(next() * 10) }, word).join(" ");
    return parts.charAt(0).toUpperCase() + parts.slice(1) + ".";
  };
  const wanted = Math.max(1, count);
  if (kind === "words") {
    const parts = Array.from({ length: wanted }, word);
    if (startWithLorem) parts.splice(0, 2, "lorem", "ipsum");
    return parts.join(" ");
  }
  if (kind === "sentences") return Array.from({ length: wanted }, sentence).join(" ");
  const paragraphs = Array.from({ length: wanted }, () =>
    Array.from({ length: 3 + Math.floor(next() * 3) }, sentence).join(" "));
  if (startWithLorem) {
    paragraphs[0] = `Lorem ipsum dolor sit amet, ${paragraphs[0].charAt(0).toLowerCase()}${paragraphs[0].slice(1)}`;
  }
  return paragraphs.join("\n\n");
}

const NAMED: Record<string, string> = {
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
};

const REVERSE: Record<string, string> = {
  "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&apos;": "'", "&nbsp;": " ",
  "&copy;": "©", "&reg;": "®", "&trade;": "™", "&hellip;": "…", "&mdash;": "—", "&ndash;": "–",
  "&laquo;": "«", "&raquo;": "»", "&euro;": "€", "&pound;": "£", "&yen;": "¥", "&deg;": "°",
  "&plusmn;": "±", "&times;": "×", "&divide;": "÷", "&larr;": "←", "&rarr;": "→", "&darr;": "↓", "&uarr;": "↑",
};

export function encodeHtmlEntities(text: string): string {
  return text.replace(/[&<>"']/g, (char) => NAMED[char]);
}

export function decodeHtmlEntities(text: string): string {
  return text.replace(/&(?:#x([0-9a-fA-F]+)|#(\d+)|[a-zA-Z][a-zA-Z0-9]*);/g, (whole, hex?: string, decimal?: string) => {
    if (hex !== undefined) return String.fromCodePoint(parseInt(hex, 16));
    if (decimal !== undefined) return String.fromCodePoint(parseInt(decimal, 10));
    const named = REVERSE[whole];
    if (named === undefined) throw new ToolError(`Unknown entity ${whole}.`, `यह एंटिटी नहीं जानते: ${whole}`);
    return named;
  });
}

export function encodeUrl(text: string, full: boolean): string {
  return full ? encodeURI(text) : encodeURIComponent(text);
}

export function decodeUrl(text: string, full: boolean): string {
  try {
    return full ? decodeURI(text) : decodeURIComponent(text);
  } catch {
    throw new ToolError("That is not valid URL-encoded text.", "यह मान्य URL-एनकोडेड टेक्स्ट नहीं है।");
  }
}
