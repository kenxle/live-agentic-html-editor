// read-when: Changing the rail's saved preferences (collapse, follow-up drafts, pill corner), or when its tests fail.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const storeModule = require("../../src/layer/store.js");
const overlay = require("../../src/layer/overlay.js");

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

test("rail collapse preference is versioned, review-scoped, and defaults open", () => {
  const backing = memoryBacking();
  const store = storeModule.createStore({ backing: backing });

  const first = overlay.createRail({ document: null, store: store, reviewId: "review-a" });
  assert.equal(first.isCollapsed(), false, "a new review starts open");
  first.collapse(true);

  // The bucket is written whole, so every preference is always in it. `pill` is
  // null until the reviewer moves it off its default corner, `width` until they
  // drag the rail off its default width, `cards` is empty until they fold
  // one down to a line, and `filter` is "all" until they pick another.
  assert.deepEqual(JSON.parse(backing.getItem("lahe.ui.v1:" + "review-a")), {
    collapsed: true,
    pill: null,
    width: null,
    present: false,
    cards: {},
    filter: "all"
  });
  assert.equal(
    overlay.createRail({ document: null, store: store, reviewId: "review-a" }).isCollapsed(),
    true,
    "the same review restores its choice"
  );
  assert.equal(
    overlay.createRail({ document: null, store: store, reviewId: "review-b" }).isCollapsed(),
    false,
    "another review keeps the default"
  );

  first.collapse(false);
  assert.equal(
    overlay.createRail({ document: null, store: store, reviewId: "review-a" }).isCollapsed(),
    false,
    "expansion is persisted as well"
  );
});

test("denied and malformed preference storage degrades to an open, usable rail", () => {
  const denied = {
    getItem: () => {
      throw new Error("storage denied");
    },
    setItem: () => {
      throw new Error("storage denied");
    }
  };
  const deniedStore = storeModule.createStore({ backing: denied });
  const rail = overlay.createRail({ document: null, store: deniedStore, reviewId: "review-denied" });

  assert.equal(rail.isCollapsed(), false);
  assert.doesNotThrow(() => rail.collapse(true));
  assert.equal(rail.isCollapsed(), true, "the in-memory choice still works");

  const corruptBacking = memoryBacking({
    ["lahe.ui.v1:review-corrupt"]: "{not json"
  });
  const corruptStore = storeModule.createStore({ backing: corruptBacking });
  assert.equal(corruptStore.readUiPreferences("review-corrupt").collapsed, false);
  assert.equal(
    overlay.createRail({ document: null, store: corruptStore, reviewId: "review-corrupt" }).isCollapsed(),
    false
  );
});

// ---------------------------------------------------------------------------
// Where the reviewer put the pill
// ---------------------------------------------------------------------------
//
// The pill sits bottom-right, which is out of the way of most pages and not out
// of the way of all of them. Ken, on a site with its own bottom bar for thumb
// reach: "it's covering the buttons and i need to drag it to a different
// location." The tool is a guest on somebody else's page and cannot know what is
// underneath it, so the reviewer moves it and the choice is remembered.

