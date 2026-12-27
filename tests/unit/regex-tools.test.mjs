// Tests for the regex tool: pure matching, and the worker client that keeps
// a catastrophic pattern from hanging forever.
import test from "node:test";
import assert from "node:assert/strict";
import { Worker as NodeWorker } from "node:worker_threads";

import { MATCH_LIMIT, compilePattern, listMatches } from "../../src/lib/regex.ts";
import { askWorker } from "../../src/workers/client.ts";
import { findTool } from "../../src/tools/registry.ts";

const context = { signal: new AbortController().signal, progress: () => {}, lang: "en" };
const failure = (fn) => {
  try {
    fn();
    return null;
  } catch (error) {
    return error.text ? error.text.en : error.message;
  }
};

test("compilePattern rejects bad patterns and unknown flags", () => {
  assert.match(failure(() => compilePattern("(unclosed", "")), /not valid/);
  assert.match(failure(() => compilePattern("a", "xz")), /flags are not supported/);
  assert.ok(compilePattern("a", "gi") instanceof RegExp);
});

test("listMatches reports matches, groups and the cap", () => {
  const email = compilePattern("\\w+@(\\w+)\\.com", "g");
  const found = listMatches("ada@x.com bob@y.com", email);
  assert.deepEqual(found.matches.map((m) => m.text), ["ada@x.com", "bob@y.com"]);
  assert.deepEqual(found.matches[0].groups, ["x"]);
  const one = listMatches("ada@x.com bob@y.com", compilePattern("\\w+@\\w+\\.com", "i"));
  assert.equal(one.matches.length, 1, "a non-global pattern stops after the first match");
  const many = "ab".repeat(MATCH_LIMIT + 10);
  const capped = listMatches(many, compilePattern("ab", "g"));
  assert.equal(capped.matches.length, MATCH_LIMIT);
  assert.equal(capped.capped, true);
  // A zero-length match must not loop forever.
  assert.equal(listMatches("aaa", compilePattern("x*", "g")).matches.length, 4);
});

function nodePort(code) {
  let terminated = false;
  const worker = new NodeWorker(code, { eval: true });
  const port = {
    postMessage: (message) => worker.postMessage(message),
    terminate: () => {
      terminated = true;
      return worker.terminate();
    },
    onmessage: null,
    onmessageerror: null,
    onerror: null,
    get terminated() {
      return terminated;
    },
  };
  worker.on("message", (data) => port.onmessage?.({ data }));
  worker.on("error", (error) => port.onerror?.({ message: error.message }));
  worker.on("messageerror", () => port.onmessageerror?.({}));
  return port;
}

test("askWorker passes the answer through and cleans up", async () => {
  const port = nodePort(
    "const {parentPort}=require('node:worker_threads');parentPort.on('message',m=>parentPort.postMessage({ok:true,echo:m}));");
  const answer = await askWorker(port, { hello: 1 }, 2000);
  assert.deepEqual(answer, { ok: true, echo: { hello: 1 } });
  await port.terminate();
});

test("askWorker stops a stuck worker at the deadline", async () => {
  const port = nodePort(
    "const {parentPort}=require('node:worker_threads');parentPort.on('message',()=>{/* never answers */});");
  await assert.rejects(askWorker(port, {}, 120), (error) => error.name === "DeadlineError");
  assert.equal(port.terminated, true);
});

test("askWorker honours the caller's abort without terminating", async () => {
  const port = nodePort(
    "const {parentPort}=require('node:worker_threads');parentPort.on('message',()=>{/* never answers */});");
  const controller = new AbortController();
  const pending = askWorker(port, {}, 5000, controller.signal);
  controller.abort();
  await assert.rejects(pending, (error) => error.name === "AbortError");
  assert.equal(port.terminated, false, "a shared worker survives a mere cancel");
  await port.terminate();
});

test("a catastrophic regex is terminated instead of hanging", async () => {
  const port = nodePort([
    "const {parentPort}=require('node:worker_threads');",
    "parentPort.on('message',()=>{",
    "  const re = new RegExp('(a+)+$');",
    "  re.exec('a'.repeat(28)+'b');",
    "  parentPort.postMessage({ok:true});",
    "});",
  ].join(""));
  const started = Date.now();
  await assert.rejects(askWorker(port, { run: true }, 400), (error) => error.name === "DeadlineError");
  assert.ok(Date.now() - started < 3000, "the client did not wait for the match");
  assert.equal(port.terminated, true);
});

test("the regex tool wires through and refuses to run without worker support", async () => {
  const tool = findTool("regex-test");
  await assert.rejects(tool.run({ pattern: "\\d+", flags: "g", text: "1 2 3" }, context),
    /Web Worker/, "outside a browser the tool says so instead of running on the main thread");
});
