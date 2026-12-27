// Security gate for npm advisories. Runs `npm audit --json` and fails only on
// a high or critical advisory whose GHSA id is not explicitly waived here.
// Every advisory is printed, so waived and unwaived findings stay visible.
// Waiver evidence lives in docs/CLEANUP.md section B6: the flagged packages
// do not ship in the web build (the desktop app ships that same build).
// uuid is deliberately NOT waived: it ships inside exceljs's browser bundle,
// but exceljs only calls v4, so the vulnerable v3/v5/v6 paths are never
// invoked; it is moderate, so it stays listed without failing the gate.
// A NEW advisory id on the same packages is not covered by a waiver and
// fails the build, which keeps the exception narrow.
import { spawnSync } from "node:child_process";

const WAIVED = {
  unzipper: {
    ids: ["GHSA-2756-j7rr-9464"],
    reason: "Zip Slip: exceljs resolves to its browser bundle (dist/exceljs.min.js via the package browser field); grep of the shipped site finds no unzipper/PullStream code",
  },
  glob: {
    ids: ["GHSA-qxr8-q827-836c"],
    reason: "Node-only dependency of the exceljs/js-beautify chains; not bundled (no glob code in .build/web)",
  },
  minimatch: {
    ids: ["GHSA-g3hv-75wg-m249", "GHSA-c859-jr93-m5j4"],
    reason: "not bundled (no Minimatch/braceExpand markers in the shipped site)",
  },
  editorconfig: {
    ids: [],
    reason: "no own advisory; flagged only as a dependency link to waived minimatch; not bundled",
  },
};

// npm is a .cmd file on Windows, so the command runs through the shell; it is
// a fixed literal (no interpolated input), which keeps that safe.
const audit = spawnSync("npm audit --json", {
  encoding: "utf8",
  shell: true,
});
let data;
try {
  data = JSON.parse(audit.stdout);
} catch {
  console.error("npm-audit-gate: could not parse npm audit output");
  if (audit.stdout) console.error(audit.stdout.slice(0, 2000));
  if (audit.stderr) console.error(audit.stderr.slice(0, 2000));
  process.exit(1);
}

const counts = data.metadata?.vulnerabilities ?? {};
console.log(
  `npm advisories: ${counts.total} total (${counts.moderate ?? 0} moderate, ${counts.high ?? 0} high, ${counts.critical ?? 0} critical)`,
);
console.log("gate: fail on a high/critical advisory whose GHSA id is not waived; everything else stays listed");

const failing = [];
// npm reports via[].url as a full URL; compare bare GHSA ids on both sides.
const idOf = (url) => url.replace(/.*\//, "");
for (const [name, v] of Object.entries(data.vulnerabilities)) {
  const own = v.via.filter((e) => typeof e === "object").map((e) => idOf(e.url));
  const viaNames = v.via.filter((e) => typeof e === "string");
  const waiver = WAIVED[name];
  const unwaived = own.filter((id) => !(waiver && waiver.ids.includes(id)));
  const highish = v.severity === "high" || v.severity === "critical";
  const blocking = highish && unwaived.length > 0;
  if (blocking) failing.push(name);
  let state;
  if (blocking) state = "FAIL";
  else if (own.length > 0 && unwaived.length === 0) state = "waived";
  else if (own.length > 0) state = highish ? "FAIL" : "listed (not waived)";
  else state = `dependency link${viaNames.length ? " via " + viaNames.join(", ") : ""}`;
  console.log(
    `  ${name} ${v.range} [${v.severity}] ${state}` +
      (own.length ? ` ${own.map((id) => "GHSA: " + id).join(" ")}` : "") +
      (waiver && own.length > 0 ? ` — ${waiver.reason}` : "") +
      (name === "uuid" ? " — ships inside exceljs's browser bundle, but only v4 is called (docs/CLEANUP.md B6)" : ""),
  );
}

if (failing.length > 0) {
  console.error(`FAIL: unwaived high/critical advisories on: ${failing.join(", ")}`);
  process.exit(1);
}
console.log("PASS: no high/critical advisory outside the waiver list");
