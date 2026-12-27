// Parity-wave batch E (lane-4): badge, meta-tags, licence picker, git
// explainer and three pdf-lib PDF tools. All HTML and SVG output is escaped
// through src/lib/sanitize.ts; the PDF tools import pdf-lib lazily.
import { escapeHtml } from "../lib/sanitize.ts";
import { choice, fileOf, num, opts, str } from "./helpers.ts";
import { ToolError, type Input, type Tool } from "./types.ts";

const INPUT = { en: "Input", hi: "इनपुट" };
const FILE = { en: "PDF file", hi: "पीडीएफ फ़ाइल" };

const textOut = (text: string, fileName: string) => ({ kind: "text" as const, text, fileName });

const pdfFileOf = async (values: Input): Promise<Uint8Array> => {
  const file = fileOf(values, "file");
  if (!file) throw new ToolError("Choose a PDF file first.", "पहले एक पीडीएफ चुनें।");
  return new Uint8Array(await file.arrayBuffer());
};

const openPdf = async (values: Input) => {
  const { PDFDocument } = await import("pdf-lib");
  const bytes = await pdfFileOf(values);
  try {
    return await PDFDocument.load(bytes);
  } catch {
    throw new ToolError("That file is not readable as a PDF.", "यह फ़ाइल पीडीएफ के रूप में नहीं खुली।");
  }
};

const pdfBlob = (bytes: Uint8Array, fileName: string) => ({
  kind: "file" as const, blob: new Blob([bytes], { type: "application/pdf" }), fileName,
});

/** Wrap text into lines of about `width` characters, breaking long words. */
function wrapText(text: string, width: number): string[] {
  const out: string[] = [];
  for (const paragraph of text.split(/\r?\n/)) {
    if (paragraph.trim() === "") { out.push(""); continue; }
    let line = "";
    for (const word of paragraph.split(/\s+/)) {
      let piece = word;
      while (piece.length > width) {
        if (line !== "") { out.push(line); line = ""; }
        out.push(piece.slice(0, width));
        piece = piece.slice(width);
      }
      if (line === "") line = piece;
      else if (line.length + 1 + piece.length <= width) line += ` ${piece}`;
      else { out.push(line); line = piece; }
    }
    if (line !== "") out.push(line);
  }
  return out;
}

// ---- badge -----------------------------------------------------------------

const BADGE_COLORS: Record<string, string> = {
  brightgreen: "#4c1", green: "#97ca00", yellow: "#dfb317", yellowgreen: "#a4a61d",
  orange: "#fe7d37", red: "#e05d44", blue: "#3366ff", blueviolet: "#5a4fcf",
  purple: "#8b5cf6", lightgrey: "#9f9f9f", grey: "#555", black: "#101010",
};

/** A flat shields.io-style badge; text is escaped, width estimated. */
function badgeSvg(label: string, value: string, color: string): string {
  const fill = BADGE_COLORS[color] ?? BADGE_COLORS.blue;
  const charWidth = 6.5;
  const pad = 12;
  const labelWidth = Math.ceil(label.length * charWidth + pad);
  const valueWidth = Math.ceil(value.length * charWidth + pad);
  const width = labelWidth + valueWidth;
  const mid = labelWidth;
  const height = 20;
  const labelX = mid / 2;
  const valueX = mid + valueWidth / 2;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" role="img" aria-label="${escapeHtml(label)}: ${escapeHtml(value)}">`,
    `<linearGradient id="s" x2="0" y2="100%"><stop offset="0" stop-color="#bbb" stop-opacity=".1"/><stop offset="1" stop-opacity=".1"/></linearGradient>`,
    `<clipPath id="r"><rect width="${width}" height="${height}" rx="3" fill="#fff"/></clipPath>`,
    `<g clip-path="url(#r)">`,
    `<rect width="${mid}" height="${height}" fill="#555"/>`,
    `<rect x="${mid}" width="${valueWidth}" height="${height}" fill="${fill}"/>`,
    `<rect width="${width}" height="${height}" fill="url(#s)"/>`,
    `</g>`,
    `<g fill="#fff" text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" font-size="11">`,
    `<text x="${labelX}" y="14" fill="#010101" fill-opacity=".3">${escapeHtml(label)}</text>`,
    `<text x="${labelX}" y="13">${escapeHtml(label)}</text>`,
    `<text x="${valueX}" y="14" fill="#010101" fill-opacity=".3">${escapeHtml(value)}</text>`,
    `<text x="${valueX}" y="13">${escapeHtml(value)}</text>`,
    `</g>`,
    `</svg>`,
  ].join("");
}

