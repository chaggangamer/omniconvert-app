// Unit conversions, number bases, percentages and time stamps.
import { ToolError } from "../tools/types.ts";

export type UnitGroup = "length" | "mass" | "data" | "time" | "speed" | "area" | "temperature";

export type Unit = { id: string; en: string; hi: string; factor: number };

export const UNIT_GROUPS: Record<UnitGroup, Unit[]> = {
  length: [
    { id: "metre", en: "metre", hi: "मीटर", factor: 1 },
    { id: "kilometre", en: "kilometre", hi: "किलोमीटर", factor: 1000 },
    { id: "centimetre", en: "centimetre", hi: "सेंटीमीटर", factor: 0.01 },
    { id: "millimetre", en: "millimetre", hi: "मिलीमीटर", factor: 0.001 },
    { id: "mile", en: "mile", hi: "मील", factor: 1609.344 },
    { id: "yard", en: "yard", hi: "यार्ड", factor: 0.9144 },
    { id: "foot", en: "foot", hi: "फ़ुट", factor: 0.3048 },
    { id: "inch", en: "inch", hi: "इंच", factor: 0.0254 },
  ],
  mass: [
    { id: "kilogram", en: "kilogram", hi: "किलोग्राम", factor: 1 },
    { id: "gram", en: "gram", hi: "ग्राम", factor: 0.001 },
    { id: "tonne", en: "tonne", hi: "टन", factor: 1000 },
    { id: "pound", en: "pound", hi: "पाउंड", factor: 0.45359237 },
    { id: "ounce", en: "ounce", hi: "औंस", factor: 0.028349523125 },
  ],
  data: [
    { id: "byte", en: "byte", hi: "बाइट", factor: 1 },
    { id: "kilobyte", en: "kilobyte (1000)", hi: "किलोबाइट (1000)", factor: 1e3 },
    { id: "megabyte", en: "megabyte (1000²)", hi: "मेगाबाइट (1000²)", factor: 1e6 },
    { id: "gigabyte", en: "gigabyte (1000³)", hi: "गीगाबाइट (1000³)", factor: 1e9 },
    { id: "kibibyte", en: "kibibyte (1024)", hi: "कीबीबाइट (1024)", factor: 1024 },
    { id: "mebibyte", en: "mebibyte (1024²)", hi: "मेबीबाइट (1024²)", factor: 1048576 },
    { id: "gibibyte", en: "gibibyte (1024³)", hi: "गीबीबाइट (1024³)", factor: 1073741824 },
  ],
  time: [
    { id: "second", en: "second", hi: "सेकंड", factor: 1 },
    { id: "minute", en: "minute", hi: "मिनट", factor: 60 },
    { id: "hour", en: "hour", hi: "घंटा", factor: 3600 },
    { id: "day", en: "day", hi: "दिन", factor: 86400 },
    { id: "week", en: "week", hi: "सप्ताह", factor: 604800 },
    { id: "year", en: "year (365.25 d)", hi: "वर्ष (365.25 दिन)", factor: 31557600 },
  ],
  speed: [
    { id: "mps", en: "metre/second", hi: "मीटर/सेकंड", factor: 1 },
    { id: "kmh", en: "kilometre/hour", hi: "किलोमीटर/घंटा", factor: 1 / 3.6 },
    { id: "mph", en: "mile/hour", hi: "मील/घंटा", factor: 0.44704 },
    { id: "knot", en: "knot", hi: "नॉट", factor: 1852 / 3600 },
  ],
  area: [
    { id: "sqm", en: "square metre", hi: "वर्ग मीटर", factor: 1 },
    { id: "hectare", en: "hectare", hi: "हेक्टेयर", factor: 1e4 },
    { id: "sqkm", en: "square kilometre", hi: "वर्ग किलोमीटर", factor: 1e6 },
    { id: "acre", en: "acre", hi: "एकड़", factor: 4046.8564224 },
    { id: "sqft", en: "square foot", hi: "वर्ग फ़ुट", factor: 0.09290304 },
  ],
  temperature: [
    { id: "celsius", en: "°C", hi: "°से", factor: 1 },
    { id: "fahrenheit", en: "°F", hi: "°फ़ै", factor: 1 },
    { id: "kelvin", en: "K", hi: "K", factor: 1 },
  ],
};

export function convertUnit(value: number, group: UnitGroup, from: string, to: string): number {
  const units = UNIT_GROUPS[group];
  const source = units.find((unit) => unit.id === from);
  const target = units.find((unit) => unit.id === to);
  if (!source || !target) throw new ToolError("Unknown unit.", "यह इकाई नहीं जानते।");
  if (group === "temperature") return convertTemperature(value, from, to);
  return value * source.factor / target.factor;
}

