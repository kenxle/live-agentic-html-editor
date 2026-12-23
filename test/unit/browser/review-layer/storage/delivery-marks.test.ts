/*
 * read-when: Changing how the browser remembers what the helper confirmed or refused, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { failure } from "../../../../../src/contract/failures.ts";
import { STATE } from "../../../../../src/contract/record.ts";
import { fakeStorage } from "../support/fake-storage.ts";
import { REVIEW, itemKey, record, storeOver } from "../support/store-fixtures.ts";

const ACKED = "lahe.acked.v1:" + REVIEW;
const REFUSED = "lahe.refused.v1:" + REVIEW;

test("a mark is recorded only for the held record's rev, once, and never on the record", () => {
  const storage = fakeStorage();
  const store = storeOver(storage);
  const item = record("one", { state: STATE.READY, rev: 2 });
  store.markAcknowledged(REVIEW, [{ id: item.id, rev: 2 }]);
  store.write(REVIEW, item);
  store.markAcknowledged(REVIEW, [{ id: item.id, rev: 1 }]);
  assert.equal(store.acknowledgedRev(REVIEW, item.id), null);
  store.markAcknowledged(REVIEW, [{ id: item.id, rev: 2 }]);
  assert.equal(store.acknowledgedRev(REVIEW, item.id), 2);
  storage.reset();
  store.markAcknowledged(REVIEW, [{ id: item.id, rev: 2 }]);
  assert.deepEqual(storage.writes, []);
  assert.doesNotMatch(storage.values.get(itemKey(item.id)) ?? "", /ack/i);
});

test("a later write of the record does not clear the mark", () => {
  const store = storeOver(fakeStorage());
  const item = record("one");
  store.write(REVIEW, item);
  store.markAcknowledged(REVIEW, [{ id: item.id, rev: item.rev }]);
  store.write(REVIEW, { ...item, note: "typed more" });
  assert.equal(store.acknowledgedRev(REVIEW, item.id), item.rev);
});

test("a refusal survives a reload until it is cleared, and junk reads as null", () => {
  const storage = fakeStorage();
  const why = failure("RUN_EVENT_REFUSED", { item: "a" });
  storeOver(storage).markRefused(REVIEW, "a", why);
  const later = storeOver(storage);
  assert.deepEqual(later.refusedFor(REVIEW, "a"), why);
  assert.equal(later.refusedFor(REVIEW, "b"), null);
  storage.reset();
  later.clearRefused(REVIEW, "b");
  assert.deepEqual(storage.writes, []);
  later.clearRefused(REVIEW, "a");
  assert.equal(later.refusedFor(REVIEW, "a"), null);
  storage.values.set(REFUSED, JSON.stringify({ a: "no", b: { code: 1, message: "m" }, c: { code: "X" }, d: null }));
  for (const id of ["a", "b", "c", "d"]) assert.equal(later.refusedFor(REVIEW, id), null, id);
});

test("a table that is not an object is empty, and unreadable JSON is loud", () => {
  for (const junk of ["[]", '"text"', "null", "3"]) {
    const store = storeOver(fakeStorage({ [ACKED]: junk, [REFUSED]: junk }));
    assert.equal(store.acknowledgedRev(REVIEW, "0"), null, junk);
    assert.equal(store.refusedFor(REVIEW, "0"), null, junk);
    assert.equal(store.acknowledgedRev(REVIEW, "toString"), null, junk);
  }
  const store = storeOver(fakeStorage({ [ACKED]: "{no", [REFUSED]: "{no" }));
  assert.throws(() => store.acknowledgedRev(REVIEW, "a"), /not readable JSON/);
  assert.throws(() => store.refusedFor(REVIEW, "a"), /not readable JSON/);
});

test("the marks of one answer are read once and written once, and only for the rev still held", () => {
  const storage = fakeStorage();
  const store = storeOver(storage);
  const items = [...Array(40).keys()].map((n) => record("batch" + String(n), { state: STATE.READY, rev: 2 }));
  for (const item of items) store.write(REVIEW, item);
  const marks = items.map((item, n) => ({ id: item.id, rev: n === 0 ? 1 : 2 }));
  storage.reset();
  store.markAcknowledged(REVIEW, [...marks, { id: "gone", rev: 2 }]);
  assert.equal(storage.reads.filter((key) => key === ACKED).length, 1);
  assert.deepEqual(storage.writes.filter((key) => key === ACKED), [ACKED]);
  assert.equal(store.acknowledgedRev(REVIEW, items[0]?.id ?? ""), null);
  assert.equal(store.acknowledgedRev(REVIEW, items[39]?.id ?? ""), 2);
});