// ---- meta tags -------------------------------------------------------------

/** Standard head tags: title, description, Open Graph and Twitter card. */
function metaTags(input: {
  title: string; description: string; url?: string; image?: string; siteName?: string; type?: string;
}): string {
  const attr = (value: string) => escapeHtml(value).replace(/"/g, "&quot;");
  const lines = [
    `<title>${attr(input.title)}</title>`,
    `<meta name="description" content="${attr(input.description)}">`,
    `<meta property="og:title" content="${attr(input.title)}">`,
    `<meta property="og:description" content="${attr(input.description)}">`,
    `<meta property="og:type" content="${attr(input.type || "website")}">`,
  ];
  if (input.siteName) lines.push(`<meta property="og:site_name" content="${attr(input.siteName)}">`);
  if (input.url) lines.push(`<meta property="og:url" content="${attr(input.url)}">`);
  if (input.image) {
    lines.push(`<meta property="og:image" content="${attr(input.image)}">`);
    lines.push(`<meta name="twitter:card" content="summary_large_image">`);
    lines.push(`<meta name="twitter:image" content="${attr(input.image)}">`);
  } else {
    lines.push(`<meta name="twitter:card" content="summary">`);
  }
  return lines.join("\n") + "\n";
}

// ---- licences --------------------------------------------------------------

const LICENCE_TEXT: Record<string, (holder: string) => string> = {
  MIT: (holder) => [
    "MIT License",
    "",
    `Copyright (c) ${holder}`,
    "",
    "Permission is hereby granted, free of charge, to any person obtaining a copy",
    "of this software and associated documentation files (the \"Software\"), to deal",
    "in the Software without restriction, including without limitation the rights",
    "to use, copy, modify, merge, publish, distribute, sublicense, and/or sell",
    "copies of the Software, and to permit persons to whom the Software is",
    "furnished to do so, subject to the following conditions:",
    "",
    "The above copyright notice and this permission notice shall be included in all",
    "copies or substantial portions of the Software.",
    "",
    "THE SOFTWARE IS PROVIDED \"AS IS\", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR",
    "IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,",
    "FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE",
    "AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER",
    "LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,",
    "OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE",
    "SOFTWARE.",
    "",
  ].join("\n"),
  "Apache-2.0": (holder) => [
    "                                 Apache License",
    "                           Version 2.0, January 2004",
    "                        www.apache.org/licenses/",
    "",
    "   Licensed under the Apache License, Version 2.0 (the \"License\");",
    "   you may not use this file except in compliance with the License.",
    "   You may obtain a copy of the License at",
    "",
    "       www.apache.org/licenses/LICENSE-2.0",
    "",
    "   Unless required by applicable law or agreed to in writing, software",
    "   distributed under the License is distributed on an \"AS IS\" BASIS,",
    "   WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.",
    "   See the License for the specific language governing permissions and",
    "   limitations under the License.",
    "",
    `Copyright ${holder}`,
    "",
    "   Licensed under the Apache License, Version 2.0 (the \"License\");",
    "   you may not use this file except in compliance with the License.",
    "   You may obtain a copy of the License at www.apache.org/licenses/LICENSE-2.0.",
    "",
  ].join("\n"),
  "BSD-3-Clause": (holder) => [
    `Copyright (c) ${holder}. All rights reserved.`,
    "",
    "Redistribution and use in source and binary forms, with or without",
    "modification, are permitted provided that the following conditions are met:",
    "",
    "1. Redistributions of source code must retain the above copyright notice,",
    "   this list of conditions and the following disclaimer.",
    "",
    "2. Redistributions in binary form must reproduce the above copyright notice,",
    "   this list of conditions and the following disclaimer in the documentation",
    "   and/or other materials provided with the distribution.",
    "",
    "3. Neither the name of the copyright holder nor the names of its contributors",
    "   may be used to endorse or promote products derived from this software",
    "   without specific prior written permission.",
    "",
    "THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS \"AS IS\"",
    "AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE",
    "IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE",
    "ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE",
    "LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR",
    "CONSEQUENTIAL DAMAGES HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER",
    "IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE)",
    "ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE",
    "POSSIBILITY OF SUCH DAMAGE.",
    "",
  ].join("\n"),
  ISC: (holder) => [
    "ISC License",
    "",
    `Copyright (c) ${holder}`,
    "",
    "Permission to use, copy, modify, and/or distribute this software for any",
    "purpose with or without fee is hereby granted, provided that the above",
    "copyright notice and this permission notice appear in all copies.",
    "",
    "THE SOFTWARE IS PROVIDED \"AS IS\" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH",
    "REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY",
    "AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,",
    "INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM",
    "LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR",
    "OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR",
    "PERFORMANCE OF THIS SOFTWARE.",
    "",
  ].join("\n"),
};

// ---- git explain -----------------------------------------------------------

const GIT_RULES: { pattern: RegExp; explain: string[] }[] = [
  { pattern: /^push\s/, explain: ["Uploads your local commits to the remote branch named on the command line."] },
  { pattern: /^pull\b/, explain: ["Downloads the remote branch and merges it into your current branch."] },
  { pattern: /^fetch\b/, explain: ["Downloads new commits from the remote but does not touch your working files."] },
  { pattern: /^clone\b/, explain: ["Creates a fresh local copy of the repository named on the command line."] },
  { pattern: /^add\b/, explain: ["Stages the named files: their current content is recorded for the next commit."] },
  { pattern: /^commit\b/, explain: ["Records the staged changes as one commit on the current branch."] },
  { pattern: /^status\b/, explain: ["Shows the current branch, staged changes and unstaged changes; nothing is modified."] },
  { pattern: /^log\b/, explain: ["Lists the commit history of the current branch, newest first."] },
  { pattern: /^diff\b/, explain: ["Compares two states: unstaged edits by default, or the two named commits or files."] },
  { pattern: /^branch\b/, explain: ["Lists branches, or creates one named on the command line; with -d it deletes one."] },
  { pattern: /^checkout\b/, explain: ["Moves to the named branch or commit and updates the working files to match."] },
  { pattern: /^switch\b/, explain: ["Changes the current branch to the named one (the newer form of checkout)."] },
  { pattern: /^restore\b/, explain: ["Discards working-file changes for the named paths, back to the last commit or the named one."] },
  { pattern: /^merge\b/, explain: ["Brings the named branch's commits into the current branch, creating a merge commit if needed."] },
  { pattern: /^rebase\b/, explain: ["Replays your commits on top of the named branch, rewriting their hashes."] },
  { pattern: /^reset\b/, explain: ["Moves the current branch (and maybe the index and files) back to the named commit."] },
  { pattern: /^revert\b/, explain: ["Creates a new commit that undoes the named commit; history is preserved."] },
  { pattern: /^cherry-pick\b/, explain: ["Copies the named commit onto the current branch as a new commit."] },
  { pattern: /^stash\b/, explain: ["Sets your uncommitted changes aside (or with pop, brings the last stashed set back)."] },
  { pattern: /^tag\b/, explain: ["Lists tags or puts a named marker on the current commit."] },
  { pattern: /^remote\b/, explain: ["Lists or configures the named remote repositories."] },
  { pattern: /^rm\b/, explain: ["Removes the named files from the working tree and the index."] },
  { pattern: /^mv\b/, explain: ["Renames or moves the file, updating the index to match."] },
  { pattern: /^blame\b/, explain: ["Shows, line by line, which commit last changed each line of the named file."] },
  { pattern: /^bisect\b/, explain: ["Binary-searches the history to find the commit that introduced a bug."] },
  { pattern: /^init\b/, explain: ["Creates a fresh empty repository in the current directory."] },
  { pattern: /^config\b/, explain: ["Reads or writes a git configuration value."] },
  { pattern: /^clean\b/, explain: ["Deletes untracked files from the working tree."] },
];

const GIT_WARNINGS: { pattern: RegExp; warning: string }[] = [
  { pattern: /--force|-f\b/, warning: "Warning: -f/--force makes git overwrite work without asking — remote commits or local files can be lost." },
  { pattern: /--hard/, warning: "Warning: --hard also rewrites your working files; uncommitted changes are lost." },
  { pattern: /^clean\b/, warning: "Warning: clean deletes untracked files; run git clean -n first to preview." },
  { pattern: /filter-branch|filter-repo/, warning: "Warning: history filters rewrite every commit hash; collaborators must re-clone." },
];

/** Explain one git command, or a unified diff, in plain English. */
function explainGit(text: string): string {
  const trimmed = text.trim();
  if (/^diff --git |^--- a\/|^\+\+\+ b\/|^@@ /.test(trimmed) || trimmed.includes("\n@@ ")) {
    return explainDiff(trimmed);
  }
  const withoutGit = trimmed.replace(/^git\s+/, "");
  const lines: string[] = [];
  const rule = GIT_RULES.find((candidate) => candidate.pattern.test(withoutGit));
  if (!rule) {
    return "I could not recognize this command. The supported list covers add, branch, blame, bisect, checkout, cherry-pick, clean, clone, commit, config, diff, fetch, init, log, merge, mv, pull, push, rebase, remote, reset, restore, revert, rm, status, stash, switch and tag — or paste a unified diff.";
  }
  lines.push(`git ${withoutGit.split(/\s+/)[0]}: ${rule.explain[0]}`);
  const message = /-m\s+("([^"]*)"|'([^']*)'|(\S+))/.exec(withoutGit);
  if (message) {
    lines.push(`The commit message is: ${message[2] ?? message[3] ?? message[4]}`);
  }
  const paths = withoutGit.split(/\s+/).filter((part) => part.includes("/") || /\.[a-z]{1,5}$/i.test(part));
  if (paths.length > 0 && !/http/.test(paths[0])) {
    lines.push(`Paths involved: ${paths.join(", ")}`);
  }
  for (const candidate of GIT_WARNINGS) {
    if (candidate.pattern.test(withoutGit)) lines.push(candidate.warning);
  }
  return lines.join("\n");
}

