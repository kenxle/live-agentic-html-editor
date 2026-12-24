// read-when: Changing Hold, the toggle that queues comments and releases them to the agent at once, or when its tests fail.

// Hold: queue several comments, release them to the agent at once.
//
// docs/features/20260917.01_hold_toggle/01_spec_hold_toggle.md. Hold gates
// DELIVERY, not the item lifecycle (see docs/diagrams/item_lifecycle.md): an
// item still becomes `ready`, durably, in the browser, the moment the
// reviewer commits it. All Hold does is stop sync.js's flush from posting
// that event while the review is held.
//
// This file covers the two layers that are decidable without a browser:
//
//   1. store.js: setHeld/isHeld, persisted per review, best effort (Task 1).
//   2. sync.js: flush gated on isHeld, and the force bypass end-review and
//      releasing Hold both need (Task 2).
//
// Which cards read as held, the count and the clock are in
// test/unit/browser/review-layer/rail/ (held-queue, card-view and rail).
//
// The visual (a held card's distinct state, the toggle, the collapsed pill)
// and the integration proof that a held item never reaches review.json, the
// wake feed, or the overdue clock (Requirement 4) are a browser spec:
// test/browser/rail_hold.spec.js. Node cannot draw a card or run the real
// helper's wake feed against a real AGENT_LIVENESS clock.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const record = Object.assign({}, require("../../src/contract/record.ts"), require("../../src/domain/item-revisions.ts"));
const storeModule = require("../../src/browser/review-layer/storage/store.ts");
const syncModule = require("../../src/browser/review-layer/review/sync/sync.ts");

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

function readyItem(note) {
  return record.newItem({
    kind: record.KIND.COMMENT,
    state: record.STATE.READY,
    note: note,
    page_origin: "http://127.0.0.1:4000",
    page_path: "/roster"
  });
}

// ---------------------------------------------------------------------------
// Task 2: sync.js
// ---------------------------------------------------------------------------

function harnessWithFetch(fetchImpl, storeOverride) {
  const store = storeOverride || storeModule.createStore();
  const sync = syncModule.createSync({
    review: "review-1",
    token: "t",
    helperOrigin: "http://127.0.0.1:7817",
    store: store,
    document: null,
    window: null,
    fetch: fetchImpl
  });
  return { store, sync };
}

test("a queued event does not post while the review is held", async (t) => {
  let posted = 0;
  const store = storeModule.createStore();
  store.setHeld("review-1", true);
  const { sync } = harnessWithFetch(async (_url, config) => {
    posted += 1;
    const sent = JSON.parse(config.body);
    return { ok: true, status: 200, json: async () => ({ accepted: sent.events.map((e) => e.event_id), seq: 1 }) };
  }, store);
  t.after(() => sync.stop());

  sync.recordItem(readyItem("one"), { immediate: "ready" });
  const result = await sync.flush();

  assert.equal(posted, 0, "held: nothing goes over the wire");
  assert.equal(result.outcome, "held");
  assert.equal(result.remaining, 1);
  assert.equal(store.pendingEvents("review-1").length, 1, "still queued in the browser, not lost");
});

test("releasing hold flushes the queue immediately, in one pass", async (t) => {
  const store = storeModule.createStore();
  store.setHeld("review-1", true);
  const posts = [];
  const { sync } = harnessWithFetch(async (_url, config) => {
    const sent = JSON.parse(config.body);
    posts.push(sent.events.length);
    return { ok: true, status: 200, json: async () => ({ accepted: sent.events.map((e) => e.event_id), seq: 1 }) };
  }, store);
  t.after(() => sync.stop());

  sync.recordItem(readyItem("one"), { immediate: "ready" });
  sync.recordItem(readyItem("two"), { immediate: "ready" });
  sync.recordItem(readyItem("three"), { immediate: "ready" });
  assert.equal(posts.length, 0, "nothing sent yet: still held");

  store.setHeld("review-1", false);
  const result = await sync.flush({ force: true });

  assert.deepEqual(posts, [3], "the agent's drain sees all three at once, not as they were typed");
  assert.equal(result.remaining, 0);
});

test("an item committed while NOT held still posts on the ordinary debounce, unaffected", async (t) => {
  const posts = [];
  const { store, sync } = harnessWithFetch(async (_url, config) => {
    const sent = JSON.parse(config.body);
    posts.push(sent.events.length);
    return { ok: true, status: 200, json: async () => ({ accepted: sent.events.map((e) => e.event_id), seq: 1 }) };
  });
  t.after(() => sync.stop());

  sync.recordItem(readyItem("one"), { immediate: "ready" });
  await sync.flush();
  assert.deepEqual(posts, [1]);
  assert.equal(store.isHeld("review-1"), false);
});

test("ending a review force-flushes anything still held, no confirm, nothing lost", async (t) => {
  const store = storeModule.createStore();
  store.setHeld("review-1", true);
  const posts = [];
  const { sync } = harnessWithFetch(async (url, config) => {
    if (String(url).indexOf("/end") !== -1) {
      return { ok: true, status: 200, json: async () => ({ ended_at: "2026-09-18T00:00:00.000Z" }) };
    }
    const sent = JSON.parse(config.body);
    posts.push(sent.events.length);
    return { ok: true, status: 200, json: async () => ({ accepted: sent.events.map((e) => e.event_id), seq: 1 }) };
  }, store);
  t.after(() => sync.stop());

  sync.recordItem(readyItem("one"), { immediate: "ready" });
  sync.recordItem(readyItem("two"), { immediate: "ready" });
  const result = await sync.endReview();

  assert.deepEqual(posts, [2], "held items go out anyway when the reviewer ends the review");
  assert.equal(result.ok, true);
  assert.equal(result.unsent, 0, "nothing is left behind for the reviewer to be told about");
  assert.equal(store.isHeld("review-1"), true, "ending a review force-flushes; it does not silently turn Hold off");
});

test("a flush the moment Hold goes on suppresses anything already sitting in the outbox, not only what comes after", async (t) => {
  // Requirement 9: turning Hold on gates the WHOLE outbox, including an event
  // queued before the toggle was flipped (e.g. a retry after a brief outage).
  let posted = 0;
  const store = storeModule.createStore();
  const { sync } = harnessWithFetch(async (_url, config) => {
    posted += 1;
    const sent = JSON.parse(config.body);
    return { ok: true, status: 200, json: async () => ({ accepted: sent.events.map((e) => e.event_id), seq: 1 }) };
  }, store);
  t.after(() => sync.stop());

  sync.recordItem(readyItem("already queued before hold"), { immediate: "ready" });
  store.setHeld("review-1", true);
  const result = await sync.flush();

  assert.equal(posted, 0, "held after the fact still suppresses what was already queued");
  assert.equal(result.outcome, "held");
  assert.equal(store.pendingEvents("review-1").length, 1);
});
