// Resource guards: archive expansion limits, safe entry names, and
// prototype-pollution-safe object merging.

export const ARCHIVE_LIMITS = {
  maxEntries: 20_000,
  maxTotalBytes: 4 * 1024 * 1024 * 1024, // 4 GiB expanded
  maxEntryBytes: 1 * 1024 * 1024 * 1024, // 1 GiB per entry
  maxRatio: 200, // expanded : compressed
} as const;

export type ArchiveEntryInfo = {
  name: string;
  size: number; // expanded bytes, as declared
  compressedSize: number;
  symlink: boolean;
};

export type ArchiveCheck =
  | { ok: true }
  | { ok: false; reason: "traversal" | "symlink" | "entry-count" | "entry-size" | "total-size" | "ratio" };

/**
 * Check one archive entry against the expansion limits. `seenEntries` and
 * `seenTotalBytes` carry the running totals; a compressedSize of 0 (streamed
 * entry) skips the ratio check. Callers stop at the first refusal and show
 * the reason to the user.
 */
export function checkArchiveEntry(
  entry: ArchiveEntryInfo,
  seenEntries: number,
  seenTotalBytes: number,
  limits: typeof ARCHIVE_LIMITS = ARCHIVE_LIMITS,
): ArchiveCheck {
  if (!safeEntryName(entry.name)) return { ok: false, reason: "traversal" };
  if (entry.symlink) return { ok: false, reason: "symlink" };
  if (seenEntries + 1 > limits.maxEntries) return { ok: false, reason: "entry-count" };
  if (entry.size > limits.maxEntryBytes) return { ok: false, reason: "entry-size" };
  if (seenTotalBytes + entry.size > limits.maxTotalBytes) return { ok: false, reason: "total-size" };
  if (entry.compressedSize > 0 && entry.size / entry.compressedSize > limits.maxRatio) {
    return { ok: false, reason: "ratio" };
  }
  return { ok: true };
}

/**
 * True when a path is safe to write: no absolute forms, no traversal, no
 * Windows drive or UNC prefixes, no empty segments to exploit.
 */
export function safeEntryName(name: string): boolean {
  if (!name || name.endsWith("/")) return false;
  if (/^([a-zA-Z]:|\\\\|\/)/.test(name)) return false;
  const segments = name.split("/");
  for (const segment of segments) {
    if (segment === "" || segment === "." || segment === "..") return false;
    // Control characters and NUL have no business in an archive path.
    if (/[\u0000-\u001f]/.test(segment)) return false;
  }
  return true;
}

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

/**
 * Merge `source` into `target`, skipping keys that could reach Object.prototype
 * or a constructor. Values are copied as plain data; parsed JSON input is
 * expected to be plain objects, arrays and primitives.
 */
export function mergePlain(target: Record<string, unknown>, source: unknown): Record<string, unknown> {
  if (source === null || typeof source !== "object" || Array.isArray(source)) return target;
  const record = source as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (FORBIDDEN_KEYS.has(key)) continue;
    const value = record[key];
    if (value !== null && typeof value === "object" && !Array.isArray(value)) {
      const nested = target[key];
      const base = nested !== null && typeof nested === "object" && !Array.isArray(nested)
        ? (nested as Record<string, unknown>)
        : {};
      target[key] = mergePlain(base, value);
    } else {
      target[key] = value;
    }
  }
  return target;
}

/**
 * Parse JSON and deep-freeze the result so later mutation (and any merge
 * confusion) cannot change an already-rendered tree. Throws on invalid JSON
 * like JSON.parse.
 */
export function jsonSafeParse(text: string): unknown {
  const parsed: unknown = JSON.parse(text);
  return deepFreeze(parsed);
}

function deepFreeze(value: unknown): unknown {
  if (value === null || typeof value !== "object") return value;
  Object.freeze(value);
  for (const key of Object.keys(value as Record<string, unknown>)) {
    deepFreeze((value as Record<string, unknown>)[key]);
  }
  return value;
}
