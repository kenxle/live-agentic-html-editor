/*
 * read-when: Changing what a comment is tied to with no page to read, or when these tests fail.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { elementForPick, headingTextFor } from "../../../../../src/browser/review-layer/review/comment-target.ts";

test("nothing to walk from has no heading and nothing to pick", () => {
  assert.equal(headingTextFor(null, null), null);
  assert.equal(headingTextFor(undefined, undefined), null);
  assert.equal(elementForPick(null), null);
});
