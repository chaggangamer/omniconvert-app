// Batch: numbers, units, colours and time. Pure and instant; live.
import {
  contrastRatio, parseColor, toHexRgb, toHslString, toRgbString, type Rgb,
} from "../lib/color.ts";
import {
  UNIT_GROUPS, convertBase, convertUnit, dateDiff, describeWhen,
  parseWhen, percentage, TIME_ZONES, type UnitGroup,
} from "../lib/quantity.ts";
import { choice, num, opts, str } from "./helpers.ts";
import { ToolError } from "./types.ts";
import type { Input, Option, Tool } from "./types.ts";

const VALUE = { en: "Value", hi: "मान" };
const FROM = { en: "From", hi: "से" };
const TO = { en: "To", hi: "तक" };
const MODE = { en: "Mode", hi: "मोड" };

const textOut = (text: string) => ({ kind: "text", text } as const);

const GROUPS = opts([
  ["length", "Length", "लंबाई"], ["mass", "Mass", "भार"], ["data", "Data size", "डेटा आकार"],
  ["time", "Time span", "समय अंतराल"], ["speed", "Speed", "गति"], ["area", "Area", "क्षेत्रफल"],
  ["temperature", "Temperature", "तापमान"],
]);

const unitOptions = (values: Input): Option[] => {
  const group = (choice(values, "group", "length")) as UnitGroup;
  return (UNIT_GROUPS[group] ?? UNIT_GROUPS.length).map((unit) => ({
    value: unit.id, label: { en: unit.en, hi: unit.hi },
  }));
};

const ZONES = opts(TIME_ZONES.map((zone) => [zone, zone, zone] as [string, string, string]));

