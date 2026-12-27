// Parity-wave batch F: layout fixer, transliteration, type scale and the
// privacy policy generator. All four are pure text tools that run live or on
// one click, fully offline.
import { choice, num, str, flag, opts } from "./helpers.ts";
import type { Lang } from "../strings/index.ts";
import type { Input, Tool } from "./types.ts";

// ---- layout fixer ----------------------------------------------------------

// QWERTY and ЙЦУКЕН key-for-key. Characters with no counterpart pass through.
const EN_TO_RU: Record<string, string> = {
  q: "й", w: "ц", e: "у", r: "к", t: "е", y: "н", u: "г", i: "ш", o: "щ", p: "з",
  "[": "х", "]": "ъ", a: "ф", s: "ы", d: "в", f: "а", g: "п", h: "р", j: "о",
  k: "л", l: "д", ";": "ж", "'": "э", z: "я", x: "ч", c: "с", v: "м", b: "и",
  n: "т", m: "ь", ",": "б", ".": "ю", "`": "ё", "/": ".",
};
const RU_TO_EN: Record<string, string> = {};
for (const [en, ru] of Object.entries(EN_TO_RU)) RU_TO_EN[ru] = en;

const hasCyrillic = (text: string) => /[\u0400-\u04FF]/.test(text);
const applyMap = (text: string, map: Record<string, string>) =>
  [...text].map((char) => {
    const lower = map[char.toLowerCase()];
    if (lower === undefined) return char;
    return char === char.toLowerCase() ? lower : lower.toUpperCase();
  }).join("");

/** Re-type text that was typed on the wrong keyboard layout. */
export function fixLayout(text: string, direction: string): string {
  if (direction === "to-latin") return applyMap(text, RU_TO_EN);
  if (direction === "to-cyrillic") return applyMap(text, EN_TO_RU);
  return hasCyrillic(text) ? applyMap(text, RU_TO_EN) : applyMap(text, EN_TO_RU);
}

// ---- transliteration -------------------------------------------------------

const DEV_VOWELS: Record<string, string> = {
  "a": "अ", "ā": "आ", "i": "इ", "ī": "ई", "u": "उ", "ū": "ऊ",
  "e": "ए", "ai": "ऐ", "o": "ओ", "au": "औ", "ṛ": "ऋ",
};
const DEV_MATRAS: Record<string, string> = {
  "ā": "ा", "i": "ि", "ī": "ी", "u": "ु", "ū": "ू", "e": "े", "ai": "ै", "o": "ो", "au": "ौ",
};
const DEV_CONSONANTS: Record<string, string> = {
  "kh": "ख", "gh": "घ", "ch": "च", "chh": "छ", "jh": "झ", "ṭh": "ठ", "ḍh": "ढ",
  "th": "थ", "dh": "ध", "ph": "फ", "bh": "भ", "ng": "ङ", "ñ": "ञ",
  "k": "क", "g": "ग", "j": "ज", "ṭ": "ट", "ḍ": "ड", "ṇ": "ण", "t": "त",
  "d": "द", "n": "न", "p": "प", "b": "ब", "m": "म", "y": "य", "r": "र",
  "l": "ल", "v": "व", "ś": "श", "ṣ": "ष", "sh": "ष", "s": "स", "h": "ह", "c": "च",
};
const TO_LATIN: Record<string, string> = {
  "अ": "a", "आ": "ā", "इ": "i", "ई": "ī", "उ": "u", "ऊ": "ū", "ए": "e",
  "ऐ": "ai", "ओ": "o", "औ": "au", "ऋ": "ṛ",
  "ा": "ā", "ि": "i", "ी": "ī", "ु": "u", "ू": "ū", "े": "e", "ै": "ai",
  "ो": "o", "ौ": "au", "ं": "ṃ", "ँ": "m",
  "क": "k", "ख": "kh", "ग": "g", "घ": "gh", "ङ": "ng", "च": "ch", "छ": "chh",
  "ज": "j", "झ": "jh", "ञ": "ñ", "ट": "ṭ", "ठ": "ṭh", "ड": "ḍ", "ढ": "ḍh",
  "ण": "ṇ", "त": "t", "थ": "th", "द": "d", "ध": "dh", "न": "n", "प": "p",
  "फ": "ph", "ब": "b", "भ": "bh", "म": "m", "य": "y", "र": "r", "ल": "l",
  "व": "v", "श": "ś", "ष": "ṣ", "स": "s", "ह": "h", "्": "",
};

