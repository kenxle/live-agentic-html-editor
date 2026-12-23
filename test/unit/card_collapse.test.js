// read-when: Changing how cards and thread rounds fold, the one-line folded summary, or the saved fold preference, or when its tests fail.
// not-for: How folding looks in a browser; see test/browser/card_collapse.spec.js.

// Folding a card, and folding a round of a thread, headless.
//
// Ken, 2026-09-15: "I'm scrolling through comments a lot now. We should make
// individual comments in a thread collapsible, so I can close them down to a
// single line when I'm doing a lot of chatting across lots of different things."
//
// Two rules live here because both are pure, and a rule that can be argued
// about without a browser should be (the folded line itself is in
// test/unit/browser/review-layer/rail/card-words.test.ts):
//
//   THE ROUND RULE    which rounds of a thread start open
//   THE PREFERENCE    a fold survives a reload, per review and per card id
//
// What folding LOOKS like, and the reading rule it changes, are asserted in a
// real browser: test/browser/card_collapse.spec.js.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const storeModule = require("../../src/layer/store.js");
const overlay = require("../../src/layer/overlay.js");
const tabDone = require("../../src/layer/tab_done.js");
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

// --- which rounds of a thread start open -------------------------------------

test("the newest round is open, older ones fold once a thread is worth scrolling", () => {
  const round = (status) => ({ reviewer: { note: "a note" }, agent: { status: status || "handled" } });

  // Two rounds is not a scroll, so folding one of them hides a turn to save a
  // line. Both stay open.
  assert.equal(tabDone.roundStartsExpanded(round(), 0, 2), true);
  assert.equal(tabDone.roundStartsExpanded(round(), 1, 2), true);

  // Three is. The newest is what the reviewer came back for; the rest fold.
  assert.equal(tabDone.roundStartsExpanded(round(), 0, 3), false);
  assert.equal(tabDone.roundStartsExpanded(round(), 1, 3), false);
  assert.equal(tabDone.roundStartsExpanded(round(), 2, 3), true);

  // A single round is the newest round.
  assert.equal(tabDone.roundStartsExpanded(round(), 0, 1), true);
});

test("a round that needs an answer is never folded away by a rule about length", () => {
  // A question needs answering and a refusal needs its reason read. Neither is
  // something a count of rounds gets to hide.
  const asking = { reviewer: { note: "a note" }, agent: { status: record.REPLY_STATUS.QUESTION } };
  const refused = { reviewer: { note: "a note" }, agent: { status: record.REPLY_STATUS.NOT_HANDLED } };

  assert.equal(tabDone.roundStartsExpanded(asking, 0, 6), true);
  assert.equal(tabDone.roundStartsExpanded(refused, 0, 6), true);
  assert.equal(tabDone.roundStartsExpanded({ reviewer: { note: "a note" }, agent: {} }, 0, 6), false);
});

test("a long thread folds its older rounds behind one line, and only a leading run of them", () => {
  const round = (status) => ({ reviewer: { note: "a note" }, agent: { status: status || "handled" } });

  // Nothing to fold on a short thread.
  assert.equal(tabDone.foldedRoundCount([]), 0);
  assert.equal(tabDone.foldedRoundCount([round()]), 0);
  assert.equal(tabDone.foldedRoundCount([round(), round()]), 0);

  // Three or more: everything but the newest goes behind the one line.
  assert.equal(tabDone.foldedRoundCount([round(), round(), round()]), 2);
  assert.equal(tabDone.foldedRoundCount([round(), round(), round(), round(), round()]), 4);

  // A round that needs an answer stays on the card, and so does everything
  // after it, so the line holds one unbroken stretch of the oldest past.
  const asking = round(record.REPLY_STATUS.QUESTION);
  assert.equal(tabDone.foldedRoundCount([round(), asking, round(), round()]), 1);
  assert.equal(tabDone.foldedRoundCount([asking, round(), round()]), 0);
});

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

test("a folded card is not a card anyone has read", () => {
  // The one thing folding changes about reading state. Arriving on the tab a
  // folded card sits in says nothing about the words on it, because they are off
  // the screen. Opening it is what marks it read.
  const store = storeModule.createStore({ backing: memoryBacking() });
  const rail = overlay.createRail({ document: null, store: store, reviewId: REVIEW });
  const done = tabDone.createDoneTab({ store: store, reviewId: REVIEW, overlay: rail, document: null });
  done.mount();

  const item = itemOf();
  item[record.FIELD.REPLY] = {
    status: record.REPLY_STATUS.HANDLED,
    agent: "claude",
    text: "done, and here is the caveat",
    user_needs_to_see_reply: true,
    at: "2026-09-15T10:00:00.000Z",
    answering_rev: item[record.FIELD.REV]
  };
  store.write(REVIEW, item);
  rail.upsertCard(item);
  rail.setCardCollapsed(item.id, true);
  done.refresh();

  assert.deepEqual(done.unseenIds(), [item.id], "the reply is unread");

  done.markRepliesSeen(rail.paneForItem(item));
  assert.deepEqual(done.unseenIds(), [item.id], "a visit to the tab does not read a folded card");

  rail.setCardCollapsed(item.id, false);
  assert.deepEqual(done.unseenIds(), [], "opening it does");
});
