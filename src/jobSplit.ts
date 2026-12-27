import type { LocalOperation } from "./backend";

// These operations combine every input into one output, so they stay one job.
const combined: LocalOperation[] = ["archive", "pdf-merge", "video-concat"];

// Every other operation treats files one by one. A separate job per file means
// one bad file cannot fail the rest, and each file gets its own status.
export function splitInputs(operation: LocalOperation, inputs: string[]): string[][] {
  if (combined.includes(operation) || inputs.length < 2) return [inputs];
  return inputs.map((input) => [input]);
}
