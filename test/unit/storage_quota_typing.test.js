// read-when: Changing how a full browser storage is handled while typing, or when its tests fail.

// A full browser storage stops being a thrown exception in a keystroke handler.
//
// The 2026-09-16 memory audit, finding 1: with the helper down the outbox grows
// one entry per keystroke until browser storage hits its quota, and store.js's
// writeJson then throws out of the input handler. Whatever the reviewer was
// typing into stops taking keystrokes, and the only sign is a console error.
//
// The rule now: a quota failure during typing keeps the words on screen, raises
// the failure through the rail's own failure list, and does not come back out
// of the handler. EVERY OTHER ERROR IS STILL LOUD.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const storeModule = require("../../src/browser/review-layer/storage/store.ts");
const commentsModule = require("../../src/browser/review-layer/review/comments.ts");
const record = Object.assign({}, require("../../src/contract/record.ts"), require("../../src/domain/item-revisions.ts"));

const PAGE = { origin: "http://127.0.0.1:4000", path: "/plan", title: "Plan", seq: 1, source_hint: null };

// A backing that accepts writes until it is told to be full. Every read still
// works, which is what a real quota does: the bytes already stored are fine.
function fullBacking() {
  const values = Object.create(null);
  // `refuseKey` is the sharper instrument: storage with room for one bucket and
  // not the other, which is how the outbox gets to run ahead of the records.
  const state = { full: false, refuseKey: null };
  return {
    values: values,
    state: state,
    getItem: (key) => (Object.prototype.hasOwnProperty.call(values, key) ? values[key] : null),
    setItem: (key, value) => {
      if (state.full || (state.refuseKey && key.indexOf(state.refuseKey) === 0)) {
        const err = new Error("The quota has been exceeded.");
        err.name = "QuotaExceededError";
        throw err;
      }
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

// ---------------------------------------------------------------------------
// The comment keystroke path, end to end
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// The outbox must never run ahead of the disk
// ---------------------------------------------------------------------------
//
// The post and the durable write are two writes into the same full storage, and
// swallowing the first while letting the second through is worse than throwing.
// The helper takes the newer record, acknowledges it, and the browser stamps
// that item acknowledged at that revision. On the next load merge.js's
// SAME_REV_ACKED rule lets the store win at equal revision, so the STALE record
// still on disk beats the newer one the reviewer typed. So a keystroke whose
// record write was refused posts nothing; the next one that lands carries the
// newest wording anyway.

test("a comment keystroke whose write was refused does not post", (t) => {
  // Wired the way src/layer/index.js wires it: the comment surface emits, and
  // the listener is what hands the record to sync.
  const backing = fullBacking();
  const store = storeModule.createStore({ backing: backing });
  const syncModule = require("../../src/browser/review-layer/review/sync/sync.ts");
  const sync = syncModule.createSync({
    review: "review-ahead",
    token: "t",
    serverOrigin: "http://127.0.0.1:7817",
    store: store,
    document: null,
    window: null,
    fetch: null
  });
  t.after(() => sync.stop());
  const comments = commentsModule.createComments({
    store: store,
    reviewId: "review-ahead",
    document: null,
    page: PAGE,
    onFailure: () => {}
  });
  comments.onChange((item) => sync.recordItem(item));

  const box = comments.openBox({ quote: "q" });
  box.type("the last thing that fitted");
  const queued = store.pendingEvents("review-ahead").length;
  assert.ok(queued > 0, "an ordinary keystroke does post");

  // Room for the outbox and none for the records. This is the state that makes
  // the bug reachable: swallow the record write, let the post through, and the
  // helper acknowledges a wording the disk does not have.
  backing.state.refuseKey = "lahe.item.v2:";
  box.type("no room for this");
  backing.state.refuseKey = null;

  const after = store.pendingEvents("review-ahead");
  assert.equal(after.length, queued, "nothing was queued for the keystroke that was not saved");
  after.forEach((event) => {
    assert.notEqual(
      event.record.note,
      "no room for this",
      "no event carries a wording the disk does not have"
    );
  });
});

// ---------------------------------------------------------------------------
// The flush's own writes
// ---------------------------------------------------------------------------

test("a helper answer that cannot be written down is a chip, not an unhandled rejection", async (t) => {
  // flush drops the accepted events and stamps the item acknowledged, both
  // writes into browser storage, both inside a promise chain with no catch. A
  // throw there is an unhandled rejection after flushing has already been set
  // back to false, which leaves the client wedged.
  const backing = fullBacking();
  const store = storeModule.createStore({ backing: backing });
  const raised = [];
  const syncModule = require("../../src/browser/review-layer/review/sync/sync.ts");
  const sync = syncModule.createSync({
    review: "review-flush",
    token: "t",
    serverOrigin: "http://127.0.0.1:7817",
    store: store,
    document: null,
    window: null,
    onFailure: (failure) => raised.push(failure),
    fetch: () => {
      const accepted = store.pendingEvents("review-flush").map((event) => event.event_id);
      backing.state.full = true;
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ accepted: accepted, seq: 1 })
      });
    }
  });
  t.after(() => sync.stop());

  const item = record.newItem({
    kind: record.KIND.COMMENT,
    state: record.STATE.READY,
    note: "a note",
    page_origin: PAGE.origin,
    page_path: PAGE.path
  });
  sync.recordItem(item, { immediate: "ready" });

  const result = await sync.flush();
  assert.ok(result, "the flush settled rather than rejecting");
  assert.deepEqual(
    raised.map((failure) => failure.code),
    ["STORAGE_QUOTA"],
    "and what went wrong is on the rail"
  );
});
