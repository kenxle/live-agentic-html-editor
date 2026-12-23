/*
 * read-when: A test of the words marked as different on a conflict card fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { commonEnds } from "../../../../../src/browser/review-layer/review/conflict-card.ts";

test("the common start and end never overlap", () => {
  assert.deepEqual(commonEnds("The plan is new.", "The plan is old."), { head: "The plan is ", tail: "." });
  assert.deepEqual(commonEnds("aa", "aaa"), { head: "aa", tail: "" });
  assert.deepEqual(commonEnds("aXa", "aa"), { head: "a", tail: "a" });
  assert.deepEqual(commonEnds("same", "same"), { head: "same", tail: "" });
  assert.deepEqual(commonEnds("", "words"), { head: "", tail: "" });
  assert.deepEqual(commonEnds("one", "two"), { head: "", tail: "" });
});