export const numberTools: Tool[] = [
  {
    id: "timestamp",
    name: { en: "Timestamp", hi: "टाइमस्टैम्प" },
    summary: { en: "Unix seconds or ms in, readable dates out, in your pick of zones.", hi: "यूनिक्स सेकंड/मिलीसेकंड से पढ़ने योग्य तारीख़, चुने हुए समय क्षेत्र में।" },
    category: "design",
    input: ["text"], output: ["text"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    fields: [
      { type: "text", id: "when", label: { en: "Timestamp or date", hi: "टाइमस्टैम्प या तारीख़" }, placeholder: "1765432100 or 2025-12-11T10:30" },
      { type: "select", id: "zone", label: { en: "Time zone", hi: "समय क्षेत्र" }, default: "UTC", options: ZONES },
    ],
    run: (values, context) =>
      textOut(describeWhen(parseWhen(str(values, "when")), choice(values, "zone", "UTC"), context.lang).join("\n")),
  },
  {
    id: "date-diff",
    name: { en: "Date difference", hi: "तारीख़ का अंतर" },
    summary: { en: "Days, hours, minutes and a calendar breakdown between two dates.", hi: "दो तारीख़ों के बीच दिन, घंटे, मिनट और कैलेंडर हिसाब।" },
    category: "design",
    input: ["text"], output: ["text"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    fields: [
      { type: "text", id: "from", label: { en: "From", hi: "से" }, placeholder: "2025-01-01" },
      { type: "text", id: "to", label: { en: "To", hi: "तक" }, placeholder: "2026-01-01" },
    ],
    run: (values) => {
      const span = dateDiff(parseWhen(str(values, "from")), parseWhen(str(values, "to")));
      return textOut(`Days: ${span.days}\nHours: ${span.hours}\nMinutes: ${span.minutes}\nCalendar: ${span.calendar}`);
    },
  },
  {
    id: "color-convert",
    name: { en: "Color convert", hi: "रंग बदलें" },
    summary: { en: "Hex, rgb() and hsl() for one colour, however you write it.", hi: "एक रंग का hex, rgb() और hsl(), जैसे भी लिखें।" },
    category: "design",
    input: ["text"], output: ["text"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    fields: [
      { type: "text", id: "color", label: { en: "Colour", hi: "रंग" }, placeholder: "#22d3ee or rgb(34,211,238)" },
    ],
    run: (values) => {
      const color = parseColor(str(values, "color"));
      return textOut([toHexRgb(color), toRgbString(color), toHslString(color)].join("\n"));
    },
  },
  {
    id: "contrast-check",
    name: { en: "Contrast check", hi: "कंट्रास्ट जाँच" },
    summary: { en: "WCAG 2 contrast ratio between two colours, with the pass marks.", hi: "दो रंगों का WCAG 2 अनुपात और पास/फेल।" },
    category: "design",
    input: ["text"], output: ["text"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    fields: [
      { type: "text", id: "first", label: { en: "First colour", hi: "पहला रंग" }, placeholder: "#111827" },
      { type: "text", id: "second", label: { en: "Second colour", hi: "दूसरा रंग" }, placeholder: "#f8fafc" },
    ],
    run: (values) => {
      const first = parseColor(str(values, "first"));
      const second = parseColor(str(values, "second"));
      const ratio = contrastRatio(first, second);
      const mark = (needed: number) => ratio >= needed ? "pass" : "fail";
      return textOut([
        `Ratio: ${Math.round(ratio * 100) / 100}:1`,
        `AA normal (4.5): ${mark(4.5)}   AA large (3): ${mark(3)}`,
        `AAA normal (7): ${mark(7)}   AAA large (4.5): ${mark(4.5)}`,
      ].join("\n"));
    },
  },
  {
    id: "base-convert",
    name: { en: "Number base", hi: "संख्या आधार" },
    summary: { en: "Between bases 2 and 36, with BigInt so long numbers stay exact.", hi: "2 से 36 आधार के बीच, BigInt से बड़ी संख्याएँ सटीक।" },
    category: "dev",
    input: ["text"], output: ["text"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    fields: [
      { type: "text", id: "value", label: VALUE, placeholder: "ff or 255" },
      { type: "number", id: "from", label: FROM, default: 10, min: 2, max: 36 },
      { type: "number", id: "to", label: TO, default: 16, min: 2, max: 36 },
    ],
    run: (values) => textOut(convertBase(str(values, "value"),
      num(values, "from", 10), num(values, "to", 16))),
  },
  {
    id: "unit-convert",
    name: { en: "Unit convert", hi: "इकाई बदलें" },
    summary: { en: "Length, mass, data, time, speed, area and temperature.", hi: "लंबाई, भार, डेटा, समय, गति, क्षेत्रफल और तापमान।" },
    category: "design",
    input: ["text"], output: ["text"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    fields: [
      { type: "number", id: "value", label: VALUE, default: 1 },
      { type: "select", id: "group", label: { en: "Category", hi: "श्रेणी" }, default: "length", options: GROUPS },
      { type: "select", id: "from", label: FROM, default: "metre", options: [], optionsFrom: unitOptions },
      { type: "select", id: "to", label: TO, default: "foot", options: [], optionsFrom: unitOptions },
    ],
    run: (values) => {
      const result = convertUnit(num(values, "value", 1),
        choice(values, "group", "length") as UnitGroup,
        choice(values, "from", "metre"), choice(values, "to", "foot"));
      return textOut(String(Math.round(result * 1e10) / 1e10));
    },
  },
  {
    id: "percentage",
    name: { en: "Percentage", hi: "प्रतिशत" },
    summary: { en: "X% of Y, X as a share of Y, or the change between two values.", hi: "Y का X%, Y में X का हिस्सा, या दो मानों का बदलाव।" },
    category: "design",
    input: ["text"], output: ["text"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    fields: [
      {
        type: "select", id: "mode", label: MODE, default: "of",
        options: opts([
          ["of", "What is A% of B", "B का A% कितना"],
          ["share", "A is what % of B", "B में A कितने %"],
          ["change", "Change from A to B", "A से B तक बदलाव"],
        ]),
      },
      { type: "number", id: "a", label: { en: "A", hi: "A" }, default: 10 },
      { type: "number", id: "b", label: { en: "B", hi: "B" }, default: 100 },
    ],
    run: (values) => textOut(String(percentage(choice(values, "mode", "of") as "of" | "share" | "change",
      num(values, "a", 0), num(values, "b", 0)))),
  },
  {
    id: "color-blind",
    name: { en: "Color blindness check", hi: "रंग अंधेपन जाँच" },
    summary: {
      en: "One colour or a palette as a colour-blind viewer sees it, with WCAG contrast before and after.",
      hi: "एक रंग या पैलेट रंग-अंध दृष्टि में कैसा दिखे, पहले-बाद का WCAG कंट्रास्ट।",
    },
    category: "design",
    input: ["text"], output: ["text"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    fields: [
      { type: "textarea", id: "colors", label: { en: "Colours (one per line)", hi: "रंग (हर लाइन में एक)" }, placeholder: "#22d3ee\n#3b82f6" },
      {
        type: "select", id: "type", label: { en: "Deficiency", hi: "दोष" }, default: "all",
        options: opts([
          ["all", "All three", "तीनों"],
          ["protanopia", "Protanopia (red weak)", "प्रोटैनोपिया (लाल कमज़ोर)"],
          ["deuteranopia", "Deuteranopia (green weak)", "ड्यूटरैनोपिया (हरा कमज़ोर)"],
          ["tritanopia", "Tritanopia (blue weak)", "ट्राइटैनोपिया (नीला कमज़ोर)"],
        ]),
      },
    ],
    run: (values) => textOut(colorBlindReport(str(values, "colors"), choice(values, "type", "all"))),
  },
];

// ---- Colour-blind simulation (Machado, Oliveira and Fernandes 2009, full
// severity) applied in sRGB space, plus WCAG contrast before and after. ----

type ColorBlindType = "protanopia" | "deuteranopia" | "tritanopia";

const BLIND_MATRICES: Record<ColorBlindType, [number, number, number][]> = {
  protanopia: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  deuteranopia: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.011820, 0.042940, 0.968881],
  ],
  tritanopia: [
    [1.255528, -0.076749, -0.178779],
    [-0.078411, 0.930809, 0.147602],
    [0.004733, 0.691367, 0.303900],
  ],
};

const BLIND_TYPES: ColorBlindType[] = ["protanopia", "deuteranopia", "tritanopia"];

function simulateColorBlind(color: Rgb, type: ColorBlindType): Rgb {
  const matrix = BLIND_MATRICES[type];
  const clamp = (value: number) => Math.max(0, Math.min(255, Math.round(value)));
  return {
    r: clamp(matrix[0][0] * color.r + matrix[0][1] * color.g + matrix[0][2] * color.b),
    g: clamp(matrix[1][0] * color.r + matrix[1][1] * color.g + matrix[1][2] * color.b),
    b: clamp(matrix[2][0] * color.r + matrix[2][1] * color.g + matrix[2][2] * color.b),
    a: color.a,
  };
}

const WHITE: Rgb = { r: 255, g: 255, b: 255, a: 1 };
const BLACK: Rgb = { r: 0, g: 0, b: 0, a: 1 };
const ratio2 = (first: Rgb, second: Rgb) => contrastRatio(first, second).toFixed(2);

function colorBlindReport(raw: string, type: string): string {
  // One colour per line: rgb() itself contains commas, so commas never split.
  const entries = raw.split("\n").map((part) => part.trim()).filter((part) => part !== "");
  if (entries.length === 0) {
    throw new ToolError("Enter at least one colour.", "कम से कम एक रंग लिखें।");
  }
  const blocks = entries.map((entry) => {
    const original = parseColor(entry);
    const types = BLIND_TYPES.includes(type as ColorBlindType) ? [type as ColorBlindType] : BLIND_TYPES;
    const white = ratio2(original, WHITE);
    const black = ratio2(original, BLACK);
    const lines = types.map((kind) => {
      const seen = simulateColorBlind(original, kind);
      return `  ${kind}: ${toHexRgb(seen)} `
        + `(white ${white} -> ${ratio2(seen, WHITE)}, black ${black} -> ${ratio2(seen, BLACK)})`;
    });
    return [toHexRgb(original), ...lines].join("\n");
  });
  return blocks.join("\n\n") + "\n";
}
