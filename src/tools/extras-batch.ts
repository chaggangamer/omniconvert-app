// Batch: small ready tools with no library needs — text, statistics, mock
// data, CSS snippets, a placeholder image and an HTML invoice.
import { describeStats, mockData, replaceAll, shannonEntropyBits } from "./extras.ts";
import { choice, num, opts, str } from "./helpers.ts";
import { ToolError, type Tool } from "./types.ts";

const INPUT = { en: "Input", hi: "इनपुट" };
const MODE = { en: "Mode", hi: "मोड" };

const textOut = (text: string, fileName?: string) => ({ kind: "text", text, fileName } as const);

function numbersFrom(text: string): number[] {
  const found = [...text.matchAll(/-?\d+(?:\.\d+)?/g)].map((match) => Number(match[0]));
  if (found.length === 0) throw new ToolError("No numbers found in the input.", "इनपुट में कोई संख्या नहीं है।");
  return found;
}

const escapeHtml = (value: string) => value
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export const extraTools: Tool[] = [
  {
    id: "entropy",
    name: { en: "Entropy check", hi: "एन्ट्रॉपी जाँच" },
    summary: { en: "Shannon entropy of a password or key, in bits.", hi: "पासवर्ड या कुंजी की शैनन एन्ट्रॉपी (बिट्स)।" },
    category: "dev",
    input: ["text"], output: ["text"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    fields: [{ type: "textarea", id: "text", label: INPUT, placeholder: "paste the password" }],
    run: (values) => textOut(`${shannonEntropyBits(str(values, "text"))} bits`),
  },
  {
    id: "find-replace",
    name: { en: "Find and replace", hi: "खोजें और बदलें" },
    summary: { en: "Literal or regular-expression replace over a text.", hi: "टेक्स्ट में सादा या रेगेक्स बदलाव।" },
    category: "dev",
    input: ["txt"], output: ["txt"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    fields: [
      { type: "textarea", id: "text", label: INPUT, placeholder: "the text to change" },
      { type: "text", id: "find", label: { en: "Find", hi: "खोजें" }, placeholder: "old" },
      { type: "text", id: "replace", label: { en: "Replace with", hi: "बदलें" }, placeholder: "new" },
      {
        type: "select", id: "mode", label: MODE, default: "literal",
        options: opts([["literal", "Literal text", "सादा टेक्स्ट"], ["regex", "Regular expression", "रेगेक्स"]]),
      },
    ],
    run: (values) => textOut(replaceAll(str(values, "text"), str(values, "find"), str(values, "replace"),
      choice(values, "mode", "literal") === "regex", "gi")),
  },
  {
    id: "statistics",
    name: { en: "Statistics", hi: "आँकड़े" },
    summary: { en: "Count, sum, mean, median, min, max and stdev of the numbers found.", hi: "मिली संख्याओं का गणित सार।" },
    category: "design",
    input: ["txt", "csv"], output: ["text"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    accepts: ["csv", "txt"],
    fields: [{ type: "textarea", id: "text", label: INPUT, placeholder: "12, 7, 30, -4" }],
    run: (values) => {
      const stats = describeStats(numbersFrom(str(values, "text")));
      return textOut(Object.entries(stats).map(([name, value]) => `${name}: ${value}`).join("\n"));
    },
  },
  {
    id: "mock-data",
    name: { en: "Mock data", hi: "नकली डेटा" },
    summary: { en: "Reproducible fake people, emails or integers as JSON.", hi: "प्रजनन योग्य नकली नाम, ईमेल या पूर्णांक।" },
    category: "dev",
    input: ["json"], output: ["json"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    accepts: ["json"],
    fields: [
      {
        type: "select", id: "kind", label: MODE, default: "people",
        options: opts([["people", "People", "लोग"], ["emails", "Emails", "ईमेल"], ["ints", "Integers", "पूर्णांक"]]),
      },
      { type: "number", id: "count", label: { en: "How many", hi: "कितने" }, default: 10, min: 1, max: 1000 },
      { type: "number", id: "seed", label: { en: "Seed", hi: "सीड" }, default: 1, min: 0 },
    ],
    run: (values) => textOut(JSON.stringify(
      mockData(choice(values, "kind", "people") as "people" | "emails" | "ints",
        num(values, "count", 10), num(values, "seed", 1)), null, 2) + "\n"),
  },
  {
    id: "css-gradient",
    name: { en: "CSS gradient", hi: "CSS ग्रेडिएंट" },
    summary: { en: "Linear or radial gradient from two colours and an angle.", hi: "दो रंग और कोण से लीनियर/रेडियल ग्रेडिएंट।" },
    category: "design",
    input: ["text"], output: ["css"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    fields: [
      { type: "text", id: "from", label: { en: "From colour", hi: "पहला रंग" }, placeholder: "#22d3ee" },
      { type: "text", id: "to", label: { en: "To colour", hi: "दूसरा रंग" }, placeholder: "#6366f1" },
      { type: "number", id: "angle", label: { en: "Angle (deg)", hi: "कोण (डिग्री)" }, default: 90, min: 0, max: 360 },
      {
        type: "select", id: "shape", label: { en: "Shape", hi: "आकार" }, default: "linear",
        options: opts([["linear", "Linear", "लीनियर"], ["radial", "Radial", "रेडियल"]]),
      },
    ],
    run: (values) => {
      const safe = (colour: string) => {
        if (!/^#[0-9a-fA-F]{3,8}$|^[a-zA-Z]+$/.test(colour) && !colour.startsWith("rgb")) {
          throw new ToolError("Use hex, rgb() or a CSS colour name.", "hex, rgb() या CSS रंग नाम लिखें।");
        }
        return colour;
      };
      const from = safe(str(values, "from").trim() || "#22d3ee");
      const to = safe(str(values, "to").trim() || "#6366f1");
      const value = choice(values, "shape", "linear") === "radial"
        ? `radial-gradient(circle, ${from}, ${to})`
        : `linear-gradient(${num(values, "angle", 90)}deg, ${from}, ${to})`;
      return textOut(`background-image: ${value};`, "gradient.css");
    },
  },
  {
    id: "css-shadow",
    name: { en: "CSS box shadow", hi: "CSS शैडो" },
    summary: { en: "box-shadow from offsets, blur, spread and opacity.", hi: "ऑफ़सेट, ब्लर, स्प्रेड और अपारदर्शिता से box-shadow।" },
    category: "design",
    input: ["text"], output: ["css"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    fields: [
      { type: "number", id: "x", label: { en: "Offset X (px)", hi: "X ऑफ़सेट (px)" }, default: 4, min: -100 },
      { type: "number", id: "y", label: { en: "Offset Y (px)", hi: "Y ऑफ़सेट (px)" }, default: 4, min: -100 },
      { type: "number", id: "blur", label: { en: "Blur (px)", hi: "ब्लर (px)" }, default: 12, min: 0 },
      { type: "number", id: "spread", label: { en: "Spread (px)", hi: "स्प्रेड (px)" }, default: 0, min: -50 },
      { type: "number", id: "opacity", label: { en: "Opacity (%)", hi: "अपारदर्शिता (%)" }, default: 25, min: 0, max: 100 },
    ],
    run: (values) => {
      const alpha = Math.round(num(values, "opacity", 25) * 2.55) / 1000;
      return textOut(`box-shadow: ${num(values, "x", 4)}px ${num(values, "y", 4)}px ${num(values, "blur", 12)}px ${num(values, "spread", 0)}px rgba(0, 0, 0, ${alpha});`, "shadow.css");
    },
  },
  {
    id: "css-radius",
    name: { en: "CSS border radius", hi: "CSS रेडियस" },
    summary: { en: "Four-corner radius, equal or per corner.", hi: "चारों कोनों का रेडियस, बराबर या अलग।" },
    category: "design",
    input: ["text"], output: ["css"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    fields: [
      { type: "number", id: "tl", label: { en: "Top left", hi: "ऊपर बाएँ" }, default: 8, min: 0 },
      { type: "number", id: "tr", label: { en: "Top right", hi: "ऊपर दाएँ" }, default: 8, min: 0 },
      { type: "number", id: "br", label: { en: "Bottom right", hi: "नीचे दाएँ" }, default: 8, min: 0 },
      { type: "number", id: "bl", label: { en: "Bottom left", hi: "नीचे बाएँ" }, default: 8, min: 0 },
    ],
    run: (values) => {
      const corners = [num(values, "tl", 8), num(values, "tr", 8), num(values, "br", 8), num(values, "bl", 8)];
      const all = corners.every((corner) => corner === corners[0]);
      return textOut(`border-radius: ${all ? `${corners[0]}px` : corners.map((corner) => `${corner}px`).join(" ")};`);
    },
  },
  {
    id: "css-units",
    name: { en: "CSS units", hi: "CSS इकाइयाँ" },
    summary: { en: "px ↔ rem ↔ em ↔ % against a root size.", hi: "मूल आकार के अनुसार px/rem/em/%।" },
    category: "design",
    input: ["text"], output: ["text"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    fields: [
      { type: "number", id: "value", label: { en: "Value (px)", hi: "मान (px)" }, default: 16 },
      { type: "number", id: "root", label: { en: "Root size (px)", hi: "मूल आकार (px)" }, default: 16, min: 1 },
    ],
    run: (values) => {
      const value = num(values, "value", 16);
      const root = num(values, "root", 16);
      const round = (unit: number) => Math.round(unit * 1000) / 1000;
      return textOut([
        `px: ${round(value)}`,
        `rem: ${round(value / root)}`,
        `em: ${round(value / root)}`,
        `%: ${round((value / root) * 100)}%`,
      ].join("\n"));
    },
  },
  {
    id: "placeholder",
    name: { en: "Placeholder image", hi: "प्लेसहोल्डर चित्र" },
    summary: { en: "SVG placeholder with a size label.", hi: "आकार लेबल के साथ SVG प्लेसहोल्डर।" },
    category: "design",
    input: ["text"], output: ["svg"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    fields: [
      { type: "number", id: "width", label: { en: "Width", hi: "चौड़ाई" }, default: 400, min: 16, max: 4096 },
      { type: "number", id: "height", label: { en: "Height", hi: "ऊँचाई" }, default: 300, min: 16, max: 4096 },
      { type: "text", id: "label", label: { en: "Label", hi: "लेबल" }, placeholder: "image" },
    ],
    run: (values) => {
      const width = num(values, "width", 400);
      const height = num(values, "height", 300);
      const label = str(values, "label").trim() || `${width} × ${height}`;
      const safe = label.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
      const svg = [
        `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">`,
        `<rect width="100%" height="100%" fill="#1f2937"/>`,
        `<text x="50%" y="50%" fill="#becadd" font-family="sans-serif" font-size="${Math.max(12, Math.min(width, height) / 10)}" text-anchor="middle" dominant-baseline="middle">${safe}</text>`,
        `</svg>`,
      ].join("");
      return textOut(svg, `placeholder-${width}x${height}.svg`);
    },
  },
  {
    id: "invoice",
    name: { en: "Invoice generator", hi: "इनवॉइस बनाएँ" },
    summary: { en: "Item lines to a printable HTML invoice. Stays on device.", hi: "आइटम पंक्तियों से प्रिंटयोग्य HTML इनवॉइस।" },
    category: "design",
    input: ["txt"], output: ["html"],
    engine: "browser", runsIn: "browser", network: false, status: "ready",
    fields: [
      { type: "text", id: "from", label: { en: "From", hi: "किसकी ओर से" }, placeholder: "Your name" },
      { type: "text", id: "to", label: { en: "To", hi: "किसके लिए" }, placeholder: "Client name" },
      { type: "textarea", id: "items", label: { en: "Items (description; quantity; unit price)", hi: "आइटम (विवरण; मात्रा; दर)" }, placeholder: "Design work; 3; 500" },
    ],
    run: (values) => {
      const rows = str(values, "items").split("\n").filter((line) => line.trim() !== "").map((line) => {
        const [description, quantity, price] = line.split(";").map((part) => part.trim());
        const qty = Number(quantity ?? 1);
        const rate = Number(price ?? 0);
        if (!Number.isFinite(qty) || !Number.isFinite(rate)) {
          throw new ToolError(`"${line}" is not description; quantity; price.`, `"${line}" सही प्रारूप में नहीं है।`);
        }
        return { description: escapeHtml(description ?? "Item"), qty, rate, total: qty * rate };
      });
      if (rows.length === 0) throw new ToolError("Add at least one item line.", "कम से कम एक आइटम जोड़ें।");
      const total = rows.reduce((sum, row) => sum + row.total, 0);
      const html = [
        "<table><thead><tr><th>Item</th><th>Qty</th><th>Rate</th><th>Total</th></tr></thead><tbody>",
        ...rows.map((row) => `<tr><td>${row.description}</td><td>${row.qty}</td><td>${row.rate.toFixed(2)}</td><td>${row.total.toFixed(2)}</td></tr>`),
        `</tbody><tfoot><tr><td colspan="3">Total</td><td>${total.toFixed(2)}</td></tr></tfoot></table>`,
        `<p>From: ${escapeHtml(str(values, "from"))} — To: ${escapeHtml(str(values, "to"))}</p>`,
      ].join("\n");
      return { kind: "html", html, fileName: "invoice.html" } as const;
    },
  },
];