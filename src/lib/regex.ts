// Pure regex evaluation for the worker. The worker wrapper applies the
// deadline; the main thread never runs a pattern from input.
import { ToolError } from "../tools/types.ts";

export const MATCH_LIMIT = 1000;

// No "v" flag: the oldest engine this build targets predates it.
const ALLOWED_FLAGS = /^([dgimsuy]*)$/;

export function compilePattern(pattern: string, flags: string): RegExp {
  if (!ALLOWED_FLAGS.test(flags)) {
    throw new ToolError("Those flags are not supported.", "ये फ़्लैग समर्थित नहीं हैं।");
  }
  try {
    return new RegExp(pattern, [...new Set(flags)].join(""));
  } catch (error) {
    const reason = error instanceof Error ? error.message : "";
    throw new ToolError(`The pattern is not valid. ${reason}`.trim(), "पैटर्न मान्य नहीं है।");
  }
}

export type RegexMatch = { index: number; text: string; groups: string[] };

export function listMatches(
  text: string,
  pattern: RegExp,
  limit = MATCH_LIMIT,
): { matches: RegexMatch[]; capped: boolean } {
  // Scan with the global flag so exec walks the whole text; a non-global
  // pattern still reports only its first match.
  const scanner = new RegExp(pattern.source, pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`);
  const matches: RegexMatch[] = [];
  let capped = false;
  let match: RegExpExecArray | null;
  while ((match = scanner.exec(text)) !== null) {
    if (matches.length >= limit) {
      capped = true;
      break;
    }
    matches.push({ index: match.index, text: match[0], groups: match.slice(1).map((group) => group ?? "") });
    if (match[0] === "") scanner.lastIndex += 1; // step past a zero-length match
    if (!pattern.global) break;
  }
  return { matches, capped };
}
