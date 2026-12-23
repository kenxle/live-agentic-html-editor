/*
 * read-when: A test of what Hold is holding fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { NOT_HELD, heldNow } from "../../../../../src/browser/review-layer/rail/held-queue.ts";
import type { HeldPort } from "../../../../../src/browser/review-layer/rail/held-queue.ts";
import { createStore } from "../../../../../src/browser/review-layer/storage/store.ts";
import type { Store } from "../../../../../src/browser/review-layer/storage/store.ts";
import { STATE } from "../../../../../src/contract/record.ts";
import type { Item } from "../../../../../src/contract/record.ts";
import { fakeStorage } from "../support/fake-storage.ts";
import { REVIEW, record } from "../support/store-fixtures.ts";

function queued(store: Store, item: Item, event = "evt-" + item.id): Item {
  store.write(REVIEW, item);
  store.queueEvent(REVIEW, { event_id: event, event: "item.ready", item: item.id, rev: item.rev, record: item });
  return item;
}

function counted(store: Store): { readonly port: HeldPort; readonly calls: { queue: number; records: number } } {
  const calls = { queue: 0, records: 0 };
  return {
    calls,
    port: {
      isHeld: store.isHeld,
      pendingEvents: (reviewId) => {
        calls.queue += 1;
        return store.pendingEvents(reviewId);
      },
      readItem: (reviewId, id) => {
        calls.records += 1;
        return store.readItem(reviewId, id);
      }
    }
  };
}

test("with Hold off nothing is held and the queue is never asked", () => {
  const store = createStore({ backing: fakeStorage() });
  queued(store, record("waiting on a retry", { state: STATE.READY }));
  const { port, calls } = counted(store);
  assert.equal(heldNow(port, REVIEW), NOT_HELD);
  assert.deepEqual(calls, { queue: 0, records: 0 });
  assert.deepEqual([NOT_HELD.on, NOT_HELD.items.size, NOT_HELD.count], [false, 0, 0]);
});

test("the count is ready comments, each once: not raw events, and never a draft", () => {
  const store = createStore({ backing: fakeStorage() });
  store.setHeld(REVIEW, true);
  const one = queued(store, record("one", { state: STATE.READY }));
  const two = queued(store, record("two", { state: STATE.READY }));
  queued(store, { ...one, note: "one, reworded" }, "evt-again");
  const draft = queued(store, record("still typing"));
  const { port, calls } = counted(store);
  const held = heldNow(port, REVIEW);
  assert.equal(held.on, true);
  assert.equal(held.count, 2);
  assert.deepEqual([...held.items].sort(), [one.id, two.id, draft.id].sort());
  assert.deepEqual(calls, { queue: 1, records: 3 });
});

test("an item that was already acknowledged is not among the held ones", () => {
  const store = createStore({ backing: fakeStorage() });
  const sent = queued(store, record("sent before Hold", { state: STATE.READY }));
  store.acknowledge(REVIEW, ["evt-" + sent.id]);
  store.setHeld(REVIEW, true);
  assert.deepEqual([heldNow(store, REVIEW).count, heldNow(store, REVIEW).items.has(sent.id)], [0, false]);
});

test("no store, no review, or a queue that cannot be read holds nothing", () => {
  assert.equal(heldNow(null, REVIEW), NOT_HELD);
  assert.equal(heldNow(createStore({ backing: fakeStorage() }), null), NOT_HELD);
  const broken: HeldPort = {
    isHeld: () => true,
    pendingEvents: () => {
      throw new Error("denied");
    },
    readItem: () => null
  };
  const held = heldNow(broken, REVIEW);
  assert.deepEqual([held.on, held.items.size, held.count], [true, 0, 0], "Hold itself is still on");
});
