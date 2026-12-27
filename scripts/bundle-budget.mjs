// First-load JS budget check. Run via `npm run test:budget`.
//
// Measures what a fresh page load must download as JavaScript: the
// <script type="module"> entry and every <link rel="modulepreload"> in
// .build/web/index.html, then sums the byte sizes of those files under
// .build/web/assets. Lazily imported chunks (dynamic import()) are not
// first-load and are excluded by construction, because only assets named
// in index.html are counted.
//
// Fails (exit 1) when the measured bytes exceed FIRST_LOAD_BUDGET_BYTES.
// Baseline measured 2026-12-16 in .build/web: 3,094,836 bytes
// (index-rSAky7N7.js, the single module entry; no modulepreload links).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// ceil(baseline * 1.10): 10% headroom over the 2026-12-16 measurement of
// 3,094,836 bytes. Tighten this when lane-b moves heavy deps behind
// dynamic import(); raise it only with a dated comment explaining why.
const FIRST_LOAD_BUDGET_BYTES = Math.ceil(3_094_836 * 1.10); // = 3,404,320

const projectRoot = path.resolve(path.dirname(path.dirname(fileURLToPath(import.meta.url))));
const webDir = path.join(projectRoot, ".build", "web");
const indexPath = path.join(webDir, "index.html");

function fail(msg) {
  console.error(`bundle budget: ${msg}`);
  process.exit(1);
}

if (!fs.existsSync(indexPath)) {
  fail("no build found at .build/web/index.html — run npm run build first");
}

const html = fs.readFileSync(indexPath, "utf8");

// Pull every <script ...> and <link ...> tag, then keep the ones that are
// a module entry or a modulepreload, whatever the attribute order.
const tags = html.match(/<(?:script|link)\b[^>]*>/g) ?? [];
const srcs = [];
for (const tag of tags) {
  const isModuleScript = /^<script\b/i.test(tag) && /type\s*=\s*["']module["']/i.test(tag);
  const isModulepreload = /^<link\b/i.test(tag) && /rel\s*=\s*["']modulepreload["']/i.test(tag);
  if (!isModuleScript && !isModulepreload) continue;
  const m = tag.match(/\b(?:src|href)\s*=\s*["']([^"']+)["']/i);
  if (m) srcs.push(m[1]);
}

if (srcs.length === 0) {
  fail("index.html references no module scripts — unexpected build output");
}

let total = 0;
const seen = new Set();
for (const src of srcs) {
  // Strip any URL origin/query; the build serves assets from .build/web.
  let rel = src.replace(/^https?:\/\/[^/]+/, "").split("?")[0].split("#")[0];
  rel = rel.replace(/^\/+/, "");
  let abs = path.resolve(webDir, rel);
  if (!fs.existsSync(abs)) {
    // Builds with a non-root base (e.g. VITE_BASE) still ship assets in
    // .build/web/assets; fall back to the file name.
    const fallback = path.join(webDir, "assets", path.basename(rel));
    if (fs.existsSync(fallback)) abs = fallback;
    else fail(`asset from index.html not found in .build/web: ${src}`);
  }
  if (!seen.has(abs)) {
    seen.add(abs);
    total += fs.statSync(abs).size;
  }
}

const fmt = (bytes) => `${(bytes / 1024).toFixed(1)} KB (${bytes} bytes)`;
console.log(`first-load JS: ${srcs.length} file(s)`);
for (const abs of seen) {
  console.log(`  ${path.relative(webDir, abs)}  ${fs.statSync(abs).size} bytes`);
}
console.log(`measured: ${fmt(total)}`);
console.log(`budget:   ${fmt(FIRST_LOAD_BUDGET_BYTES)}`);
if (total > FIRST_LOAD_BUDGET_BYTES) {
  console.log("FAIL: first-load JS exceeds the budget");
  process.exit(1);
}
console.log("PASS: first-load JS within budget");
