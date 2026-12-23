// read-when: Changing which page addresses the layer starts on, or when this test fails.

// The script tag's config and the remount contract's rules are in
// test/unit/browser/review-layer/boot/.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const layer = require("../../src/layer/index.js");

test("the layer no longer refuses a non-loopback origin", () => {
  // The refusal that used to live in index.js broke the file:// case, which is
  // a supported primary one. It is gone, and this is the guard against it
  // coming back in a rewrite.
  assert.equal(typeof layer.isLoopbackOrigin, "undefined");
  const source = require("node:fs").readFileSync(require.resolve("../../src/layer/index.js"), "utf8");
  assert.equal(
    /return \{ booted: false, reason: "the layer refuses to initialize on a non-loopback origin/.test(source),
    false
  );
});
