/*
 * read-when: Replay, a card or the load reads a list of records that is behind the store.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { createRecordBook } from "../../../../../src/browser/review-layer/review/record-book.ts";
import type { RecordBook } from "../../../../../src/browser/review-layer/review/record-book.ts";
import { createPageStore } from "../../../../../src/browser/review-layer/storage/page-store.ts";
import type { Item } from "../../../../../src/contract/record.ts";
import { fakeStorage } from "../support/fake-storage.ts";
import { REVIEW, record, storeOver } from "../support/store-fixtures.ts";

function shelf(count = 3) {
  const storage = fakeStorage();
  const whole = storeOver(storage);
  let path = "/here";
  const items = [...Array(count).keys()].map((at) => record("note " + String(at), { page_path: "/here" }));
  for (const item of items) whole.write(REVIEW, item);
  const store = createPageStore(whole, (item) => item.page_path === path);
  const asked = { lists: 0, items: 0, whole: 0 };
  const book: RecordBook = createRecordBook({
    reviewId: REVIEW,
    store: {
      read: (review) => {
        asked.lists += 1;
        return store.read(review);
      },
      readItem: (review, id) => {
        asked.items += 1;
        return store.readItem(review, id);
      }
    },
    whole: {
      readItem: (review, id) => {
        asked.whole += 1;
        return whole.readItem(review, id);
      }
    }
  });
  return {
    storage,
    whole,
    store,
    book,
    items,
    asked,
    goTo: (next: string) => {
      path = next;
    }
  };
}

const ids = (items: readonly Item[]): string[] => items.map((item) => item.id);

test("a changed record is read alone, stays at its place, and the others stay the same objects", () => {
  const { whole, book, items, asked } = shelf();
  const before = book.all();
  const [, second] = items;
  assert.ok(second);
  whole.write(REVIEW, { ...second, note: "changed" });
  asked.lists = 0;

  assert.equal(book.took(second.id)?.note, "changed");

  assert.deepEqual(asked, { lists: 0, items: 1, whole: 0 });
  assert.deepEqual(ids(book.all()), ids(items));
  assert.equal(book.all()[1]?.note, "changed");
  assert.equal(book.all()[0], before[0]);
  assert.equal(book.all()[2], before[2]);
  assert.equal(before[1]?.note, "note 1", "a pass that is running keeps the list it was given");
});

test("a new record goes last, and one that is gone or of another page is taken out", () => {
  const { whole, book, items } = shelf();
  const [first, second] = items;
  assert.ok(first && second);
  const added = record("new", { page_path: "/here" });
  whole.write(REVIEW, added);
  book.took(added.id);
  assert.deepEqual(ids(book.all()).at(-1), added.id);
  whole.remove(REVIEW, first.id);
  assert.equal(book.took(first.id), null);
  whole.write(REVIEW, { ...second, page_path: "/there" });
  assert.equal(book.took(second.id), null);
  assert.deepEqual(ids(book.all()), ids(whole.read(REVIEW).filter((item) => item.page_path === "/here")));
});

test("a move to another page reads the list whole", () => {
  const { whole, book, asked, goTo } = shelf();
  const there = record("there", { page_path: "/there" });
  whole.write(REVIEW, there);
  goTo("/there");
  asked.lists = 0;
  assert.deepEqual(ids(book.reread()), [there.id]);
  assert.equal(asked.lists, 1);
  assert.deepEqual(ids(book.all()), [there.id]);
});

test("asking whether a record is in the review reads nothing for one that is known", () => {
  const { book, items, storage, asked } = shelf(50);
  storage.reset();
  for (const { id } of items) assert.equal(book.isInReview(id), true);
  assert.deepEqual(storage.reads, []);
  assert.equal(asked.whole, 0);
});

test("a record of another page, or one another tab made, is asked for once and is not gone", () => {
  const { whole, book, asked } = shelf();
  const there = record("there", { page_path: "/there" });
  whole.write(REVIEW, there);
  assert.equal(book.isInReview(there.id), true);
  assert.equal(book.isInReview(there.id), true);
  assert.equal(asked.whole, 1);
});

test("a record that was removed is gone, and one that only left this page is not", () => {
  const { whole, book, items } = shelf();
  const [first, second] = items;
  assert.ok(first && second);
  whole.remove(REVIEW, first.id);
  book.took(first.id);
  assert.equal(book.isInReview(first.id), false);
  whole.write(REVIEW, { ...second, page_path: "/there" });
  book.took(second.id);
  assert.equal(book.isInReview(second.id), true);
});

test("one record at a time gives the same list as reading it whole, through 6,000 changes", () => {
  let seed = 7;
  const next = (below: number): number => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed % below;
  };
  for (let list = 0; list < 30; list += 1) {
    const { whole, store, book } = shelf(2);
    for (let step = 0; step < 200; step += 1) {
      const stored = whole.read(REVIEW);
      const item = stored[next(Math.max(1, stored.length))];
      const kind = next(5);
      const added = record("step", { page_path: next(3) === 0 ? "/there" : "/here" });
      const changed = !item || kind === 0 ? added : { ...item, rev: item.rev + 1 };
      if (item && kind === 1) whole.remove(REVIEW, item.id);
      else whole.write(REVIEW, changed);
      book.took(item && kind === 1 ? item.id : changed.id);
      assert.deepEqual(ids(book.all()), ids(store.read(REVIEW)), "list " + String(list) + " step " + String(step));
    }
    assert.deepEqual(book.all(), store.read(REVIEW));
  }
});
