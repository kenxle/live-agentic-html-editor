// read-when: Changing how the rail names the window that holds a review, or when its tests fail.

// The elapsed phrase the helper and the rail both say. Which records belong to
// the page is tested in test/unit/domain/page-identity.test.ts.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

// ---------------------------------------------------------------------------
// The elapsed phrase, one home. Its own cases are in
// test/unit/domain/elapsed.test.ts; these check the rail says it too.
// ---------------------------------------------------------------------------

test("the helper's refusal and the rail's chip say the same words", () => {
  const store = require("../../src/layer/store.js");
  const since = new Date(Date.now() - 4 * 60 * 1000).toISOString();
  const described = store.createStore().describeHolder({ path: "/docs/report.html", since: since });
  assert.equal(described, "the window on docs/report.html, open for the last 4 minutes");
});

// A holder named by a name nobody can read is a refusal that points nowhere.
test("the refusal still names the window when the holder is served at the root", () => {
  const store = require("../../src/layer/store.js");
  const made = store.createStore();
  assert.match(made.describeHolder({ path: "/" }), /the window on \//);
  // Two folders' index.html are two windows, and the sentence says which.
  assert.match(made.describeHolder({ path: "/notes/index.html" }), /notes\/index\.html/);
  assert.match(made.describeHolder({ path: "/deck/index.html" }), /deck\/index\.html/);
});