// The Devanagari consonant letters (values of the consonant table above).
const DEV_CONSONANT_CHARS = new Set(Object.values(DEV_CONSONANTS));

/** Devanagari to IAST-style latin, or a best-effort letter-by-letter map back. */
export function translit(text: string, direction: string): string {
  if (direction === "to-latin") {
    const chars = [...text];
    const out: string[] = [];
    for (let i = 0; i < chars.length; i += 1) {
      const char = chars[i];
      const mapped = TO_LATIN[char];
      if (mapped === undefined) { out.push(char); continue; }
      if (!DEV_CONSONANT_CHARS.has(char)) { out.push(mapped); continue; }
      // A consonant carries the inherent "a" unless a virama follows or a
      // vowel sign supplies the vowel itself.
      if (chars[i + 1] === "्") { out.push(mapped); i += 1; continue; }
      if (chars[i + 1] !== undefined && TO_LATIN[chars[i + 1]] !== undefined && !DEV_CONSONANT_CHARS.has(chars[i + 1]) && chars[i + 1] !== "ं" && chars[i + 1] !== "ँ") {
        out.push(mapped);
        continue;
      }
      out.push(`${mapped}a`);
    }
    return out.join("");
  }
  // Latin to Devanagari: longest phoneme first; "a" after a consonant is the
  // inherent vowel (written by nothing), any other vowel is a matra, and a
  // bare consonant at the end of a word takes a virama.
  const out: string[] = [];
  let pending = -1;
  for (let i = 0; i < text.length;) {
    const t3 = text.slice(i, i + 3), t2 = text.slice(i, i + 2), t1 = text[i];
    // Longest phoneme first. kind says whether the token is a consonant or a
    // vowel; dev carries the latin key (for vowels) or the letter (for consonants).
    let kind: "cons" | "vowel" | undefined; let dev = ""; let len = 0;
    if (DEV_CONSONANTS[t3] !== undefined) { kind = "cons"; dev = DEV_CONSONANTS[t3]; len = 3; }
    else if (DEV_CONSONANTS[t2] !== undefined) { kind = "cons"; dev = DEV_CONSONANTS[t2]; len = 2; }
    else if (t1 !== undefined && DEV_CONSONANTS[t1] !== undefined) { kind = "cons"; dev = DEV_CONSONANTS[t1]; len = 1; }
    else if (DEV_VOWELS[t2] !== undefined) { kind = "vowel"; dev = t2; len = 2; }
    else if (t1 !== undefined && DEV_VOWELS[t1] !== undefined) { kind = "vowel"; dev = t1; len = 1; }
    if (kind === undefined) {
      // A character outside the map ends the word: a pending bare consonant
      // takes its virama before the break.
      if (pending >= 0) out[pending] += "्";
      out.push(text[i]); i += 1; pending = -1; continue;
    }
    i += len;
    if (kind === "cons") {
      if (pending >= 0) out[pending] += "्";
      out.push(dev);
      pending = out.length - 1;
      continue;
    }
    // A vowel: "a" after a consonant is the inherent vowel (written by
    // nothing); any other vowel is a matra on the pending consonant.
    if (pending >= 0) {
      if (dev !== "a") out.push(DEV_MATRAS[dev] ?? "");
      pending = -1;
      continue;
    }
    out.push(DEV_VOWELS[dev] ?? dev);
  }
  if (pending >= 0) out[pending] += "्";
  return out.join("");
}

// ---- type scale ------------------------------------------------------------

