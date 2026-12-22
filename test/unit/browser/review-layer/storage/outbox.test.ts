/*
 * read-when: Changing which unsent events collapse (outbox.ts), or when one of these tests fails.
 * not-for: The same rule through the sync client; see test/unit/outbox_coalescing.test.js.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import type { QueuedEvent } from "../../../../../src/browser/review-layer/storage/outbox.ts";
import { EVENT } from "../../../../../src/contract/events.ts";
import { STATE } from "../../../../../src/contract/record.ts";
import type { Item } from "../../../../../src/contract/record.ts";
import { fakeStorage, parsesDuring } from "../support/fake-storage.ts";
import { REVIEW, record, storeOver } from "../support/store-fixtures.ts";

const KEY = "lahe.outbox.v1:" + REVIEW;
let minted = 0;

function eventOf(type: string, item: Item, overrides: Readonly<Record<string, unknown>> = {}): QueuedEvent {
  minted += 1;
  return { event: type, event_id: "evt_" + String(minted), item: item.id, rev: item.rev, record: { ...item }, ...overrides };
}

const noteOf = (event: QueuedEvent | undefined): unknown => {
  const held = event?.["record"];
  return typeof held === "object" && held !== null && "note" in held ? held.note : undefined;
};

test("two content events for one item at one revision collapse to one, and the newer wins", () => {
  const store = storeOver(fakeStorage());
  const item = record();
  store.queueEvent(REVIEW, eventOf(EVENT.ITEM_CONTENT, { ...item, note: "half a" }));
  store.queueEvent(REVIEW, eventOf(EVENT.ITEM_CONTENT, { ...item, note: "half a thought" }));
  assert.equal(store.pendingCount(REVIEW), 1);
  assert.equal(noteOf(store.pendingEvents(REVIEW)[0]), "half a thought");
});

test("content events for two different items both stay", () => {
  const store = storeOver(fakeStorage());
  const [first, second] = [record("one"), record("two")];
  store.queueEvent(REVIEW, eventOf(EVENT.ITEM_CONTENT, first));
  store.queueEvent(REVIEW, eventOf(EVENT.ITEM_CONTENT, second));
  assert.deepEqual(store.pendingEvents(REVIEW).map((event) => event["item"]), [first.id, second.id]);
});

test("created and ready are lifecycle facts and are never coalesced away", () => {
  const store = storeOver(fakeStorage());
  const item = record();
  store.queueEvent(REVIEW, eventOf(EVENT.ITEM_CREATED, item));
  store.queueEvent(REVIEW, eventOf(EVENT.ITEM_CONTENT, { ...item, note: "one" }));
  store.queueEvent(REVIEW, eventOf(EVENT.ITEM_CONTENT, { ...item, note: "two" }));
  assert.deepEqual(
    store.pendingEvents(REVIEW).map((event) => event["event"]),
    [EVENT.ITEM_CREATED, EVENT.ITEM_CONTENT]
  );
  const other = record("ready", { state: STATE.READY });
  store.queueEvent(REVIEW, eventOf(EVENT.ITEM_READY, other));
  store.queueEvent(REVIEW, eventOf(EVENT.ITEM_READY, other));
  assert.equal(store.pendingEvents(REVIEW).filter((event) => event["event"] === EVENT.ITEM_READY).length, 2);
});

test("a ready stays beside a content, and the next keystroke goes to the back", () => {
  const store = storeOver(fakeStorage());
  const item = record();
  store.queueEvent(REVIEW, eventOf(EVENT.ITEM_CONTENT, { ...item, note: "one" }));
  store.queueEvent(REVIEW, eventOf(EVENT.ITEM_READY, { ...item, state: STATE.READY }));
  store.queueEvent(REVIEW, eventOf(EVENT.ITEM_CONTENT, { ...item, note: "one more word" }));
  const queue = store.pendingEvents(REVIEW);
  assert.deepEqual(queue.map((event) => event["event"]), [EVENT.ITEM_READY, EVENT.ITEM_CONTENT]);
  assert.equal(noteOf(queue[1]), "one more word");
});

test("a content event at a higher revision joins the queue rather than replacing a lower one", () => {
  const store = storeOver(fakeStorage());
  const item = record();
  const bumped = { ...item, rev: item.rev + 1, note: "reworded" };
  store.queueEvent(REVIEW, eventOf(EVENT.ITEM_CONTENT, item));
  store.queueEvent(REVIEW, eventOf(EVENT.ITEM_CONTENT, bumped));
  assert.deepEqual(store.pendingEvents(REVIEW).map((event) => event["rev"]), [item.rev, bumped.rev]);
  store.queueEvent(REVIEW, eventOf(EVENT.ITEM_CONTENT, { ...bumped, note: "reworded twice" }));
  assert.equal(store.pendingCount(REVIEW), 2);
  assert.equal(noteOf(store.pendingEvents(REVIEW)[1]), "reworded twice");
});

test("the same event_id replaces in place", () => {
  const store = storeOver(fakeStorage());
  const item = record();
  const event = eventOf(EVENT.ITEM_READY, item);
  store.queueEvent(REVIEW, event);
  store.queueEvent(REVIEW, eventOf(EVENT.ITEM_CREATED, record()));
  store.queueEvent(REVIEW, eventOf(EVENT.ITEM_READY, { ...item, note: "again" }, { event_id: event.event_id }));
  const queue = store.pendingEvents(REVIEW);
  assert.equal(queue.length, 2);
  assert.equal(queue[0]?.event_id, event.event_id);
  assert.equal(noteOf(queue[0]), "again");
});

test("the queue keeps its own copy of the event and its record, and needs an event_id", () => {
  const storage = fakeStorage();
  const store = storeOver(storage);
  const item = record("one");
  const held = { ...item };
  const event = { event: EVENT.ITEM_CREATED, event_id: "e1", rev: item.rev, record: held };
  store.queueEvent(REVIEW, event);
  held.note = "scribbled on after queueing";
  event.rev = 99;
  assert.equal(noteOf(store.pendingEvents(REVIEW)[0]), "one");
  assert.equal(store.pendingEvents(REVIEW)[0]?.["rev"], item.rev);
  storage.reset();
  assert.throws(() => { store.queueEvent(REVIEW, { event_id: "" }); }, TypeError);
  assert.deepEqual(storage.writes, []);
});

test("acknowledge drops exactly the ids named, keeps the order, and writes nothing when it drops nothing", () => {
  const storage = fakeStorage();
  const store = storeOver(storage);
  for (const id of ["a", "b", "c"]) store.queueEvent(REVIEW, { event_id: id });
  store.acknowledge(REVIEW, ["b", "never-queued"]);
  assert.deepEqual(store.pendingEvents(REVIEW).map((event) => event.event_id), ["a", "c"]);
  assert.equal(store.pendingCount(REVIEW), 2);
  storage.reset();
  store.acknowledge(REVIEW, []);
  store.acknowledge(REVIEW, ["never-queued"]);
  assert.deepEqual(storage.writes, []);
});

for (const queued of [1, 500]) {
  test("with " + String(queued) + " events, the count is one read and a queue is two writes, neither parsing", () => {
    const storage = fakeStorage();
    const store = storeOver(storage);
    for (let n = 0; n < queued; n += 1) store.queueEvent(REVIEW, { event_id: "e" + String(n) });
    const parsed: string[] = [];
    storage.reset();
    parsesDuring(parsed, () => {
      assert.equal(store.pendingCount(REVIEW), queued);
    });
    assert.deepEqual(storage.reads, ["lahe.gen.v1:" + KEY]);
    storage.reset();
    parsesDuring(parsed, () => {
      store.queueEvent(REVIEW, { event_id: "one-more" });
    });
    assert.deepEqual(storage.writes, [KEY, "lahe.gen.v1:" + KEY]);
    assert.deepEqual(parsed, []);
    assert.notEqual(store.pendingEvents(REVIEW), store.pendingEvents(REVIEW));
  });
}

test("a refused write throws, and the queue still says what is on disk", () => {
  const storage = fakeStorage();
  const store = storeOver(storage);
  store.queueEvent(REVIEW, { event_id: "a" });
  for (const refused of [KEY, "lahe.gen.v1:"]) {
    storage.refuse = refused;
    assert.throws(() => { store.queueEvent(REVIEW, { event_id: "b" + refused }); }, /full/);
    storage.refuse = null;
    const onDisk: unknown = JSON.parse(storage.values.get(KEY) ?? "[]");
    assert.deepEqual(store.pendingEvents(REVIEW), onDisk, refused);
  }
});

test("a stored value that is not a list is empty, junk entries are left out, unknown types stay", () => {
  for (const junk of ['{"a":1}', '"text"', "null", "4"]) {
    assert.equal(storeOver(fakeStorage({ [KEY]: junk })).pendingCount(REVIEW), 0, junk);
  }
  const stored = [null, "text", {}, { event_id: "" }, { event_id: 4 }, { event_id: "old" }, { event_id: "new", event: "item.future" }];
  const store = storeOver(fakeStorage({ [KEY]: JSON.stringify(stored) }));
  assert.deepEqual(store.pendingEvents(REVIEW).map((event) => event.event_id), ["old", "new"]);
});

test("two stores over one storage see each other's queued and acknowledged events", () => {
  const storage = fakeStorage();
  const first = storeOver(storage);
  const second = storeOver(storage);
  first.queueEvent(REVIEW, { event_id: "a" });
  assert.equal(second.pendingCount(REVIEW), 1);
  second.queueEvent(REVIEW, { event_id: "b" });
  assert.equal(first.pendingCount(REVIEW), 2);
  first.acknowledge(REVIEW, ["a", "b"]);
  assert.equal(second.pendingCount(REVIEW), 0);
});
