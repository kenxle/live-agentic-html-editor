/*
 * read-when: Changing which of the helper's records a page takes in (store.ts adopt), or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { EVENT } from "../../../../../src/contract/events.ts";
import { STATE } from "../../../../../src/contract/record.ts";
import { bumpRev } from "../../../../../src/domain/item-revisions.ts";
import { fakeStorage } from "../support/fake-storage.ts";
import { INDEX_KEY, REVIEW, STAMP_KEY, itemKey, notes, record, storeOver } from "../support/store-fixtures.ts";

const ready = (note: string): ReturnType<typeof record> => record(note, { state: STATE.READY });

test("adopt takes what this browser does not hold, as acknowledged, and queues nothing", () => {
  const store = storeOver(fakeStorage());
  const held = ready("mine, reworded");
  const heldNewer = bumpRev(held, { note: "mine, reworded twice" });
  store.write(REVIEW, heldNewer);
  const helperCopy = { ...held, note: "the helper's older words" };
  const fresh = ready("from the old address");
  const answered = { ...ready("answered at the old address"), state: STATE.HANDLED };
  const draft = record("a draft");
  const adopted = store.adopt(REVIEW, [helperCopy, fresh, answered, draft, fresh]);
  assert.deepEqual(adopted.map((item) => item.id), [fresh.id, answered.id]);
  assert.equal(store.readItem(REVIEW, held.id)?.note, "mine, reworded twice");
  assert.equal(store.readItem(REVIEW, answered.id)?.state, STATE.HANDLED);
  assert.equal(store.readItem(REVIEW, draft.id), null);
  assert.equal(store.acknowledgedRev(REVIEW, fresh.id), fresh.rev);
  assert.equal(store.pendingCount(REVIEW), 0);
});

test("adopt leaves out an item with a queued event", () => {
  const store = storeOver(fakeStorage());
  const deleting = ready("being deleted here");
  store.queueEvent(REVIEW, { event_id: "e1", event: EVENT.ITEM_DELETED, item: deleting.id, rev: deleting.rev });
  assert.deepEqual(store.adopt(REVIEW, [deleting]), []);
  assert.deepEqual(notes(store), []);
  assert.equal(store.pendingCount(REVIEW), 1);
});

test("adopt never brings back a record removed since the page loaded, but a reload takes it", () => {
  const storage = fakeStorage();
  const store = storeOver(storage);
  const gone = ready("deleted while Lahe was not answering");
  store.write(REVIEW, gone);
  store.remove(REVIEW, gone.id);
  assert.deepEqual(store.adopt(REVIEW, [gone]), []);
  assert.deepEqual(store.adopt("another-review", [gone]).map((item) => item.id), [gone.id]);
  assert.deepEqual(storeOver(storage).adopt(REVIEW, [gone]).map((item) => item.id), [gone.id]);
});

test("a refused removal is not remembered as a removal", () => {
  const storage = fakeStorage();
  const store = storeOver(storage);
  const item = ready("still here");
  store.write(REVIEW, item);
  storage.refuse = "lahe.index.v2:";
  assert.throws(() => store.remove(REVIEW, item.id), /full/);
  storage.refuse = null;
  assert.deepEqual(notes(store), ["still here"]);
});

test("one invalid record is left out and the others still come in", () => {
  const store = storeOver(fakeStorage());
  const good = ready("good");
  const also = ready("also good");
  const bad = { ...ready("bad"), kind: "nonsense" };
  assert.deepEqual(store.adopt(REVIEW, [good, null, "text", bad, also]).map((item) => item.id), [good.id, also.id]);
  assert.deepEqual(notes(store), ["good", "also good"]);
});

for (const count of [1, 100]) {
  test("taking in " + String(count) + " records costs one table write, a key each, one index and one stamp", () => {
    const storage = fakeStorage();
    const store = storeOver(storage);
    store.read(REVIEW);
    const incoming = Array.from({ length: count }, (...at) => ready("record " + String(at[1])));
    storage.reset();
    assert.equal(store.adopt(REVIEW, incoming).length, count);
    assert.deepEqual(storage.writes, [
      "lahe.acked.v1:" + REVIEW,
      ...incoming.map((item) => itemKey(item.id)),
      INDEX_KEY,
      STAMP_KEY
    ]);
    storage.reset();
    assert.deepEqual(store.adopt(REVIEW, incoming), []);
    assert.deepEqual(storage.writes, []);
  });
}

test("a refusal part way throws, and the records whose keys landed are found", () => {
  const storage = fakeStorage();
  const store = storeOver(storage);
  store.read(REVIEW);
  const [a, b] = [ready("landed"), ready("refused")];
  storage.refuse = itemKey(b.id);
  assert.throws(() => store.adopt(REVIEW, [a, b]), /full/);
  storage.refuse = null;
  assert.deepEqual(notes(store), ["landed"]);
  assert.deepEqual(notes(storeOver(storage)), ["landed"]);
});
