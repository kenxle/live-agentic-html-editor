/*
 * read-when: Changing where failure chips or unsent follow-up messages are kept, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { fakeStorage } from "../support/fake-storage.ts";
import { REVIEW, storeOver } from "../support/store-fixtures.ts";

const CHIPS = "lahe.chips.v1:" + REVIEW;
const DRAFTS = "lahe.followups.v1:" + REVIEW;
const EMPTY = { chips: [], dismissed: [] };

test("chips are written loudly and read back", () => {
  const storage = fakeStorage();
  const store = storeOver(storage);
  assert.deepEqual(store.readChips(REVIEW), EMPTY);
  const value = { chips: [{ code: "X" }], dismissed: ["Y"] };
  store.writeChips(REVIEW, value);
  assert.deepEqual(JSON.parse(storage.values.get(CHIPS) ?? ""), value);
  assert.deepEqual(storeOver(storage).readChips(REVIEW), value);
  storage.refuse = CHIPS;
  assert.throws(() => { store.writeChips(REVIEW, EMPTY); }, /full/);
});

test("reading chips is quiet about anything wrong", () => {
  for (const junk of ["{no", "null", "3", "[]", '{"chips":"x","dismissed":{}}']) {
    assert.deepEqual(storeOver(fakeStorage({ [CHIPS]: junk })).readChips(REVIEW), EMPTY, junk);
  }
  const mixed = JSON.stringify({ chips: [null, "t", [1], { code: "X" }], dismissed: [1, null, "Y"] });
  assert.deepEqual(storeOver(fakeStorage({ [CHIPS]: mixed })).readChips(REVIEW), {
    chips: [{ code: "X" }],
    dismissed: ["Y"]
  });
});

test("a follow-up draft is written before the call returns, per record and review", () => {
  const storage = fakeStorage();
  const store = storeOver(storage);
  assert.equal(store.readFollowupDraft(REVIEW, "item-1"), "");
  store.writeFollowupDraft(REVIEW, "item-1", "A half-written follow-up");
  assert.equal(storage.values.get(DRAFTS), JSON.stringify({ "item-1": "A half-written follow-up" }));
  assert.equal(storeOver(storage).readFollowupDraft(REVIEW, "item-1"), "A half-written follow-up");
  assert.equal(store.readFollowupDraft("review-b2-other", "item-1"), "");
  store.clearFollowupDraft(REVIEW, "item-1");
  assert.equal(store.readFollowupDraft(REVIEW, "item-1"), "");
  storage.reset();
  store.clearFollowupDraft(REVIEW, "item-1");
  assert.deepEqual(storage.writes, []);
  storage.values.set(DRAFTS, '{"item-1":4}');
  assert.equal(store.readFollowupDraft(REVIEW, "item-1"), "");
});

test("a follow-up draft is loud both ways", () => {
  const storage = fakeStorage({ [DRAFTS]: "{no" });
  const store = storeOver(storage);
  assert.throws(() => store.readFollowupDraft(REVIEW, "a"), /not readable JSON/);
  storage.values.delete(DRAFTS);
  storage.refuse = DRAFTS;
  assert.throws(() => { store.writeFollowupDraft(REVIEW, "a", "t"); }, /full/);
});
