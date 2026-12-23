// read-when: Changing how cards fold or the saved fold preference, or when its tests fail.
// not-for: How folding looks in a browser; see test/browser/card_collapse.spec.js.

// Folding a card, headless.
//
// Ken, 2026-09-15: "I'm scrolling through comments a lot now. We should make
// individual comments in a thread collapsible, so I can close them down to a
// single line when I'm doing a lot of chatting across lots of different things."
//
// The preference: a fold survives a reload, per review and per card id. Which
// rounds of a thread start open is in rail/tabs/thread-view.test.ts, the folded
// line in rail/card-words.test.ts.
//
// What folding LOOKS like, and the reading rule it changes, are asserted in a
// real browser: test/browser/card_collapse.spec.js.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const storeModule = require("../../src/layer/store.js");
const overlay = require("../../src/layer/overlay.js");
const record = require("../../src/shared/record.js");

const REVIEW = "fold-review";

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

function itemOf(overrides) {
  return record.newItem(
    Object.assign(
      {
        kind: record.KIND.COMMENT,
        state: record.STATE.READY,
        note: "shorten this heading",
        page_origin: "http://127.0.0.1:4321",
        page_path: "/"
      },
      overrides || {}
    )
  );
}

// --- the preference ----------------------------------------------------------

test("a folded card is remembered per review and per card id, and only the folded ones are written", () => {
  const backing = memoryBacking();
  const store = storeModule.createStore({ backing: backing });
  const rail = overlay.createRail({ document: null, store: store, reviewId: REVIEW });

  const first = itemOf();
  const second = itemOf({ note: "and this one" });
  rail.upsertCard(first);
  rail.upsertCard(second);

  assert.equal(rail.isCardCollapsed(first.id), false, "a card starts open");
  rail.setCardCollapsed(first.id, true);

  // Only the folded one is in the bucket: an open card is the default, so
  // writing `false` for it would grow this map by one per card ever opened.
  const written = JSON.parse(backing.getItem("lahe.ui.v1:" + REVIEW));
  assert.deepEqual(written.cards, { [first.id]: true });
  assert.equal(written.collapsed, false, "the RAIL's own collapse is a different fact");

  const reloaded = overlay.createRail({ document: null, store: store, reviewId: REVIEW });
  assert.equal(reloaded.isCardCollapsed(first.id), true, "the fold survives a reload");
  assert.equal(reloaded.isCardCollapsed(second.id), false, "and the card beside it is still open");

  // Another review keeps its own list.
  assert.equal(
    overlay.createRail({ document: null, store: store, reviewId: "other-review" }).isCardCollapsed(first.id),
    false
  );

  rail.setCardCollapsed(first.id, false);
  assert.deepEqual(JSON.parse(backing.getItem("lahe.ui.v1:" + REVIEW)).cards, {});
});

test("folding a card does not forget the rail's width, its corner, or that it was collapsed", () => {
  // The bucket is written whole. Writing one field and omitting the others is
  // how a reviewer folds one card and finds the rail back at its default width.
  const backing = memoryBacking();
  const store = storeModule.createStore({ backing: backing });
  const rail = overlay.createRail({ document: null, store: store, reviewId: REVIEW });

  rail.setWidth(520);
  rail.collapse(true);
  const item = itemOf();
  rail.upsertCard(item);
  rail.setCardCollapsed(item.id, true);

  const kept = store.readUiPreferences(REVIEW);
  assert.equal(kept.width, 520);
  assert.equal(kept.collapsed, true);
  assert.deepEqual(kept.cards, { [item.id]: true });
});

test("Collapse all and Expand all act on one tab, not on the whole rail", () => {
  const store = storeModule.createStore({ backing: memoryBacking() });
  const rail = overlay.createRail({ document: null, store: store, reviewId: REVIEW });

  const comment = itemOf();
  const edit = itemOf({
    kind: record.KIND.EDIT,
    change: "sentence case",
    before: "Our Mission",
    after: "Our mission"
  });
  const handled = itemOf({ state: record.STATE.HANDLED, note: "already done" });
  rail.upsertCard(comment);
  rail.upsertCard(edit);
  rail.upsertCard(handled);
  assert.equal(rail.paneForItem(comment), overlay.TAB.ACTIVE);
  assert.equal(rail.paneForItem(edit), overlay.TAB.ACTIVE, "a hand edit is a card in Active");
  assert.equal(rail.paneForItem(handled), overlay.TAB.DONE);

  rail.setCardsCollapsed(overlay.TAB.ACTIVE, true);
  assert.equal(rail.isCardCollapsed(comment.id), true);
  assert.equal(rail.isCardCollapsed(edit.id), true, "the hand edit folds with its tab");
  assert.equal(rail.isCardCollapsed(handled.id), false, "the other tab is left alone");

  rail.setCardsCollapsed(overlay.TAB.DONE, true);
  assert.deepEqual(rail.collapsedCardIds().sort(), [comment.id, edit.id, handled.id].sort());

  rail.setCardsCollapsed(overlay.TAB.ACTIVE, false);
  assert.deepEqual(rail.collapsedCardIds(), [handled.id]);
});