function explainDiff(text: string): string {
  const lines = text.split(/\r?\n/);
  const out: string[] = [];
  const files = lines.filter((line) => line.startsWith("diff --git")).length || 1;
  let added = 0;
  let removed = 0;
  const samples: string[] = [];
  for (const line of lines) {
    if (line.startsWith("diff --git")) out.push(`${line.slice("diff --git ".length)}: this file is compared.`.replace(/ a\/| b\//g, " "));
    else if (line.startsWith("@@")) out.push(`hunk ${line}: the change sits in these lines (old range, then new range).`);
    else if (line.startsWith("+") && !line.startsWith("+++")) {
      added += 1;
      if (samples.length < 3) samples.push(`added: ${line.slice(1).trim()}`);
    } else if (line.startsWith("-") && !line.startsWith("---")) {
      removed += 1;
      if (samples.length < 6) samples.push(`removed: ${line.slice(1).trim()}`);
    }
  }
  out.push(`${files} file(s): ${added} added line(s), ${removed} removed line(s).`);
  out.push(...samples);
  return out.join("\n");
}

// ---- tools -----------------------------------------------------------------

export const parityToolsE: Tool[] = [
  {
    id: "badge",
    name: { en: "Badge generator", hi: "बैज बनाएँ" },
    summary: {
      en: "A flat shields-style SVG badge; copy the markup or save the file.",
      hi: "flat shields-जैसा SVG बैज; मार्कअप कॉपी करें या फ़ाइल सहेजें।",
    },
    category: "dev",
    input: ["text"], output: ["svg"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    fields: [
      { type: "text", id: "label", label: { en: "Label", hi: "लेबल" }, placeholder: "build" },
      { type: "text", id: "value", label: { en: "Value", hi: "मान" }, placeholder: "passing" },
      {
        type: "select", id: "color", label: { en: "Colour", hi: "रंग" }, default: "blue",
        options: opts(Object.keys(BADGE_COLORS).map((value) => [value, value, value])),
      },
    ],
    run: (values) => {
      const label = str(values, "label").trim();
      const value = str(values, "value").trim();
      if (label === "" && value === "") throw new ToolError("Enter a label or a value.", "लेबल या मान लिखें।");
      return textOut(badgeSvg(label, value, choice(values, "color", "blue")), "badge.svg");
    },
  },
  {
    id: "meta-tags",
    name: { en: "Meta tag generator", hi: "मेटा टैग बनाएँ" },
    summary: {
      en: "Head tags for a page: title, description, Open Graph and Twitter card.",
      hi: "पेज के हेड टैग: शीर्षक, विवरण, Open Graph और Twitter card।",
    },
    category: "dev",
    input: ["text"], output: ["html"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    fields: [
      { type: "text", id: "title", label: { en: "Title", hi: "शीर्षक" }, placeholder: "My page" },
      { type: "textarea", id: "description", label: { en: "Description", hi: "विवरण" }, placeholder: "What the page is about" },
      { type: "text", id: "url", label: { en: "Page URL (optional)", hi: "पेज URL (वैकल्पिक)" }, placeholder: "https://example.com/page" },
      { type: "text", id: "image", label: { en: "Cover image URL (optional)", hi: "कवर चित्र URL (वैकल्पिक)" }, placeholder: "https://example.com/cover.png" },
      { type: "text", id: "siteName", label: { en: "Site name (optional)", hi: "साइट नाम (वैकल्पिक)" }, placeholder: "OmniConvert" },
    ],
    run: (values) => {
      const title = str(values, "title").trim();
      const description = str(values, "description").trim();
      if (title === "" || description === "") throw new ToolError("A title and a description are needed.", "शीर्षक और विवरण ज़रूरी हैं।");
      // Text, not kind "html": <meta>/<title> are head markup, and the
      // sanitizer correctly strips head tags from a body fragment, which
      // would render an empty preview. The markup is copyable text.
      return textOut(metaTags({
          title, description,
          url: str(values, "url").trim() || undefined,
          image: str(values, "image").trim() || undefined,
          siteName: str(values, "siteName").trim() || undefined,
        }), "meta-tags.html");
    },
  },
  {
    id: "licence-picker",
    name: { en: "Licence picker", hi: "लाइसेंस चुनें" },
    summary: {
      en: "Full licence text for MIT, Apache-2.0, BSD-3-Clause or ISC, with your copyright line.",
      hi: "MIT, Apache-2.0, BSD-3-Clause या ISC का पूरा लाइसेंस पाठ, आपकी कॉपीराइट पंक्ति के साथ।",
    },
    category: "dev",
    input: ["text"], output: ["text"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    fields: [
      {
        type: "select", id: "licence", label: { en: "Licence", hi: "लाइसेंस" }, default: "MIT",
        options: opts([["MIT", "MIT", "MIT"], ["Apache-2.0", "Apache-2.0", "Apache-2.0"], ["BSD-3-Clause", "BSD-3-Clause", "BSD-3-Clause"], ["ISC", "ISC", "ISC"]]),
      },
      { type: "text", id: "year", label: { en: "Year", hi: "वर्ष" }, placeholder: "2026" },
      { type: "text", id: "holder", label: { en: "Copyright holder", hi: "कॉपीराइट धारक" }, placeholder: "Ada Lovelace" },
    ],
    run: (values) => {
      const licence = choice(values, "licence", "MIT");
      const make = LICENCE_TEXT[licence];
      if (!make) {
        throw new ToolError("Pick MIT, Apache-2.0, BSD-3-Clause or ISC; other licences need their own full text.",
          "MIT, Apache-2.0, BSD-3-Clause या ISC चुनें; बाकी लाइसेंस का पूरा पाठ शामिल नहीं है।");
      }
      const year = str(values, "year").trim();
      const holder = str(values, "holder").trim() || "the project authors";
      return textOut(make(year === "" ? holder : `${year} ${holder}`), "LICENSE.txt");
    },
  },
  {
    id: "git-explain",
    name: { en: "Git command explainer", hi: "Git कमांड समझाएँ" },
    summary: {
      en: "Paste a git command or a diff and get a plain-English reading, with warnings for force and hard.",
      hi: "git कमांड या diff चिपकाएँ और सरल अंग्रेज़ी में समझ पाएँ; force और hard पर चेतावनी।",
    },
    category: "dev",
    input: ["text"], output: ["text"],
    engine: "browser", runsIn: "browser", network: false, status: "ready", live: true,
    fields: [{ type: "textarea", id: "text", label: INPUT, placeholder: "git push --force origin main" }],
    run: (values) => {
      const raw = str(values, "text").trim();
      if (raw === "") throw new ToolError("Paste a git command or a diff.", "git कमांड या diff चिपकाएँ।");
      return textOut(explainGit(raw), "explained.txt");
    },
  },
  {
    id: "pdf-flatten",
    name: { en: "Flatten PDF", hi: "पीडीएफ फ़्लैटन करें" },
    summary: {
      en: "Bakes form fields into static page text, so nothing is editable afterwards.",
      hi: "फ़ॉर्म फ़ील्ड को स्थिर पेज पाठ बना देता है; बाद में कुछ बदला नहीं जा सकता।",
    },
    category: "pdf",
    input: ["pdf"], output: ["pdf"],
    engine: "browser", runsIn: "browser", network: false, status: "ready",
    accepts: ["pdf"],
    fields: [{ type: "file", id: "file", label: FILE, accept: ["pdf"] }],
    memory: (values: Input) => (fileOf(values, "file")?.size ?? 0) * 4,
    run: async (values) => {
      const doc = await openPdf(values);
      // pdf-lib answers a missing AcroForm dictionary with a raw TypeError;
      // catch it and say what the user can do instead.
      try {
        const form = doc.getForm();
        if (form.getFields().length === 0) {
          throw new ToolError("This PDF has no form fields to flatten.", "इस पीडीएफ में फ़्लैटन करने को कोई फ़ॉर्म फ़ील्ड नहीं है।");
        }
        form.flatten();
      } catch (error) {
        if (error instanceof ToolError) throw error;
        throw new ToolError(
          "This PDF has no readable form fields to flatten.",
          "इस पीडीएफ में फ़्लैटन करने को कोई पढ़ने योग्य फ़ॉर्म फ़ील्ड नहीं है।",
        );
      }
      return pdfBlob(await doc.save(), "flattened.pdf");
    },
  },
  {
    id: "text-pdf",
    name: { en: "Text to PDF", hi: "टेक्स्ट से पीडीएफ" },
    summary: {
      en: "Plain text or Markdown source onto real A4-ish pages, wrapped at the margin.",
      hi: "सादा टेक्स्ट या Markdown स्रोत असली पेजों पर, मार्जिन में मड़ा हुआ।",
    },
    category: "pdf",
    input: ["txt", "md"], output: ["pdf"],
    engine: "browser", runsIn: "browser", network: false, status: "ready",
    accepts: ["txt", "md"],
    fields: [
      { type: "textarea", id: "text", label: INPUT, placeholder: "Chapter one\n\nIt was a dark and stormy night…" },
      { type: "number", id: "size", label: { en: "Font size (pt)", hi: "फ़ॉन्ट आकार (pt)" }, default: 11, min: 8, max: 24 },
    ],
    run: async (values, context) => {
      const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
      const text = str(values, "text").replace(/\r\n/g, "\n").replace(/\t/g, "    ");
      if (text.trim() === "") throw new ToolError("Enter the text to lay out.", "पेजों पर रखने का टेक्स्ट लिखें।");
      const size = Math.min(Math.max(num(values, "size", 11), 8), 24);
      const doc = await PDFDocument.create();
      const font = await doc.embedFont(StandardFonts.Helvetica);
      const width = 595.28;
      const height = 841.89;
      const margin = 56;
      const lineHeight = size * 1.4;
      const perPage = Math.floor((height - margin * 2) / lineHeight);
      const charsPerLine = Math.floor((width - margin * 2) / (size * 0.5));
      const lines = wrapText(text, charsPerLine);
      let page = doc.addPage([width, height]);
      let on = 0;
      for (const line of lines) {
        if (on >= perPage) {
          if (context.signal.aborted) throw new DOMException("Cancelled", "AbortError");
          page = doc.addPage([width, height]);
          on = 0;
        }
        if (line !== "") {
          page.drawText(line, { x: margin, y: height - margin - size - on * lineHeight, size, font, color: rgb(0.1, 0.1, 0.1) });
        }
        on += 1;
      }
      return pdfBlob(await doc.save(), "text.pdf");
    },
  },
  {
    id: "pdf-annotate",
    name: { en: "Annotate PDF", hi: "पीडीएफ पर टिप्पणी" },
    summary: {
      en: "Appends a final Notes page carrying your text, leaving the document untouched.",
      hi: "आख़िर में आपके टेक्स्ट वाला Notes पेज जोड़ता है; दस्तावेज़ वैसा ही रहता है।",
    },
    category: "pdf",
    input: ["pdf"], output: ["pdf"],
    engine: "browser", runsIn: "browser", network: false, status: "ready",
    accepts: ["pdf"],
    fields: [
      { type: "file", id: "file", label: FILE, accept: ["pdf"] },
      { type: "textarea", id: "notes", label: { en: "Notes", hi: "टिप्पणी" }, placeholder: "Reviewed on 2026-12-17." },
    ],
    memory: (values: Input) => (fileOf(values, "file")?.size ?? 0) * 4 + str(values, "notes").length,
    run: async (values, context) => {
      const { StandardFonts, rgb } = await import("pdf-lib");
      const notes = str(values, "notes").replace(/\r\n/g, "\n").replace(/\t/g, "    ").trim();
      if (notes === "") throw new ToolError("Write the note to add.", "जोड़ने की टिप्पणी लिखें।");
      const doc = await openPdf(values);
      const font = await doc.embedFont(StandardFonts.Helvetica);
      const page = doc.addPage([595.28, 841.89]);
      const margin = 56;
      const size = 11;
      const lineHeight = size * 1.4;
      const lines = wrapText(notes, 84).slice(0, 40);
      page.drawText("Notes", { x: margin, y: 841.89 - margin, size: 16, font, color: rgb(0.1, 0.1, 0.1) });
      let on = 2;
      for (const line of lines) {
        if (context.signal.aborted) throw new DOMException("Cancelled", "AbortError");
        if (line !== "") {
          page.drawText(line, { x: margin, y: 841.89 - margin - 24 - on * lineHeight, size, font, color: rgb(0.15, 0.15, 0.15) });
        }
        on += 1;
      }
      return pdfBlob(await doc.save(), "annotated.pdf");
    },
  },
];
