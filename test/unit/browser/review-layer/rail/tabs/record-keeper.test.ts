/*
 * read-when: Changing src/browser/review-layer/rail/tabs/record-keeper.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { createRecordKeeper } from "../../../../../../src/browser/review-layer/rail/tabs/record-keeper.ts";
import type { RecordKeeper } from "../../../../../../src/browser/review-layer/rail/tabs/record-keeper.ts";
import type { Store } from "../../../../../../src/browser/review-layer/storage/store.ts";
import { STATE } from "../../../../../../src/contract/record.ts";
import type { Item } from "../../../../../../src/contract/record.ts";
import { bumpRev } from "../../../../../../src/domain/item-revisions.ts";
import { followUp } from "../../../../../../src/domain/thread.ts";
import { fakeStorage } from "../../support/fake-storage.ts";
import type { FakeStorage } from "../../support/fake-storage.ts";
import { storeOver } from "../../support/store-fixtures.ts";
import { REVIEW, answer, answered, comment, question, refusal } from "./tab-fixtures.ts";

const ITEMS = "lahe.item.v2:";

interface World {
  readonly storage: FakeStorage;
  readonly store: Store;
  readonly records: RecordKeeper;
  readonly raised: string[];
}

function world(...items: readonly Item[]): World {
  const storage = fakeStorage();
  const store = storeOver(storage);
  for (const item of items) store.write(REVIEW, item);
  const raised: string[] = [];
  const records = createRecordKeeper(store, REVIEW, (failure) => raised.push(failure.code));
  return { storage, store, records, raised };
}

test("a record storage takes is stored, and nothing is raised", () => {
  const item = comment();
  const { store, records, raised } = world(item);
  assert.equal(records.keep(answered(item, answer())), "stored");
  assert.equal(store.readItem(REVIEW, item.id)?.state, STATE.HANDLED);
  assert.equal(records.item(item.id)?.state, STATE.HANDLED);
  assert.deepEqual(raised, []);
  assert.deepEqual(records.retry(), []);
});

test("a record a full storage refused is kept, shown, raised once, and written when there is room", () => {
  const item = comment();
  const other = comment();
  const { storage, store, records, raised } = world(item, other);
  storage.refuse = ITEMS;
  assert.equal(records.keep(answered(item, answer({ text: "Done." }))), "kept");
  assert.equal(store.readItem(REVIEW, item.id)?.state, STATE.READY);
  assert.equal(records.item(item.id)?.reply?.text, "Done.");
  assert.deepEqual(records.items().map((one) => one.state), [STATE.HANDLED, STATE.READY]);
  assert.deepEqual(records.retry(), []);
  assert.deepEqual(raised, ["STORAGE_QUOTA"], "trying again is not told again");
  storage.refuse = null;
  assert.deepEqual(records.retry().map((one) => one.id), [item.id]);
  assert.equal(store.readItem(REVIEW, item.id)?.reply?.text, "Done.");
  assert.deepEqual(records.retry(), []);
});

test("an error that is not a full storage is thrown, and nothing is kept", () => {
  const item = comment();
  const { store } = world(item);
  const broken = createRecordKeeper(
    { read: store.read, readItem: store.readItem, write: () => { throw new Error("record broken"); } }, REVIEW, () => undefined
  );
  assert.throws(() => broken.keep(answered(item, answer())), /record broken/);
  assert.equal(broken.item(item.id)?.state, STATE.READY);
});

test("a kept record is dropped when storage holds a higher revision of it", () => {
  const item = comment();
  const { storage, store, records } = world(item);
  storage.refuse = ITEMS;
  records.keep(answered(item, answer()));
  storage.refuse = null;
  store.write(REVIEW, bumpRev(item, { note: "newer words" }));
  assert.equal(records.item(item.id)?.note, "newer words");
  assert.deepEqual(records.retry(), []);
  assert.equal(store.readItem(REVIEW, item.id)?.note, "newer words");
});

test("a kept answer never covers words the reviewer is typing, and is applied when the old words are back", () => {
  const item = comment();
  const { storage, store, records } = world(item);
  storage.refuse = ITEMS;
  records.keep(answered(item, answer()));
  storage.refuse = null;
  store.write(REVIEW, { ...item, state: STATE.DRAFT, note: "half a sent" });
  assert.equal(records.item(item.id)?.note, "half a sent");
  assert.deepEqual(records.retry(), []);
  assert.equal(store.readItem(REVIEW, item.id)?.note, "half a sent");
  store.write(REVIEW, item);
  assert.deepEqual(records.retry().map((one) => one.state), [STATE.HANDLED]);
});

test("a kept answer keeps what another writer changed beside it", () => {
  const item = comment();
  const { storage, store, records } = world(item);
  storage.refuse = ITEMS;
  records.keep(answered(item, refusal()));
  storage.refuse = null;
  const region = { ...item.region, label: "Pricing" };
  store.write(REVIEW, { ...item, region });
  assert.deepEqual(records.item(item.id)?.region, region);
  assert.equal(records.item(item.id)?.state, STATE.NOT_HANDLED);
});

test("a second record for the same item takes the place of the first", () => {
  const item = comment();
  const { storage, store, records } = world(item);
  storage.refuse = ITEMS;
  const asked = answered(item, question());
  records.keep(asked);
  records.keep(followUp(asked, "the second one"));
  storage.refuse = null;
  records.retry();
  const stored = store.readItem(REVIEW, item.id);
  assert.equal(stored?.rev, item.rev + 1);
  assert.equal(stored.note, "the second one");
  assert.equal(stored.thread.length, 1);
});

test("a record that left the page is not shown and not written back, and returns with its page", () => {
  const item = comment();
  const { storage, store } = world(item);
  let onPage = true;
  const records = createRecordKeeper(
    {
      read: (id) => (onPage ? store.read(id) : []),
      readItem: (review, id) => (onPage ? store.readItem(review, id) : null),
      write: store.write
    },
    REVIEW,
    () => undefined
  );
  storage.refuse = ITEMS;
  records.keep(answered(item, answer()));
  storage.refuse = null;
  onPage = false;
  assert.equal(records.item(item.id), null);
  assert.deepEqual(records.items(), []);
  assert.deepEqual(records.retry(), []);
  onPage = true;
  assert.equal(records.retry().length, 1);
});

test("while storage stays full a refresh tries one record, and each gets its turn", () => {
  const items = Array.from({ length: 20 }, () => comment());
  const { store } = world(...items);
  const tried: string[] = [];
  const storage = fakeStorage();
  const refusing = storeOver(storage);
  for (const item of items) refusing.write(REVIEW, item);
  storage.refuse = ITEMS;
  const records = createRecordKeeper(
    {
      read: store.read,
      readItem: store.readItem,
      write: (review, item) => {
        tried.push(item.id);
        return refusing.write(review, item);
      }
    },
    REVIEW,
    () => undefined
  );
  for (const item of items) records.keep(answered(item, answer()));
  tried.length = 0;
  records.retry();
  records.retry();
  assert.deepEqual(tried, [items[0]?.id, items[1]?.id]);
});