export function convertTemperature(value: number, from: string, to: string): number {
  const toCelsius = from === "celsius" ? value
    : from === "fahrenheit" ? (value - 32) * 5 / 9
      : value - 273.15;
  if (to === "celsius") return toCelsius;
  if (to === "fahrenheit") return toCelsius * 9 / 5 + 32;
  return toCelsius + 273.15;
}

const DIGITS = "0123456789abcdefghijklmnopqrstuvwxyz";

export function convertBase(value: string, fromBase: number, toBase: number): string {
  if (!Number.isInteger(fromBase) || fromBase < 2 || fromBase > 36 ||
    !Number.isInteger(toBase) || toBase < 2 || toBase > 36) {
    throw new ToolError("Bases 2 to 36 are supported.", "2 से 36 तक के आधार चलते हैं।");
  }
  const clean = value.trim().replace(/[\s_]/g, "").toLowerCase();
  if (clean === "" || clean === "-") throw new ToolError("Enter a number first.", "पहले कोई संख्या लिखें।");
  const negative = clean.startsWith("-");
  const digits = negative ? clean.slice(1) : clean;
  let big = 0n;
  for (const char of digits) {
    const digit = DIGITS.indexOf(char);
    if (digit < 0 || digit >= fromBase) {
      throw new ToolError(`"${char}" is not a digit in base ${fromBase}.`, `"${char}" आधार ${fromBase} का अंक नहीं है।`);
    }
    big = big * BigInt(fromBase) + BigInt(digit);
  }
  const text = big.toString(toBase);
  return negative ? `-${text}` : text;
}

export function percentage(mode: "of" | "share" | "change", a: number, b: number): number {
  if (mode === "of") return a / 100 * b;
  if (mode === "share") {
    if (b === 0) throw new ToolError("Cannot divide by zero.", "शून्य से भाग नहीं होता।");
    return a / b * 100;
  }
  if (a === 0) throw new ToolError("Cannot divide by zero.", "शून्य से भाग नहीं होता।");
  return (b - a) / a * 100;
}

/** Accepts unix seconds, unix milliseconds or an ISO date string. */
export function parseWhen(text: string): Date {
  const clean = text.trim();
  if (/^-?\d+$/.test(clean)) {
    const number = Number(clean);
    // Ten digits or fewer is seconds; more is milliseconds.
    const millis = Math.abs(number) >= 1e11 ? number : number * 1000;
    const date = new Date(millis);
    if (Number.isNaN(date.getTime())) throw new ToolError("That number is out of range.", "यह संख्या सीमा से बाहर है।");
    return date;
  }
  const date = new Date(clean);
  if (Number.isNaN(date.getTime())) throw new ToolError("That is not a date or a timestamp.", "यह तारीख़ या टाइमस्टैम्प नहीं है।");
  return date;
}

export const TIME_ZONES = [
  "UTC", "Asia/Kolkata", "Asia/Karachi", "Asia/Tokyo", "Asia/Dubai",
  "Europe/London", "Europe/Berlin", "America/New_York", "America/Los_Angeles", "Australia/Sydney",
];

export function describeWhen(date: Date, timeZone: string, lang: "en" | "hi"): string[] {
  const inZone = new Intl.DateTimeFormat(lang === "hi" ? "hi-IN" : "en-GB", {
    timeZone, dateStyle: "full", timeStyle: "long",
  }).format(date);
  return [
    `ISO (UTC): ${date.toISOString()}`,
    `Unix s: ${Math.floor(date.getTime() / 1000)}`,
    `Unix ms: ${date.getTime()}`,
    `${timeZone}: ${inZone}`,
  ];
}

function daysInMonth(year: number, monthIndex: number): number {
  return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
}

export function dateDiff(from: Date, to: Date): { days: number; hours: number; minutes: number; calendar: string } {
  const span = to.getTime() - from.getTime();
  const earlier = span <= 0 ? to : from;
  const later = span <= 0 ? from : to;
  let years = later.getUTCFullYear() - earlier.getUTCFullYear();
  let months = later.getUTCMonth() - earlier.getUTCMonth();
  let days = later.getUTCDate() - earlier.getUTCDate();
  if (days < 0) {
    months -= 1;
    days += daysInMonth(later.getUTCFullYear(), later.getUTCMonth() - 1);
  }
  if (months < 0) {
    years -= 1;
    months += 12;
  }
  const absolute = Math.abs(span);
  return {
    days: Math.floor(absolute / 86400000),
    hours: Math.floor(absolute / 3600000),
    minutes: Math.floor(absolute / 60000),
    calendar: `${years}y ${months}m ${days}d`,
  };
}
