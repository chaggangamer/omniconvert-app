// Removes project-owned build output only. Run via `npm run clean`.
// Flags:
//   --dry-run  print what would be removed and the freed size; delete nothing
//   --deep     additionally remove .build/browsers (Playwright browsers,
//              ~300 MB re-download on the next browser check)
// Every path is anchored to this script's own directory (import.meta.url),
// so the script cannot act on a different working directory.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptPath = fileURLToPath(import.meta.url);
const projectRoot = path.resolve(path.dirname(path.dirname(scriptPath)));

// Build output owned by the project. .build/wt normally holds active git
// worktrees while lanes run; once lanes are merged it is leftover scaffolding.
// .build/test, .build/web-subpath and .build/big.bin are scratch written by
// the site tests and the browser checks and rebuilt on every run.
const DIR_TARGETS = [".build/web", ".build/wt", ".build/tmp", ".build/test", ".build/web-subpath", "dist", "dist-phone"];
const FILE_TARGETS = [".build/big.bin"];
const DEEP_TARGETS = [".build/browsers"];
const LOG_DIR = ".build";

const usage = `usage: node scripts/clean.mjs [--dry-run] [--deep]

Removes project-owned build output only, anchored to the project root:
  .build/web .build/wt .build/tmp .build/test .build/web-subpath .build/big.bin
  dist dist-phone .build/*.log
  (--deep also removes .build/browsers)

Never touches: source, node_modules, .git, public, brand, docs, or anything
outside the project folder.`;

function fail(msg) {
  console.error(msg);
  console.error(usage);
  process.exit(1);
}

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const deep = args.includes("--deep");
for (const arg of args) {
  if (arg !== "--dry-run" && arg !== "--deep" && arg !== "-h" && arg !== "--help") {
    fail(`unknown argument: ${arg}`);
  }
}
if (args.includes("-h") || args.includes("--help")) {
  console.log(usage);
  process.exit(0);
}

// Walk a directory without following symlinks/junctions (a junction is counted
// by its own size, not its target's).
function treeSize(absPath) {
  let total = 0;
  const st = fs.lstatSync(absPath);
  if (st.isSymbolicLink()) return st.size;
  if (st.isFile()) return st.size;
  if (!st.isDirectory()) return st.size;
  for (const entry of fs.readdirSync(absPath, { withFileTypes: true })) {
    total += treeSize(path.join(absPath, entry.name));
  }
  return total;
}

function fmt(bytes) {
  if (bytes >= 2 ** 30) return `${(bytes / 2 ** 30).toFixed(1)}G`;
  if (bytes >= 2 ** 20) return `${(bytes / 2 ** 20).toFixed(1)}M`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)}K`;
  return `${bytes}B`;
}

// Collect existing removal candidates as { rel, abs, size }.
function collect() {
  const items = [];
  const push = (rel) => {
    const abs = path.resolve(projectRoot, rel);
    if (!abs.startsWith(projectRoot + path.sep)) {
      fail(`refusing to touch path outside project root: ${rel}`);
    }
    if (fs.existsSync(abs)) {
      items.push({ rel, abs, size: treeSize(abs) });
    }
  };
  for (const rel of DIR_TARGETS) push(rel);
  for (const rel of FILE_TARGETS) push(rel);
  if (deep) for (const rel of DEEP_TARGETS) push(rel);
  // .build/*.log files
  const buildDir = path.resolve(projectRoot, LOG_DIR);
  if (fs.existsSync(buildDir)) {
    for (const entry of fs.readdirSync(buildDir, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.endsWith(".log")) {
        const abs = path.join(buildDir, entry.name);
        items.push({
          rel: `${LOG_DIR}/${entry.name}`,
          abs,
          size: fs.lstatSync(abs).size,
        });
      }
    }
  }
  return items;
}

const items = collect();
let total = 0;

if (items.length === 0) {
  console.log(dryRun ? "nothing to remove (dry run)" : "nothing to remove");
  process.exit(0);
}

if (deep) {
  console.log("WARNING: --deep also removes .build/browsers; Playwright browsers will re-download ~300 MB on the next browser check.");
}
if (!dryRun && items.some((item) => item.rel === ".build/wt")) {
  console.log("WARNING: removing .build/wt discards any git worktrees living there.");
}

for (const item of items) {
  const line = `${item.rel} ${fmt(item.size)}`;
  if (dryRun) {
    console.log(`would remove ${line}`);
  } else {
    fs.rmSync(item.abs, { recursive: true, force: true });
    console.log(`removed ${line}`);
  }
  total += item.size;
}

console.log(`${dryRun ? "total freed " : "total removed "}${fmt(total)}`);
if (dryRun) console.log("dry run: nothing was deleted");
