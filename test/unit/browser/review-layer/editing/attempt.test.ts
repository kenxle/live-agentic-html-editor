/*
 * read-when: Changing what an error in one step of an edit does to the steps after it, or when this test fails.
 */

import assert from "node:assert/strict";
import test from "node:test";

import { attempt, attemptEach } from "../../../../../src/browser/review-layer/editing/attempt.ts";

function heldMicrotasks(t: test.TestContext): (() => void)[] {
  const held: (() => void)[] = [];
  t.mock.method(globalThis, "queueMicrotask", (run: () => void) => {
    held.push(run);
  });
  return held;
}

test("a step that works gives its answer and says nothing", (t) => {
  const held = heldMicrotasks(t);
  assert.equal(attempt(() => "saved", null), "saved");
  assert.equal(held.length, 0);
});

test("a step that fails gives the other answer, and its own error is thrown a moment later", (t) => {
  const held = heldMicrotasks(t);
  const broken = new Error("a patch of the page");
  const got = attempt<string | null>(() => {
    throw broken;
  }, null);
  assert.equal(got, null);
  assert.equal(held.length, 1);
  assert.throws(() => held[0]?.(), broken);
});

test("every step runs, whatever the ones before it did", (t) => {
  const held = heldMicrotasks(t);
  const ran: string[] = [];
  const fails = (name: string) => () => {
    ran.push(name);
    throw new Error(name);
  };
  attemptEach(fails("save"), () => ran.push("hide"), fails("release"), () => ran.push("last"));
  assert.deepEqual(ran, ["save", "hide", "release", "last"]);
  assert.equal(held.length, 2);
});
