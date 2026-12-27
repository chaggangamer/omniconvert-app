// Accessibility snapshot checks over the built site. Serves .build/web,
// opens the home page, a ready tool page and settings, and audits each
// page's accessibility tree (read over CDP, since page.accessibility was
// removed from Playwright):
//   a) every button, link and input has an accessible name
//   b) every form field has a label (label element or aria-label)
//   c) headings never skip a level
//   d) the page has exactly one h1
// Run: node scripts/a11y-check.mjs
// Requires PLAYWRIGHT_BROWSERS_PATH pointing at .build/browsers.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname } from "node:path";
import { chromium } from "playwright";

const ROOT = ".build/web";
const PORT = 4177;
const MIME = {
  ".html": "text/html", ".js": "text/javascript", ".css": "text/css",
  ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json", ".json": "application/json",
};

const server = createServer(async (req, res) => {
  const path = req.url.split("?")[0] === "/" ? "/index.html" : req.url.split("?")[0];
  try {
    res.writeHead(200, { "content-type": MIME[extname(path)] ?? "application/octet-stream" });
    res.end(await readFile(join(ROOT, path)));
  } catch {
    // SPA: anything unknown gets the shell (hash routing handles the rest).
    res.writeHead(200, { "content-type": "text/html" });
    res.end(await readFile(join(ROOT, "index.html")));
  }
});

const PAGES = [
  ["home", "/#/"],
  ["tool", "/#/tool/json-format"],
  ["settings", "/#/settings"],
];

// Roles that must carry a name, and the subset of those that are form fields.
const NAMED_ROLES = new Set([
  "button", "link", "textbox", "searchbox", "combobox", "checkbox",
  "radio", "switch", "slider", "progressbar", "tab", "menuitem",
]);
const FIELD_ROLES = new Set(["textbox", "searchbox", "combobox", "checkbox", "radio", "switch", "slider"]);

const roleOf = (node) => node.role?.value ?? "";
const nameOf = (node) => (node.name?.value ?? "").trim();
const levelOf = (node) => node.properties?.find((property) => property.name === "level")?.value?.value;

/** Depth-first walk collecting every node that is not itself ignored.
    Chromium marks wrapper nodes ignored while their children stay visible,
    so the walk must descend through them; truly hidden descendants carry
    their own ignored flag. */
function visibleNodes(nodes) {
  const byId = new Map(nodes.map((node) => [node.nodeId, node]));
  const root = nodes.find((node) => roleOf(node) === "RootWebArea") ?? nodes[0];
  const out = [];
  const walk = (node) => {
    if (!node.ignored && roleOf(node) !== "RootWebArea") out.push(node);
    for (const childId of node.childIds ?? []) {
      const child = byId.get(childId);
      if (child) walk(child);
    }
  };
  walk(root);
  return out;
}

function audit(nodes) {
  const visible = visibleNodes(nodes);
  const violations = [];
  for (const node of visible) {
    const role = roleOf(node);
    const name = nameOf(node);
    if (FIELD_ROLES.has(role) && !name) {
      violations.push(`form field role "${role}" has no label`);
    } else if (NAMED_ROLES.has(role) && !name) {
      violations.push(`role "${role}" has no accessible name`);
    }
  }
  const headings = visible.filter((node) => roleOf(node) === "heading");
  const h1 = headings.filter((node) => levelOf(node) === 1).length;
  if (h1 !== 1) violations.push(`expected exactly one h1, found ${h1}`);
  for (let index = 1; index < headings.length; index += 1) {
    const previous = levelOf(headings[index - 1]);
    const level = levelOf(headings[index]);
    if (level > previous + 1) {
      violations.push(`heading level jumps from h${previous} to h${level} ("${nameOf(headings[index])}")`);
    }
  }
  return [...new Set(violations)];
}

await new Promise((resolve) => server.listen(PORT, "127.0.0.1", resolve));
const browser = await chromium.launch();
const results = [];
try {
  for (const [label, route] of PAGES) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    await page.goto(`http://127.0.0.1:${PORT}${route}`, { waitUntil: "networkidle" });
    const cdp = await context.newCDPSession(page);
    const { nodes } = await cdp.send("Accessibility.getFullAXTree");
    const violations = audit(nodes);
    results.push({ label, violations });
    console.log(`${violations.length === 0 ? "PASS" : "FAIL"}  ${label}${route}`);
    for (const violation of violations) console.log(`  - ${violation}`);
    await context.close();
  }
} finally {
  await browser.close();
  server.close();
}

const failed = results.filter((result) => result.violations.length > 0);
const total = results.reduce((sum, result) => sum + result.violations.length, 0);
console.log(`\n${results.length - failed.length}/${results.length} pages passed, ${total} violation${total === 1 ? "" : "s"}`);
process.exit(failed.length === 0 ? 0 : 1);