export interface TypeScale { px: number[]; rem: string[]; css: string; }

/** A modular type scale: base * ratio^step, in px and rem, plus CSS custom properties. */
export function typeScale(base: number, ratio: number, steps: number): TypeScale {
  if (!(base > 0)) throw new Error("The base size must be a positive number.");
  if (!(ratio > 1)) throw new Error("The ratio must be a number above 1.");
  const px: number[] = [];
  const rem: string[] = [];
  for (let step = 0; step < steps; step += 1) {
    const size = Math.round(base * ratio ** step * 100) / 100;
    px.push(size);
    rem.push(`${Math.round(size / base * 1000) / 1000}rem`);
  }
  const css = rem.map((value, index) => `--step-${index}: ${value};`).join("\n");
  return { px, rem, css };
}

// ---- privacy policy --------------------------------------------------------

export interface PolicyInput { name: string; contact: string; accounts: boolean; files: boolean; }

/** A short plain-language policy for a local-first tool, in English or Hindi. */
export function privacyPolicy(input: PolicyInput, lang: Lang): string {
  const name = input.name.trim() || "this app";
  const contact = input.contact.trim();
  if (lang === "hi") {
    const lines = [
      `# ${name} — गोपनीयता नीति`,
      "",
      `${name} आपकी फ़ाइलें और आपका टेक्स्ट आपके डिवाइस पर ही प्रोसेस करता है। कुछ भी कहीं अपलोड नहीं होता; इंटरनेट कनेक्शन भी ज़रूरी नहीं है।`,
    ];
    if (input.accounts) lines.push("", "ऐप में खाता बनाया जा सकता है; खाते की जानकारी सिर्फ़ आपके डिवाइस पर रहती है।");
    if (input.files) lines.push("", "आप जो फ़ाइलें खोलते हैं वे कहीं नहीं भेजी जातीं; वे आपके डिवाइस पर ही रहती हैं।");
    lines.push("", `सवाल हों तो: ${contact || "इस पेज के ज़रिए संपर्क करें"}`);
    return lines.join("\n");
  }
  const lines = [
    `# ${name} — privacy policy`,
    "",
    `${name} processes your files and text on your device. Nothing leaves your device: there is no upload, no sign-up, and no tracking.`,
  ];
  if (input.accounts) lines.push("", "You can create an account; account details stay on your device unless you choose to sync them.");
  if (input.files) lines.push("", "Files you open are never sent anywhere; they stay on your device.");
  lines.push("", `Questions: ${contact || "use the contact page"}`);
  return lines.join("\n");
}

// ---- tools -----------------------------------------------------------------

