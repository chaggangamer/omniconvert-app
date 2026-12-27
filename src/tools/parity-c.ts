// Parity-wave batch C (lane-4): file detection, IPv4 subnets, number words,
// Roman numerals and chmod. File detection reuses src/lib/sniff.ts; the rest
// is plain arithmetic over small tables.
import { sniff } from "../lib/sniff.ts";
import { choice, fileOf, opts, str } from "./helpers.ts";
import { ToolError, type Input, type Tool } from "./types.ts";

const INPUT = { en: "Input", hi: "इनपुट" };

const textOut = (text: string, fileName: string) => ({ kind: "text" as const, text, fileName });

const DETECT_ACCEPT = ["bin", "dat", "jpg", "jpeg", "png", "gif", "bmp", "ico", "tiff", "webp", "wav", "pdf", "zip", "7z", "gz", "ogg", "flac", "mp3", "m4a", "mp4", "wasm", "mobi"];

/** Hex text ("AB CD", "abcd", "0xab") into bytes; throws on junk. */
function parseHex(text: string): Uint8Array {
  const clean = text.replace(/0x/gi, "").replace(/[\s:,-]/g, "");
  if (clean.length === 0 || clean.length % 2 !== 0 || /[^0-9a-f]/i.test(clean)) {
    throw new ToolError("That is not valid hex: use pairs like 25 50 44 46.", "यह मान्य हेक्स नहीं है: 25 50 44 46 जैसे जोड़े लिखें।");
  }
  const bytes = new Uint8Array(clean.length / 2);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = parseInt(clean.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

const firstBytes = (bytes: Uint8Array): string =>
  Array.from(bytes.subarray(0, 16), (byte) => byte.toString(16).padStart(2, "0").toUpperCase()).join(" ");

const ipToInt = (parts: number[]): number => ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;

const intToIp = (value: number): string =>
  [(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255].join(".");

/** IPv4 CIDR maths for one address; throws on bad input. */
function subnetOf(address: string): string[] {
  const match = /^\s*(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?:\s*\/\s*(\d{1,2}))?\s*$/.exec(address);
  if (!match) {
    throw new ToolError("Enter a valid IPv4 address, with an optional /prefix (192.168.1.130/26).",
      "मान्य IPv4 पता लिखें, /प्रीफ़िक्स के साथ (192.168.1.130/26)।");
  }
  const octets = match.slice(1, 5).map(Number);
  if (octets.some((octet) => octet > 255)) {
    throw new ToolError("Enter a valid IPv4 address: each octet is 0-255.", "मान्य IPv4 पता लिखें: हर ऑक्टेट 0-255 है।");
  }
  const prefix = match[5] === undefined ? 32 : Number(match[5]);
  if (prefix > 32) {
    throw new ToolError("The prefix must be 0-32.", "प्रीफ़िक्स 0-32 होता है।");
  }
  const ip = ipToInt(octets);
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  const network = (ip & mask) >>> 0;
  const broadcast = (network | (~mask >>> 0)) >>> 0;
  const usable = prefix >= 31 ? (prefix === 31 ? 2 : 1) : 2 ** (32 - prefix) - 2;
  const first = prefix <= 30 ? network + 1 : network;
  const last = prefix <= 30 ? broadcast - 1 : broadcast;
  const firstOctet = octets[0];
  const klass = firstOctet === 0 ? "reserved" : firstOctet === 127 ? "A (loopback)"
    : firstOctet < 128 ? "A" : firstOctet < 192 ? "B" : firstOctet < 224 ? "C"
    : firstOctet < 240 ? "D (multicast)" : "E (reserved)";
  const privateNet = firstOctet === 10 || firstOctet === 127
    || (firstOctet === 172 && octets[1] >= 16 && octets[1] <= 31)
    || (firstOctet === 192 && octets[1] === 168)
    || (firstOctet === 169 && octets[1] === 254);
  return [
    `address: ${intToIp(ip)}/${prefix}`,
    `network: ${intToIp(network)}`,
    `broadcast: ${intToIp(broadcast)}`,
    `mask: ${intToIp(mask)}`,
    `wildcard: ${intToIp(~mask >>> 0)}`,
    `first host: ${intToIp(first)}`,
    `last host: ${intToIp(last)}`,
    `hosts: ${usable} usable addresses`,
    `class: ${klass}`,
    `scope: ${privateNet ? "private" : "public"}`,
  ];
}

// ---- number words ----------------------------------------------------------

const EN_ONES = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
  "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const EN_TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const EN_SCALES = ["", " thousand", " million", " billion"];

const HI_WORDS = ["शून्य", "एक", "दो", "तीन", "चार", "पाँच", "छह", "सात", "आठ", "नौ", "दस",
  "ग्यारह", "बारह", "तेरह", "चौदह", "पंद्रह", "सोलह", "सत्रह", "अठारह", "उन्नीस", "बीस",
  "इक्कीस", "बाईस", "तेईस", "चौबीस", "पच्चीस", "छब्बीस", "सत्ताईस", "अट्ठाईस", "उनतीस", "तीस",
  "इकतीस", "बत्तीस", "तैंतीस", "चौंतीस", "पैंतीस", "छत्तीस", "सैंतीस", "अड़तीस", "उनतालीस", "चालीस",
  "इकतालीस", "बयालीस", "तैंतालीस", "चवालीस", "पैंतालीस", "छियालीस", "सैंतालीस", "अड़तालीस", "उनचास", "पचास",
  "इक्यावन", "बावन", "तिरपन", "चौवन", "पचपन", "छप्पन", "सत्तावन", "अट्ठावन", "उनसठ", "साठ",
  "इकसठ", "बासठ", "तिरसठ", "चौंसठ", "पैंसठ", "छियासठ", "सड़सठ", "अड़सठ", "उनहत्तर", "सत्तर",
  "इकहत्तर", "बहत्तर", "तिहत्तर", "चौहत्तर", "पचहत्तर", "छिहत्तर", "सतहत्तर", "अठहत्तर", "उन्यासी", "अस्सी",
  "इक्यासी", "बयासी", "तिरासी", "चौरासी", "पचासी", "छियासी", "सत्तासी", "अट्ठासी", "नवासी", "नब्बे",
  "इक्यानवे", "बानवे", "तिरानवे", "चौरानवे", "पचानवे", "छियानवे", "सत्तानवे", "अट्ठानवे", "निन्यानवे"];

const INDIAN_SCALES_EN = ["", " thousand", " lakh", " crore", " arab", " kharab"];
const INDIAN_SCALES_HI = ["", " हज़ार", " लाख", " करोड़", " अरब", " खरब"];
const INTERNATIONAL_SCALES_HI = ["", " हज़ार", " मिलियन", " बिलियन"];

/** 1-99 in words; English builds compounds, Hindi reads the table. */
function below100(value: number, hi: boolean): string {
  if (hi) return HI_WORDS[value];
  if (value < 20) return EN_ONES[value];
  const tens = EN_TENS[Math.floor(value / 10)];
  const rest = value % 10;
  return rest === 0 ? tens : `${tens}-${EN_ONES[rest]}`;
}

function below1000(value: number, hi: boolean): string {
  const hundreds = Math.floor(value / 100);
  const rest = value % 100;
  if (hundreds === 0) return below100(value, hi);
  const head = hi ? `${HI_WORDS[hundreds]} सौ` : `${EN_ONES[hundreds]} hundred`;
  return rest === 0 ? head : `${head} ${below100(rest, hi)}`;
}

/** English or Hindi words for 0..999,999,999,999 with the chosen grouping. */
function numberWords(value: number, lang: string, grouping: string): string {
  const hi = lang === "hi";
  const negative = value < 0;
  const n = Math.abs(value);
  const zero = hi ? "शून्य" : "zero";
  const minus = hi ? "माइनस" : "minus";
  const cap = grouping === "indian" ? 9999999999999 : 999999999999;
  if (n > cap) throw new ToolError("That number is too large for words here (up to 999 billion / 99 kharab).",
    "यह संख्या यहाँ बहुत बड़ी है (999 बिलियन / 99 खरब तक)।");
  if (n === 0) return zero;
  const groups: number[] = [];
  const scales = grouping === "indian"
    ? (hi ? INDIAN_SCALES_HI : INDIAN_SCALES_EN)
    : (hi ? INTERNATIONAL_SCALES_HI : EN_SCALES);
  if (grouping === "indian") {
    // First group of 3 from the right, then pairs.
    groups.push(n % 1000);
    let rest = Math.floor(n / 1000);
    while (rest > 0) { groups.push(rest % 100); rest = Math.floor(rest / 100); }
  } else {
    let rest = n;
    while (rest > 0) { groups.push(rest % 1000); rest = Math.floor(rest / 1000); }
  }
  const parts: string[] = [];
  for (let index = groups.length - 1; index >= 0; index -= 1) {
    if (groups[index] === 0) continue;
    const scale = index < scales.length ? scales[index] : ` *10^${grouping === "indian" ? 3 + index * 2 : index * 3}`;
    parts.push(`${below1000(groups[index], hi)}${scale}`);
  }
  const words = parts.join(", ");
  return negative ? `${minus} ${words}` : words;
}

// ---- roman numerals --------------------------------------------------------

const ROMAN_PAIRS: [number, string][] = [
  [1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"],
  [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"],
];

const ROMAN_VALUES: Record<string, number> = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };

function toRoman(value: number): string {
  if (!Number.isInteger(value) || value < 1 || value > 3999) {
    throw new ToolError("Roman numerals here cover 1 to 3999.", "रोमन अंक यहाँ 1 से 3999 तक हैं।");
  }
  let rest = value;
  let out = "";
  for (const [amount, glyph] of ROMAN_PAIRS) {
    while (rest >= amount) { out += glyph; rest -= amount; }
  }
  return out;
}

function fromRoman(text: string): number {
  const upper = text.toUpperCase();
  let total = 0;
  for (let index = 0; index < upper.length; index += 1) {
    const value = ROMAN_VALUES[upper[index]];
    if (value === undefined) {
      throw new ToolError(`"${text}" is not a valid Roman numeral.`, `"${text}" मान्य रोमन अंक नहीं है।`);
    }
    const next = index + 1 < upper.length ? ROMAN_VALUES[upper[index + 1]] : 0;
    total += value < next ? -value : value;
  }
  // Canonical check: a re-encoding must reproduce the input, so "IIII" fails.
  if (total < 1 || total > 3999 || toRoman(total) !== upper) {
    throw new ToolError(`"${text}" is not a valid Roman numeral.`, `"${text}" मान्य रोमन अंक नहीं है।`);
  }
  return total;
}

// ---- chmod -----------------------------------------------------------------

const PERM = (digit: number): string =>
  (digit & 4 ? "r" : "") + (digit & 2 ? "w" : "") + (digit & 1 ? "x" : "");

/** Full 9-character symbolic string plus the ugo form for a mode. */
function chmodSymbolic(digits: number[]): { symbolic: string; ugo: string } {
  const padded = digits.length === 3 ? [0, ...digits] : digits;
  const [special, owner, group, other] = padded;
  const triple = (digit: number, specialChar: string): string => {
    let out = "";
    out += digit & 4 ? "r" : "-";
    out += digit & 2 ? "w" : "-";
    out += digit & 1 ? specialChar : "-";
    return out;
  };
  // s/S on the owner and group triples (setuid/setgid), t/T on other (sticky);
  // lower case when the execute bit sits underneath.
  const symbolic = triple(owner, (special & 4) !== 0 ? (owner & 1 ? "s" : "S") : "x")
    + triple(group, (special & 2) !== 0 ? (group & 1 ? "s" : "S") : "x")
    + triple(other, (special & 1) !== 0 ? (other & 1 ? "t" : "T") : "x");
  const ownerPerm = PERM(owner);
  const groupPerm = PERM(group);
  const otherPerm = PERM(other);
  const ugo = groupPerm === otherPerm
    ? `u=${ownerPerm},go=${groupPerm}`
    : `u=${ownerPerm},g=${groupPerm},o=${otherPerm}`;
  const suffixes: string[] = [];
  if (special & 4 || special & 2) suffixes.push("+s");
  if (special & 1) suffixes.push("+t");
  return { symbolic, ugo: suffixes.length > 0 ? `${ugo},${suffixes.join(",")}` : ugo };
}

function chmodFromSymbolic(text: string): { digits: number[]; symbolic: string; ugo: string } {
  const chars = text.split("");
  const digitOf = (read: string, write: string, exec: string): number => {
    let value = 0;
    if (read === "r") value += 4;
    if (write === "w") value += 2;
    if (exec === "x" || exec === "s" || exec === "t") value += 1;
    return value;
  };
  const expected = "rwxrwxrwx".split("");
  for (let index = 0; index < 9; index += 1) {
    const allowed = new Set([expected[index], "-", index === 2 || index === 5 ? "sS" : "", index === 8 ? "tT" : ""].join("").split(""));
    if (!allowed.has(chars[index])) {
      throw new ToolError(`"${text}" is not a valid symbolic mode.`, `"${text}" मान्य सिंबॉलिक मोड नहीं है।`);
    }
  }
  const owner = digitOf(chars[0], chars[1], chars[2]);
  const group = digitOf(chars[3], chars[4], chars[5]);
  const other = digitOf(chars[6], chars[7], chars[8]);
  const special = (chars[2] === "s" || chars[2] === "S" ? 4 : 0)
    + (chars[5] === "s" || chars[5] === "S" ? 2 : 0)
    + (chars[8] === "t" || chars[8] === "T" ? 1 : 0);
  const digits = special > 0 ? [special, owner, group, other] : [owner, group, other];
  const octal = digits.join("");
  const rebuilt = chmodSymbolic(digits);
  return { digits, symbolic: rebuilt.symbolic, ugo: rebuilt.ugo, ...{ octal } };
}

export const parityToolsC: Tool[] = [
  {
    id: "file-detect",
    name: { en: "File type detector", hi: "फ़ाइल प्रकार पहचानें" },
    summary: {
      en: "Names a file type from its magic bytes, not its name. Paste a hex header or pick a small file.",
      hi: "फ़ाइल का प्रकार मैजिक बाइट से बताता है, नाम से नहीं। हेक्स हेडर चिपकाएँ या छोटी फ़ाइल चुनें।",
    },
    category: "dev",
    input: ["file"], output: ["text"],
    engine: "browser", runsIn: "browser", network: false, status: "ready",
    accepts: DETECT_ACCEPT,
    fields: [
      { type: "file", id: "file", label: { en: "File (optional)", hi: "फ़ाइल (वैकल्पिक)" }, accept: DETECT_ACCEPT },
      { type: "textarea", id: "hex", label: { en: "Hex header (optional)", hi: "हेक्स हेडर (वैकल्पिक)" }, placeholder: "25 50 44 46 2d" },
    ],
    memory: (values: Input) => (fileOf(values, "file")?.size ?? 0) * 2 + 4096,
    run: async (values, context) => {
      const hex = str(values, "hex").trim();
      const file = fileOf(values, "file");
      let bytes: Uint8Array;
      let origin: string;
      if (hex !== "") {
        bytes = parseHex(hex);
        origin = "pasted hex";
      } else if (file) {
        bytes = new Uint8Array(await file.arrayBuffer());
        if (context.signal.aborted) throw new DOMException("Cancelled", "AbortError");
        origin = file.name;
      } else {
        throw new ToolError("Paste a hex header or choose a file first.", "पहले हेक्स हेडर चिपकाएँ या फ़ाइल चुनें।");
      }
      if (bytes.length === 0) throw new ToolError("There are no bytes to identify.", "पहचानने को कोई बाइट नहीं है।");
      const found = sniff(bytes);
      const lines = [`source: ${origin}`, `first bytes: ${firstBytes(bytes)}`];
      if (found === null) {
        lines.push("result: no match — unknown type for this detector");
      } else {
        lines.push(`result: ${found.ext} (${found.mime})`);
        if (found.ext === "zip") lines.push("note: a ZIP container could also be .docx, .epub or .xlsx");
      }
      return textOut(lines.join("\n"), "detect.txt");
    },
  },
  {
    id: "subnet",
    name: { en: "IP subnet calculator", hi: "IP सबनेट कैलकुलेटर" },
    summary: {
      en: "IPv4 CIDR maths: network, broadcast, mask, wildcard, host range and count.",
      hi: "IPv4 CIDR गणित: नेटवर्क, ब्रॉडकास्ट, मास्क, वाइल्डकार्ड, होस्ट सीमा और गिनती।",
    },
    category: "dev",
    input: ["text"], output: ["text"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    fields: [{ type: "text", id: "text", label: INPUT, placeholder: "192.168.1.130/26" }],
    run: (values) => textOut(subnetOf(str(values, "text")).join("\n"), "subnet.txt"),
  },
  {
    id: "number-words",
    name: { en: "Number to words", hi: "संख्या से शब्द" },
    summary: {
      en: "English and Hindi number words, with Indian or international grouping.",
      hi: "अंग्रेज़ी और हिन्दी संख्या-शब्द, भारतीय या अंतरराष्ट्रीय समूह के साथ।",
    },
    category: "dev",
    input: ["text"], output: ["text"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    fields: [
      { type: "text", id: "value", label: { en: "Number", hi: "संख्या" }, placeholder: "1234567" },
      {
        type: "select", id: "lang", label: { en: "Words in", hi: "शब्द किस भाषा में" }, default: "en",
        options: opts([["en", "English", "अंग्रेज़ी"], ["hi", "Hindi", "हिन्दी"]]),
      },
      {
        type: "select", id: "grouping", label: { en: "Grouping", hi: "समूह" }, default: "international",
        options: opts([["international", "International (thousand, million)", "अंतरराष्ट्रीय (हज़ार, मिलियन)"], ["indian", "Indian (thousand, lakh, crore)", "भारतीय (हज़ार, लाख, करोड़)"]]),
      },
    ],
    run: (values) => {
      const raw = str(values, "value").trim().replace(/,/g, "");
      if (!/^-?\d+$/.test(raw)) {
        throw new ToolError("Enter a whole number, e.g. 1234567.", "पूरी संख्या लिखें, जैसे 1234567।");
      }
      return textOut(numberWords(Number(raw), choice(values, "lang", "en"), choice(values, "grouping", "international")), "words.txt");
    },
  },
  {
    id: "roman",
    name: { en: "Roman numerals", hi: "रोमन अंक" },
    summary: {
      en: "Numbers to Roman numerals and back, 1 to 3999; the direction is detected.",
      hi: "संख्या से रोमन अंक और वापस, 1 से 3999; दिशा अपने आप पहचानी जाती है।",
    },
    category: "dev",
    input: ["text"], output: ["text"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    fields: [{ type: "text", id: "text", label: INPUT, placeholder: "2026 or MMXXVI" }],
    run: (values) => {
      const raw = str(values, "text").trim();
      let result: string;
      if (/^\d+$/.test(raw)) result = toRoman(Number(raw));
      else if (/^[mdclxvi]+$/i.test(raw)) result = String(fromRoman(raw));
      else {
        throw new ToolError("Enter a number or a Roman numeral.", "संख्या या रोमन अंक लिखें।");
      }
      return textOut(result, "roman.txt");
    },
  },
  {
    id: "chmod",
    name: { en: "Chmod calculator", hi: "Chmod कैलकुलेटर" },
    summary: {
      en: "Octal digits (755) and symbolic strings (rwxr-xr-x) into each other.",
      hi: "ऑक्टल अंक (755) और सिंबॉलिक स्ट्रिंग (rwxr-xr-x) एक-दूसरे में।",
    },
    category: "dev",
    input: ["text"], output: ["text"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    fields: [{ type: "text", id: "text", label: INPUT, placeholder: "755 or rwxr-xr-x" }],
    run: (values) => {
      const raw = str(values, "text").trim();
      let octal: string;
      let symbolic: string;
      let ugo: string;
      if (/^[0-7]{3,4}$/.test(raw)) {
        const built = chmodSymbolic(raw.split("").map(Number));
        octal = raw;
        symbolic = built.symbolic;
        ugo = built.ugo;
      } else if (/^[rwxsStT-]{9}$/.test(raw)) {
        const built = chmodFromSymbolic(raw);
        octal = built.digits.join("");
        symbolic = built.symbolic;
        ugo = built.ugo;
      } else {
        throw new ToolError("That is not a valid mode: use 3-4 octal digits (755) or the 9-character rwx string.",
          "यह मान्य मोड नहीं है: 3-4 ऑक्टल अंक (755) या 9-अक्षर की rwx स्ट्रिंग लिखें।");
      }
      return textOut(`${symbolic} (${octal})\n${ugo}`, "chmod.txt");
    },
  },
];
