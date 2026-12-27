// Print the license of every package in node_modules, sorted, with the direct
// dependencies first. Read-only: walks the local node_modules tree, no network.
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const root = join(process.cwd(), "node_modules");
const manifest = JSON.parse(readFileSync("package.json", "utf8"));
const direct = Object.keys(manifest.dependencies ?? {})
  .concat(Object.keys(manifest.devDependencies ?? {}));

const rows = new Map();
const warn = [];

function licenseOf(dir) {
  const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  const value = pkg.license ?? pkg.licenses ?? "UNKNOWN";
  return Array.isArray(value) ? value.join(" OR ") : String(value);
}

function versionOf(dir) {
  try { return JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).version ?? "?"; }
  catch { return "?"; }
}

for (const scope of existsSync(root) ? readdirSync(root) : []) {
  if (!scope.startsWith("@")) {
    const dir = join(root, scope);
    if (!existsSync(join(dir, "package.json"))) continue;
    try { rows.set(scope, { version: versionOf(dir), license: licenseOf(dir) }); }
    catch (e) { warn.push(`${scope}: ${e.message}`); }
    continue;
  }
  for (const name of readdirSync(join(root, scope))) {
    const dir = join(root, scope, name);
    if (!existsSync(join(dir, "package.json"))) continue;
    try { rows.set(`${scope}/${name}`, { version: versionOf(dir), license: licenseOf(dir) }); }
    catch (e) { warn.push(`${scope}/${name}: ${e.message}`); }
  }
}

const copyleft = [...rows.entries()].filter(([, r]) => /GPL/i.test(r.license));
console.log(`packages: ${rows.size}`);
console.log("--- direct ---");
for (const name of direct.sort()) console.log(`${name}: ${rows.get(name)?.license ?? "not installed"}`);
console.log("--- copyleft (review before shipping) ---");
for (const [name, r] of copyleft) console.log(`${name}@${r.version}: ${r.license}`);
if (!copyleft.length) console.log("(none)");
console.log("--- all ---");
for (const [name, r] of [...rows.entries()].sort()) console.log(`${name}@${r.version}: ${r.license}`);
if (warn.length) { console.log("--- unreadable ---"); for (const w of warn) console.log(w); }
