// read-when: Changing what the sync client queues per keystroke.
// not-for: The queue's own collapsing rules; see test/unit/browser/review-layer/storage/outbox.test.ts.

// The same rule through sync.js, which is where the keystrokes arrive. This one
// case stays in JavaScript until sync.js is converted.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const protocol = require("../../src/contract/events.ts");
const record = Object.assign({}, require("../../src/contract/record.ts"), require("../../src/domain/item-revisions.ts"), require("../../src/domain/item-status.ts"));
const storeModule = require("../../src/browser/review-layer/storage/store.ts");
const syncModule = require("../../src/browser/review-layer/review/sync/sync.ts");

const REVIEW = "review-outbox";

function memoryBacking(seed) {
  const values = Object.assign(Object.create(null), seed || {});
  const reads = [];
  return {
    reads: reads,
    values: values,
    getItem: (key) => {
      reads.push(key);
      return Object.prototype.hasOwnProperty.call(values, key) ? values[key] : null;
    },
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
        state: record.STATE.DRAFT,
        note: "half a thought",
        page_origin: "http://127.0.0.1:4000",
        page_path: "/plan"
      },
      overrides || {}
    )
  );
}

let minted = 0;
function eventOf(type, item, overrides) {
  minted += 1;
  return protocol.newEvent(
    Object.assign(
      {
        event: type,
        event_id: "evt_" + minted,
        review: REVIEW,
        item: item[record.FIELD.ID],
        rev: item[record.FIELD.REV],
        page_path: item[record.FIELD.PAGE_PATH],
        payload: { draft: record.isDraft(item), record: item }
      },
      overrides || {}
    )
  );
}

function typed(item, note) {
  return Object.assign({}, item, { note: note });
}

// ---------------------------------------------------------------------------
// Through the sync client, which is where the keystrokes actually arrive
// ---------------------------------------------------------------------------

function syncHarness() {
  const store = storeModule.createStore({ backing: memoryBacking() });
  const sync = syncModule.createSync({
    review: REVIEW,
    token: "t",
    helperOrigin: "http://127.0.0.1:7817",
    store: store,
    document: null,
    window: null,
    fetch: null
  });
  return { store, sync };
}

test("twenty keystrokes on one comment are one creation and one content event", (t) => {
  const { store, sync } = syncHarness();
  t.after(() => sync.stop());

  const item = itemOf({ note: "" });
  let note = "";
  for (let i = 0; i < 20; i += 1) {
    note += "x";
    sync.recordItem(Object.assign({}, item, { note: note }));
  }

  const queue = store.pendingEvents(REVIEW);
  assert.deepEqual(
    queue.map((event) => event.event),
    [protocol.EVENT.ITEM_CREATED, protocol.EVENT.ITEM_CONTENT],
    "the first event for an item is its creation and is never coalesced away"
  );
  assert.equal(queue[1].record.note, note, "and the surviving content event holds the last keystroke");
});
