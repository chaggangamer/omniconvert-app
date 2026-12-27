// Line diff with a dynamic-programming LCS, capped so a huge paste cannot
// stall the page.
export type DiffLine = { type: "same" | "add" | "del"; text: string };

export const DIFF_LIMIT = 2000;

export function diffLines(left: string, right: string): { lines: DiffLine[]; truncated: boolean } {
  const a = left.split(/\r\n|\r|\n/);
  const b = right.split(/\r\n|\r|\n/);
  if (a.length > DIFF_LIMIT || b.length > DIFF_LIMIT) return { lines: [], truncated: true };
  const cols = b.length + 1;
  const table = new Uint32Array((a.length + 1) * cols);
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      table[i * cols + j] = a[i] === b[j]
        ? table[(i + 1) * cols + j + 1] + 1
        : Math.max(table[(i + 1) * cols + j], table[i * cols + j + 1]);
    }
  }
  const lines: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      lines.push({ type: "same", text: a[i] });
      i += 1;
      j += 1;
    } else if (table[(i + 1) * cols + j] >= table[i * cols + j + 1]) {
      lines.push({ type: "del", text: a[i] });
      i += 1;
    } else {
      lines.push({ type: "add", text: b[j] });
      j += 1;
    }
  }
  while (i < a.length) {
    lines.push({ type: "del", text: a[i] });
    i += 1;
  }
  while (j < b.length) {
    lines.push({ type: "add", text: b[j] });
    j += 1;
  }
  return { lines, truncated: false };
}

export function formatDiff(result: { lines: DiffLine[]; truncated: boolean }): string {
  if (result.truncated) return `Over ${DIFF_LIMIT} lines on one side. Split the input.`;
  return result.lines
    .map((line) => line.type === "add" ? `+ ${line.text}` : line.type === "del" ? `- ${line.text}` : `  ${line.text}`)
    .join("\n");
}
