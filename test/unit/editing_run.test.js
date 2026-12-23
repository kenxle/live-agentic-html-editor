// read-when: Changing what protection offers an open edit, or when its test fails.

// The editor's words are tested in test/unit/browser/review-layer/editing/edit-words.test.ts.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const protect = require("../../src/layer/protect.js");

test("protection offers the two seams a run session needs", () => {
  assert.equal(typeof protect.rebindTo, "function");
  assert.equal(typeof protect.protectedBlocks, "function");
  assert.equal(protect.protectedBlocks(), null, "outside a restore there is nothing to hand back");
});
