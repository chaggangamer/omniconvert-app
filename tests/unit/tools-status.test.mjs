// The checked-in docs/TOOLS_STATUS.md must match the registry, or this test
// fails and docs drift is caught before a commit.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

test("docs/TOOLS_STATUS.md matches the registry", () => {
  execFileSync(process.execPath, ["scripts/tools-status.mjs", "--check"], { stdio: "pipe" });
});

test("the status table carries the totals the docs quote", () => {
  const table = readFileSync("docs/TOOLS_STATUS.md", "utf8");
  const total = /total \| (\d+)/.exec(table);
  const ready = /\| ready \| (\d+)/.exec(table);
  assert.ok(total && Number(total[1]) > 100, "registry has grown past 100 rows");
  assert.ok(ready && Number(ready[1]) > 20, "at least 20 tools are ready");
  const gated = /gated \(needs data or browser support\) \| (\d+)/.exec(table);
  assert.ok(gated, "the gated row is present");
  assert.equal(Number(gated[1]), 0,
    "image-ocr and video-convert-browser are verified in real browsers; no gated rows remain");
});

test("will-not-do rows carry wont statuses and the table counts them", async () => {
  const { findTool } = await import("../../src/tools/registry.ts");
  for (const id of ["pdf-edit", "pdf-redact"]) {
    assert.match(String(findTool(id).status), /^wont:/, `${id} is documented will-not-do`);
  }
  const { renderStatus } = await import("../../scripts/tools-status.mjs");
  const table = renderStatus();
  assert.match(table, /will not be built \(licence or trust blocker\) \| 2/);
});
