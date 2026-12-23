/*
 * read-when: A part of Lahe sees a record of another page, or misses one of this page.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { createPageStore } from "../../../../../src/browser/review-layer/storage/page-store.ts";
import type { PageStore } from "../../../../../src/browser/review-layer/storage/page-store.ts";
import type { Store } from "../../../../../src/browser/review-layer/storage/store.ts";
import { fakeStorage } from "../support/fake-storage.ts";
import { REVIEW, record, storeOver } from "../support/store-fixtures.ts";

const here = record("made here", { page_path: "/here" });
const there = record("made there", { page_path: "/there" });

function filled(): { readonly whole: Store; readonly store: PageStore; readonly goTo: (path: string) => void } {
  let path = "/here";
  const whole = storeOver(fakeStorage());
  whole.write(REVIEW, here);
  whole.write(REVIEW, there);
  const store = createPageStore(whole, (item) => item.page_path === path);
  return {
    whole,
    store,
    goTo: (next) => {
      path = next;
    }
  };
}

test("both readers answer for this page only, and the whole store for all of them", () => {
  const { whole, store } = filled();
  assert.deepEqual(store.read(REVIEW).map((item) => item.id), [here.id]);
  assert.equal(store.readItem(REVIEW, there.id), null);
  assert.equal(store.readItem(REVIEW, here.id)?.note, "made here");
  assert.equal(whole.read(REVIEW).length, 2);
  assert.equal(whole.readItem(REVIEW, there.id)?.note, "made there");
});

test("the page is asked for at each read, not once", () => {
  const { store, goTo } = filled();
  goTo("/there");
  assert.deepEqual(store.read(REVIEW).map((item) => item.id), [there.id]);
});

test("everything else is the whole store's own", () => {
  const { whole, store } = filled();
  const more = record("another", { page_path: "/there" });
  store.write(REVIEW, more);
  assert.equal(whole.readItem(REVIEW, more.id)?.note, "another");
  assert.equal(store.windowId, whole.windowId);
});
