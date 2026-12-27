// Coercions for tool input values, and small builders for tool definitions.
import type { Input, Option } from "./types.ts";

/** Build select options from [value, en, hi] rows. */
export function opts(pairs: [string, string, string][]): Option[] {
  return pairs.map(([value, en, hi]) => ({ value, label: { en, hi } }));
}

export function str(values: Input, id: string): string {
  return typeof values[id] === "string" ? values[id] as string : "";
}

export function choice(values: Input, id: string, fallback: string): string {
  const value = values[id];
  return typeof value === "string" && value !== "" ? value : fallback;
}

export function num(values: Input, id: string, fallback: number): number {
  const value = values[id];
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export function flag(values: Input, id: string): boolean {
  return values[id] === true;
}

export function fileOf(values: Input, id: string): File | null {
  const value = values[id];
  return value instanceof File ? value : null;
}

export function filesOf(values: Input, id: string): File[] {
  const value = values[id];
  return Array.isArray(value) ? value.filter((item) => item instanceof File) : [];
}
