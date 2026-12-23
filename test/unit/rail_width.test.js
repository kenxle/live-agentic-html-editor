// read-when: Changing how wide the rail may be dragged and what is remembered about it, or when its tests fail.

// How wide the rail is allowed to be, and what is remembered about it.
//
// Ken: "some of these responses are getting quite thorough and long, so the
// chat rail should be drag-expandable: you should be able to drag the edge of
// it to expand it horizontally so you can read more."
//
// The resize policy itself is stated in
// test/unit/browser/review-layer/rail/rail-width.test.ts. Here is what is
// remembered, and what a rail does with it. The browser half (the grip, the
// pointer, the surfaces that keep clear of a widened rail) is
// test/browser/rail_resize.spec.js.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const overlay = require("../../src/layer/overlay.js");
const storeModule = require("../../src/layer/store.js");

const clamp = overlay.clampRailWidth;

function memoryBacking(seed) {
  const values = Object.assign(Object.create(null), seed || {});
  return {
    getItem: (key) => (Object.prototype.hasOwnProperty.call(values, key) ? values[key] : null),
    setItem: (key, value) => {
      values[key] = String(value);
    },
    removeItem: (key) => {
      delete values[key];
    },
    key: (index) => Object.keys(values)[index] || null,
    get length() {
      return Object.keys(values).length;
    }
  };
}

test("the width the reviewer dragged to survives a reload, beside the other chrome preferences", () => {
  const backing = memoryBacking();
  const store = storeModule.createStore({ backing: backing });

  store.writeUiPreferences("review-a", { collapsed: true, pill: null, width: 640 });
  const kept = store.readUiPreferences("review-a");
  assert.equal(kept.width, 640);
  assert.equal(kept.collapsed, true, "and it did not cost the other fields");

  // Stored UNCLAMPED. A window dragged narrow and then wide again gives the
  // reviewer back the width they chose, not the one the small window forced.
  store.writeUiPreferences("review-b", { collapsed: false, pill: null, width: 4000 });
  assert.equal(store.readUiPreferences("review-b").width, 4000);
  assert.equal(clamp(store.readUiPreferences("review-b").width, 1280), 896, "clamped where it is read");

  // A default width is the absence of a width, not a number standing in for one.
  assert.equal(store.readUiPreferences("review-c").width, null);
  store.writeUiPreferences("review-a", { collapsed: true, pill: null, width: "wide" });
  assert.equal(store.readUiPreferences("review-a").width, null, "and junk in the bucket is no width");
});

test("a rail with no document still answers about its width without throwing", () => {
  const store = storeModule.createStore({ backing: memoryBacking() });
  const rail = overlay.createRail({ document: null, store: store, reviewId: "review-headless" });

  assert.equal(rail.width(), null, "nothing is on screen to measure");
  assert.doesNotThrow(() => rail.setWidth(600));
  assert.deepEqual(rail.gripInfo(), { present: false, dragging: false, rect: null });
});
