import assert from "node:assert/strict";
import { test } from "node:test";
import { splitInputs } from "../src/jobSplit.ts";

test("independent operations get one job per file", () => {
  for (const operation of ["convert", "compress", "resize", "strip-metadata", "pdf-split"]) {
    assert.deepEqual(splitInputs(operation, ["a", "b", "c"]), [["a"], ["b"], ["c"]], operation);
  }
});

test("operations that combine files stay one job", () => {
  for (const operation of ["archive", "pdf-merge", "video-concat"]) {
    assert.deepEqual(splitInputs(operation, ["a", "b", "c"]), [["a", "b", "c"]], operation);
  }
});

test("a single file stays one job", () => {
  assert.deepEqual(splitInputs("convert", ["a"]), [["a"]]);
});
