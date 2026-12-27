import assert from "node:assert/strict";
import { test } from "node:test";
import { pollQueue } from "../src/queuePoll.ts";

test("a failed poll reports the error and schedules another request", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  let calls = 0;
  const errors = [];
  const updates = [];
  const stop = pollQueue(async () => {
    if (++calls === 1) throw new Error("IPC unavailable");
    return ["job"];
  }, (jobs) => updates.push(jobs), (error) => errors.push(error.message));

  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(errors, ["IPC unavailable"]);
  context.mock.timers.tick(1799);
  assert.equal(calls, 1);
  context.mock.timers.tick(1);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(updates, [["job"]]);
  stop();
  context.mock.timers.tick(15_000);
  assert.equal(calls, 2);
});
