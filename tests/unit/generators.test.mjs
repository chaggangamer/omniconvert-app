// Tests for the generator batch: reference tables, gitignore, README and
// conventional-commit builders.
import test from "node:test";
import assert from "node:assert/strict";

import { findTool } from "../../src/tools/registry.ts";

const context = { signal: new AbortController().signal, progress: () => {}, lang: "en" };
const run = async (id, values) => (await findTool(id).run(values, context)).text;
const rejectText = async (id, values) => {
  try {
    await findTool(id).run(values, context);
    return null;
  } catch (error) {
    return error.text ? error.text.en : error.message;
  }
};

test("reference serves each table with a title and real rows", async () => {
  const http = await run("reference", { table: "http" });
  assert.ok(http.startsWith("HTTP status classes and common codes"), "english title first");
  assert.ok(http.includes("| 1xx |") && http.includes("| 404 |") && http.includes("Not Found"));
  const mime = await run("reference", { table: "mime" });
  assert.ok(mime.startsWith("Common MIME types") && mime.includes("| png | image/png |"));
  const entities = await run("reference", { table: "entities" });
  assert.ok(entities.startsWith("HTML entities") && entities.includes("| & | &amp; |"));
  const keys = await run("reference", { table: "keys" });
  assert.ok(keys.startsWith("Keyboard key names") && keys.includes("| ArrowUp |"));
});

test("reference titles follow the UI language", async () => {
  const hindi = await findTool("reference").run({ table: "http" },
    { ...context, lang: "hi" });
  assert.ok(hindi.text.startsWith("HTTP स्थिति श्रेणियाँ"), "hindi title first");
  assert.ok(hindi.text.includes("| --- |"), "table skeleton unchanged");
});

test("gitignore merges chosen presets under section comments", async () => {
  const nodeRust = await run("gitignore", { node: true, rust: true });
  assert.ok(nodeRust.includes("# Node") && nodeRust.includes("node_modules/"));
  assert.ok(nodeRust.includes("# Rust") && nodeRust.includes("/target"));
  assert.ok(!nodeRust.includes("__pycache__") && !nodeRust.includes(".DS_Store"));
  const all = await run("gitignore", {
    node: true, python: true, rust: true, macos: true, windows: true, vs: true, onedrive: true,
  });
  for (const marker of ["__pycache__/", ".DS_Store", "Thumbs.db", ".vs/", "~$*"]) {
    assert.ok(all.includes(marker), `every preset contributes: ${marker}`);
  }
  const sections = all.split("\n").filter((line) => line.startsWith("# ")).length;
  assert.equal(sections, 7, "one section comment per preset");
  assert.match(await rejectText("gitignore", {}), /preset/i);
});

test("readme-generator builds clean markdown and omits empty sections", async () => {
  const full = await run("readme-generator", {
    name: "OmniConvert",
    description: "Local-first browser toolbox.",
    features: "Fast\n\nOffline\n",
    install: "npm i omni",
    usage: "import { convert } from 'omni'",
    licence: "MIT",
  });
  assert.equal(full,
    [
      "# OmniConvert",
      "",
      "Local-first browser toolbox.",
      "",
      "## Features",
      "",
      "- Fast",
      "- Offline",
      "",
      "## Install",
      "",
      "```sh",
      "npm i omni",
      "```",
      "",
      "## Usage",
      "",
      "```",
      "import { convert } from 'omni'",
      "```",
      "",
      "## Licence",
      "",
      "MIT",
      "",
    ].join("\n"));
  const bare = await run("readme-generator", { name: "Solo" });
  assert.equal(bare, "# Solo\n", "no filler sections when nothing is given");
  assert.match(await rejectText("readme-generator", { name: "  " }), /name/i);
});

test("commit-generator assembles the conventional message with footer", async () => {
  const full = await run("commit-generator", {
    type: "feat", scope: "api", subject: "add retry to uploads.",
    body: "Retries twice with backoff.", breaking: true, breakingText: "The old client option is gone.",
  });
  assert.equal(full,
    "feat(api): add retry to uploads\n"
    + "\n"
    + "Retries twice with backoff.\n"
    + "\n"
    + "BREAKING CHANGE: The old client option is gone.\n");
  const plain = await run("commit-generator", { type: "fix", subject: "clamp the zoom level" });
  assert.equal(plain, "fix: clamp the zoom level\n", "no scope, no body, no footer");
  assert.match(await rejectText("commit-generator", { type: "fix", subject: "   " }), /subject/i);
});
