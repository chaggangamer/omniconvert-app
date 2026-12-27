// Lookup for the string tables. Everything user-visible goes through here so
// both languages stay in step.
import { en, type StringKey } from "./en.ts";
import { hi } from "./hi.ts";

export type { StringKey };

export type Lang = "en" | "hi";

/** A user-visible string in both languages. */
export type Text = { en: string; hi: string };

function fillValue(value: string, params?: Record<string, string | number>): string {
  if (!params) return value;
  return value.replace(/\{(\w+)\}/g, (match, name: string) =>
    params[name] === undefined ? match : String(params[name]));
}

/** Translate a shell string. Missing Hindi falls back to English. */
export function t(lang: Lang, key: StringKey, params?: Record<string, string | number>): string {
  const value = lang === "hi" ? hi[key] ?? en[key] : en[key];
  return fillValue(value, params);
}

/** Pick a language for a bilingual tool string. */
export function pick(lang: Lang, text: Text): string {
  return lang === "hi" && text.hi ? text.hi : text.en;
}

/** Fill `{name}` placeholders in both languages of a tool string. */
export function fill(text: Text, params: Record<string, string | number>): Text {
  return { en: fillValue(text.en, params), hi: fillValue(text.hi, params) };
}
