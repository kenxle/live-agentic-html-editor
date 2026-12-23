// read-when: Changing how the rail restores its state after a reload that LAHE started, or when its tests fail.

// The rail comes back from a reload LAHE started, exactly as it was.
//
// Ken clicked a toast, the rail opened on the card, and two seconds later a
// rebuild for a different review reloaded the page. The rail came back in its
// default state and the card he was reading "disappeared out from in front of
// me". The viewport marker already carried the PAGE; this carries the TOOL.
//
// This is the rail's half: overlay.js says what the rail was showing and puts it
// back. The marker's half is
// test/unit/browser/review-layer/review/rail-marker.test.ts.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const overlay = require("../../src/layer/overlay.js");
const storeModule = require("../../src/layer/store.js");

// --- what the rail says about itself ------------------------------------------

test("a headless rail still reports its own state, and takes it back", () => {
  const store = storeModule.createStore({ storage: null });
  const rail = overlay.createRail({ store: store, reviewId: "review-1" });

  rail.collapse(true);
  assert.deepEqual(rail.railState(), { collapsed: true, tab: "active", scroll: 0, focused: null });

  // The state a toast leaves behind: open, on Done.
  rail.applyRailState({ collapsed: false, tab: "done", scroll: 0, focused: null });
  assert.equal(rail.isCollapsed(), false);
  assert.equal(rail.currentTab(), "done");
});

test("restoring is not a new preference: what the reviewer chose is left alone", () => {
  const store = storeModule.createStore({ storage: null });
  const rail = overlay.createRail({ store: store, reviewId: "review-1" });

  // The reviewer's own choice: keep the rail closed.
  rail.collapse(true);
  const chosen = store.readUiPreferences("review-1").collapsed;
  assert.equal(chosen, true);

  // A toast opened it, and the reload puts it back open. That is restoring what
  // was on screen, not the reviewer deciding they now like the rail open.
  rail.applyRailState({ collapsed: false, tab: "active", scroll: 0, focused: null });
  assert.equal(rail.isCollapsed(), false, "on screen, it is open");
  assert.equal(store.readUiPreferences("review-1").collapsed, true, "and their standing choice is untouched");
});

test("an unknown tab or a card that is gone is ignored rather than obeyed", () => {
  const store = storeModule.createStore({ storage: null });
  const rail = overlay.createRail({ store: store, reviewId: "review-1" });

  const applied = rail.applyRailState({ collapsed: false, tab: "nonsense", scroll: -5, focused: "c_gone" });
  assert.equal(applied.tab, null);
  assert.equal(applied.focused, null);
  assert.equal(rail.currentTab(), "active", "the rail is still on a tab that exists");
});
