// A JSONPath-lite evaluator. Honest subset: $ root (optional), .name or
// ['name'] properties, [index] items, [*] wildcards, and [?(@.prop op value)]
// filters over arrays or object values. Anything else — recursive descent,
// scripts, slices — is a clear unsupported-path error, never a silent miss.

type Step =
  | { kind: "name"; name: string }
  | { kind: "index"; index: number }
  | { kind: "wildcard" }
  | { kind: "filter"; prop: string; op: string; value: unknown };

const OPS = ["==", "!=", "<=", ">=", "<", ">"] as const;

class UnsupportedPathError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnsupportedPathError";
  }
}

function parsePath(raw: string): Step[] {
  let text = raw.trim();
  if (text.startsWith("$")) text = text.slice(1);
  const steps: Step[] = [];
  let at = 0;
  const peek = () => text[at];
  while (at < text.length) {
    if (peek() === ".") {
      at += 1;
      if (peek() === ".") {
        throw new UnsupportedPathError('Deep scan ".." is not supported by this path engine.');
      }
      if (peek() === "*") {
        at += 1;
        steps.push({ kind: "wildcard" });
        continue;
      }
      const start = at;
      while (at < text.length && peek() !== "." && peek() !== "[") at += 1;
      const name = text.slice(start, at);
      if (name === "") throw new UnsupportedPathError(`Empty property name at position ${start}.`);
      steps.push({ kind: "name", name });
      continue;
    }
    if (peek() === "[") {
      const close = matchBracket(text, at);
      if (close < 0) throw new UnsupportedPathError(`Unbalanced [ in the path at position ${at}.`);
      const inner = text.slice(at + 1, close).trim();
      at = close + 1;
      if (inner === "*") { steps.push({ kind: "wildcard" }); continue; }
      if (/^-?\d+$/.test(inner)) { steps.push({ kind: "index", index: Number(inner) }); continue; }
      if ((inner.startsWith("'") && inner.endsWith("'")) || (inner.startsWith('"') && inner.endsWith('"'))) {
        steps.push({ kind: "name", name: inner.slice(1, -1) });
        continue;
      }
      if (inner.startsWith("?(") && inner.endsWith(")")) {
        steps.push(parseFilter(inner.slice(2, -1).trim()));
        continue;
      }
      throw new UnsupportedPathError(`"${inner}" is not a supported bracket step (use [index], ['name'], [*] or a ?(@.prop op value) filter).`);
    }
    // A bare leading property name (no $ or dot), e.g. items[0].
    const start = at;
    while (at < text.length && peek() !== "." && peek() !== "[") at += 1;
    const name = text.slice(start, at);
    if (name === "") throw new UnsupportedPathError(`The path has an empty step at position ${start}.`);
    steps.push({ kind: "name", name });
  }
  return steps;
}

function matchBracket(text: string, open: number): number {
  let quote: string | null = null;
  for (let at = open + 1; at < text.length; at += 1) {
    const ch = text[at];
    if (quote !== null) {
      if (ch === "\\") at += 1;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"') quote = ch;
    else if (ch === "]") return at;
  }
  return -1;
}

function parseFilter(body: string): Step {
  const equals = OPS.find((op) => body.includes(op));
  if (!equals) {
    throw new UnsupportedPathError('Filters support only "@.prop op value" with ==, !=, <=, >=, < or >.');
  }
  const opIndex = body.indexOf(equals);
  const left = body.slice(0, opIndex).trim();
  const right = body.slice(opIndex + equals.length).trim();
  const propMatch = /^@\.([A-Za-z0-9_$]+)$/.exec(left);
  if (!propMatch) throw new UnsupportedPathError('The filter left side must be "@.prop".');
  let value: unknown;
  if (right === "true") value = true;
  else if (right === "false") value = false;
  else if (right === "null") value = null;
  else if (/^-?\d+(\.\d+)?$/.test(right)) value = Number(right);
  else if ((right.startsWith("'") && right.endsWith("'") && right.length >= 2)
    || (right.startsWith('"') && right.endsWith('"') && right.length >= 2)) value = right.slice(1, -1);
  else throw new UnsupportedPathError("The filter value must be a number, quoted string, true, false or null.");
  return { kind: "filter", prop: propMatch[1], op: equals, value };
}

const compare = (left: unknown, op: string, right: unknown): boolean => {
  if (typeof left === "number" && typeof right === "number") {
    return op === "==" ? left === right : op === "!=" ? left !== right
      : op === "<=" ? left <= right : op === ">=" ? left >= right
      : op === "<" ? left < right : left > right;
  }
  if (typeof left === "string" && typeof right === "string") {
    return op === "==" ? left === right : op === "!=" ? left !== right
      : op === "<=" ? left <= right : op === ">=" ? left >= right
      : op === "<" ? left < right : left > right;
  }
  return op === "==" ? left === right : op === "!=" ? left !== right : false;
};

function applyStep(matches: unknown[], step: Step): unknown[] {
  const out: unknown[] = [];
  for (const match of matches) {
    if (step.kind === "name") {
      if (match !== null && typeof match === "object" && !Array.isArray(match)
        && step.name in (match as object)) {
        out.push((match as Record<string, unknown>)[step.name]);
      }
    } else if (step.kind === "index") {
      if (Array.isArray(match) && step.index >= 0 && step.index < match.length) {
        out.push(match[step.index]);
      }
    } else if (step.kind === "wildcard") {
      if (Array.isArray(match)) out.push(...match);
      else if (match !== null && typeof match === "object") out.push(...Object.values(match as object));
    } else {
      const candidates = Array.isArray(match) ? match
        : match !== null && typeof match === "object" ? Object.values(match as object) : [];
      for (const candidate of candidates) {
        if (candidate !== null && typeof candidate === "object"
          && step.prop in (candidate as object)
          && compare((candidate as Record<string, unknown>)[step.prop], step.op, step.value)) {
          out.push(candidate);
        }
      }
    }
  }
  return out;
}

/** Evaluate the path subset; returns every match in document order. */
export function queryJsonPath(value: unknown, path: string): unknown[] {
  let matches = [value];
  for (const step of parsePath(path)) matches = applyStep(matches, step);
  return matches;
}