export const parityToolsF: Tool[] = [
  {
    id: "layout-fixer",
    name: { en: "Keyboard layout fixer", hi: "कीबोर्ड लेआउट ठीक करें" },
    summary: {
      en: "Re-type text that was typed with the wrong QWERTY or ЙЦУКЕН layout active.",
      hi: "गलत कीबोर्ड लेआउट (QWERTY या ЙЦУКЕН) से टाइप हुआ टेक्स्ट ठीक करें।",
    },
    category: "dev",
    input: ["text"], output: ["text"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    fields: [
      { type: "textarea", id: "text", label: { en: "Mis-typed text", hi: "गलत टेक्स्ट" }, placeholder: "ghbdtn vbh" },
      {
        type: "select", id: "direction", label: { en: "Direction", hi: "दिशा" }, default: "auto",
        options: opts([["auto", "Detect automatically", "अपने आप पहचानें"], ["to-cyrillic", "QWERTY → ЙЦУКЕН", "QWERTY → ЙЦУКЕН"], ["to-latin", "ЙЦУКЕН → QWERTY", "ЙЦУКЕН → QWERTY"]]),
      },
    ],
    run: (values) => ({ kind: "text", text: fixLayout(str(values, "text"), choice(values, "direction", "auto")) }),
  },
  {
    id: "translit",
    name: { en: "Transliteration", hi: "लिप्यंतरण" },
    summary: {
      en: "Letter-by-letter Devanagari ↔ latin (IAST-style). A mapping, not a dictionary — spelling stays yours.",
      hi: "देवनागरी ↔ रोमन (IAST शैली) अक्षर-दर-अक्षर। यह शब्दकोश नहीं है — वर्तनी आपकी रहती है।",
    },
    category: "dev",
    input: ["text"], output: ["text"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    fields: [
      { type: "textarea", id: "text", label: { en: "Text", hi: "टेक्स्ट" }, placeholder: "नमस्ते" },
      {
        type: "select", id: "direction", label: { en: "Direction", hi: "दिशा" }, default: "to-latin",
        options: opts([["to-latin", "Devanagari → latin", "देवनागरी → रोमन"], ["to-devanagari", "Latin → Devanagari", "रोमन → देवनागरी"]]),
      },
    ],
    run: (values) => ({ kind: "text", text: translit(str(values, "text"), choice(values, "direction", "to-latin")) }),
  },
  {
    id: "type-scale",
    name: { en: "Type scale", hi: "टाइप स्केल" },
    summary: {
      en: "A modular font-size scale from a base size and ratio, as px, rem and CSS custom properties.",
      hi: "बेस साइज़ और अनुपात से modular फ़ॉन्ट स्केल — px, rem और CSS custom properties में।",
    },
    category: "design",
    input: ["text"], output: ["text"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    fields: [
      { type: "number", id: "base", label: { en: "Base size (px)", hi: "बेस साइज़ (px)" }, default: 16, min: 1, max: 128 },
      {
        type: "select", id: "ratio", label: { en: "Ratio", hi: "अनुपात" }, default: "1.25",
        options: opts([["1.125", "1.125 — major second", "1.125 — major second"], ["1.2", "1.2 — minor third", "1.2 — minor third"], ["1.25", "1.25 — major third", "1.25 — major third"], ["1.333", "1.333 — perfect fourth", "1.333 — perfect fourth"], ["1.414", "1.414 — augmented fourth", "1.414 — augmented fourth"], ["1.5", "1.5 — perfect fifth", "1.5 — perfect fifth"], ["1.618", "1.618 — golden ratio", "1.618 — golden ratio"]]),
      },
      { type: "number", id: "steps", label: { en: "Steps", hi: "स्तर" }, default: 6, min: 1, max: 12 },
    ],
    run: (values) => {
      const scale = typeScale(num(values, "base", 16), Number(choice(values, "ratio", "1.25")), num(values, "steps", 6));
      return { kind: "text", text: scale.css };
    },
  },
  {
    id: "privacy-policy",
    name: { en: "Privacy policy generator", hi: "प्राइवेसी पॉलिसी बनाएँ" },
    summary: {
      en: "A short plain-language privacy policy for a local-first tool, in English or Hindi.",
      hi: "local-first टूल के लिए साफ़ और छोटी गोपनीयता नीति — अंग्रेज़ी या हिंदी में।",
    },
    category: "dev",
    input: ["text"], output: ["text"],
    engine: "browser", runsIn: "browser", network: false, status: "ready",
    fields: [
      { type: "text", id: "name", label: { en: "App or service name", hi: "ऐप या सेवा का नाम" }, placeholder: "OmniConvert" },
      { type: "text", id: "contact", label: { en: "Contact (email or page)", hi: "संपर्क (ईमेल या पेज)" }, placeholder: "you@example.com" },
      { type: "toggle", id: "accounts", label: { en: "It has accounts", hi: "इसमें खाते हैं" } },
      { type: "toggle", id: "files", label: { en: "It processes user files", hi: "यह यूज़र फ़ाइलें प्रोसेस करता है" } },
    ],
    run: (values: Input, context) => ({
      kind: "text",
      text: privacyPolicy(
        {
          name: str(values, "name"), contact: str(values, "contact"),
          accounts: flag(values, "accounts"), files: flag(values, "files"),
        },
        context.lang,
      ),
    }),
  },
];
