// read-when: Changing what the edit surface answers with no edit open, or when its test fails.

// Everything that needs a caret, a repaint, or a real keystroke is a browser
// test (test/browser/editing_*.spec.js). The rules are tested beside their
// modules, in test/unit/browser/review-layer/editing/.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const editing = require("../../src/layer/editing.js");

test("committing nothing, with nothing open, does nothing", () => {
  const surface = editing.createEditing({ document: null, reviewId: "r1" });
  assert.equal(surface.isEditing(), false);
  assert.equal(surface.commit({ reason: "escape" }), null);
  assert.equal(surface.state().open, false);
});
