/*
 * read-when: Changing what is kept of an undone edit until its answer comes, or when these tests fail.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { UNDONE_KEPT, createUndoneEdits } from "../../../../../src/browser/review-layer/storage/undone-edits.ts";
import type { UndoneEdit } from "../../../../../src/browser/review-layer/storage/undone-edits.ts";
import { createFixtures } from "../../../../support/data/record-fixtures.ts";
import { fakeStorage } from "../support/fake-storage.ts";
import { REVIEW } from "../support/store-fixtures.ts";

const KEY = "lahe.undone.v1:" + REVIEW;
const fixtures = createFixtures({ seed: "undone" });

function undone(): UndoneEdit {
  const item = fixtures.edit();
  return { item, region: item.region, context: item.context };
}

test("an undone edit is found again by the next page, until it is dropped", () => {
  const storage = fakeStorage();
  const kept = undone();
  createUndoneEdits(storage).keepUndone(REVIEW, kept);
  const next = createUndoneEdits(storage);
  assert.deepEqual(next.undoneEdit(REVIEW, kept.item.id), kept);
  assert.equal(next.undoneEdit("another review", kept.item.id), null);
  next.dropUndone(REVIEW, kept.item.id);
  assert.equal(createUndoneEdits(storage).undoneEdit(REVIEW, kept.item.id), null);
});

test("the newest fifty of a review are kept", () => {
  const storage = fakeStorage();
  const edits = createUndoneEdits(storage);
  const all = Array.from({ length: UNDONE_KEPT + 1 }, undone);
  for (const one of all) edits.keepUndone(REVIEW, one);
  const found = all.filter((one) => edits.undoneEdit(REVIEW, one.item.id) !== null);
  assert.deepEqual(found, all.slice(1));
});

test("the same edit undone again takes the place of the first", () => {
  const storage = fakeStorage();
  const edits = createUndoneEdits(storage);
  const kept = undone();
  edits.keepUndone(REVIEW, kept);
  edits.keepUndone(REVIEW, { ...kept, item: { ...kept.item, rev: 2 } });
  assert.equal(edits.undoneEdit(REVIEW, kept.item.id)?.item.rev, 2);
  edits.dropUndone(REVIEW, kept.item.id);
  assert.equal(edits.undoneEdit(REVIEW, kept.item.id), null);
});

test("stored values that are no edit, or have no region or context, are left out", () => {
  const good = undone();
  const { item, region, context } = undone();
  const broken: unknown[] = [null, 5, {}, { item: { id: "itm_x" }, region, context }, { item, context }, { item, region, context: null }];
  const storage = fakeStorage({ [KEY]: JSON.stringify([...broken, good]) });
  const edits = createUndoneEdits(storage);
  assert.equal(edits.undoneEdit(REVIEW, item.id), null);
  assert.equal(edits.undoneEdit(REVIEW, "itm_x"), null);
  assert.deepEqual(edits.undoneEdit(REVIEW, good.item.id), good);
});

test("a stored value that cannot be read at all is an empty list", () => {
  for (const text of ["{", '"words"']) {
    assert.equal(createUndoneEdits(fakeStorage({ [KEY]: text })).undoneEdit(REVIEW, "itm_x"), null);
  }
});

test("a full storage keeps the edit for this page and is no error", () => {
  const storage = fakeStorage();
  storage.refuse = KEY;
  const edits = createUndoneEdits(storage);
  const first = undone();
  edits.keepUndone(REVIEW, first);
  assert.deepEqual(edits.undoneEdit(REVIEW, first.item.id), first);
  storage.refuse = null;
  const second = undone();
  edits.keepUndone(REVIEW, second);
  const next = createUndoneEdits(storage);
  assert.deepEqual(next.undoneEdit(REVIEW, first.item.id), first, "the refused one went with the next that landed");
  assert.deepEqual(next.undoneEdit(REVIEW, second.item.id), second);
});

test("asking about an edit nobody undid parses nothing twice", () => {
  const storage = fakeStorage();
  const edits = createUndoneEdits(storage);
  const kept = undone();
  edits.keepUndone(REVIEW, kept);
  const parse = JSON.parse;
  let parsed = 0;
  JSON.parse = (text: string): unknown => {
    parsed += 1;
    const value: unknown = parse(text);
    return value;
  };
  try {
    for (let asked = 0; asked < 100; asked += 1) edits.undoneEdit(REVIEW, "itm_other");
  } finally {
    JSON.parse = parse;
  }
  assert.ok(parsed <= 1);
});
