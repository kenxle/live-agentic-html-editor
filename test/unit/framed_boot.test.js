// read-when: Changing the rule that a document inside an iframe does not boot the layer (src/layer/index.js), or when its tests fail.
// not-for: The browser half; see test/browser/framed_boot.spec.js.

// The framed decision: a document inside an iframe does not boot.
//
// The bug it stands for is reveal.js's speaker-notes window, which embeds the
// same deck in an iframe. Both copies carried the script tag, both booted, and
// the two fought over the review's window claim.
//
// The rule itself is in test/unit/browser/review-layer/boot/frame-rule.test.ts;
// test/browser/framed_boot.spec.js checks the wiring against a real page that
// frames a real child.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const layer = require("../../src/layer/index.js");
const protocol = require("../../src/shared/protocol.js");

test("boot in a frame returns the reason and mounts nothing", () => {
  const win = { top: {} };
  const doc = {
    querySelector: () => null,
    body: {}
  };
  const result = layer.boot({ window: win, document: doc, review: "rev-framed", token: "t" });
  assert.equal(result.booted, false);
  assert.equal(result.skipped, layer.SKIPPED_FRAMED);
  assert.match(result.reason, /inside a frame/);
  assert.match(result.reason, new RegExp(protocol.SCRIPT_ATTR.FRAMES));
  assert.equal(layer.booted(), null, "nothing was wired, so there is no handle");
  assert.equal(layer.skipped, layer.SKIPPED_FRAMED, "and the module says why");
});

test("a frame with no review id is silent too, and never throws in a window nobody looks at", () => {
  const result = layer.boot({ window: { top: {} }, document: { querySelector: () => null, body: {} } });
  assert.equal(result.skipped, layer.SKIPPED_FRAMED);
});
