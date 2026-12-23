/*
 * read-when: Changing src/browser/review-layer/rail/tabs/record-memory.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { createRecordMemory, sameRecord } from "../../../../../../src/browser/review-layer/rail/tabs/record-memory.ts";
import { fakeElement } from "../support/fake-element.ts";
import { comment } from "./tab-fixtures.ts";

function isElement(node: object): node is HTMLElement {
  return "textContent" in node;
}

function element(): HTMLElement {
  const node = fakeElement();
  if (!isElement(node)) throw new Error("a fake element");
  return node;
}

test("a one-level copy of a record nobody wrote is the same record", () => {
  const item = comment();
  assert.equal(sameRecord(item, { ...item }), true);
});

test("a changed field, a field more and a field less are each another record", () => {
  const item = comment();
  assert.equal(sameRecord(item, { ...item, note: "other words" }), false);
  assert.equal(sameRecord(item, { ...item, closed_by: "reviewer" }), false);
  assert.equal(sameRecord({ ...item, closed_by: "reviewer" }, item), false);
  assert.equal(sameRecord(item, { ...item, region: { ...item.region } }), false, "another window wrote it, so it is drawn once to compare");
});

test("a record counts as drawn only after it was drawn, with the same facts beside it", () => {
  const memory = createRecordMemory();
  const item = comment();
  assert.equal(memory.isDrawn(item, null, "Tuesday"), false);
  memory.drew(item, null, "Tuesday");
  assert.equal(memory.isDrawn({ ...item }, null, "Tuesday"), true);
  assert.equal(memory.isDrawn(item, null, "Wednesday"), false);
  assert.equal(memory.isDrawn({ ...item, rev: 2 }, null, "Tuesday"), false);
});

test("a forgotten record is drawn again, and the ids say which are remembered", () => {
  const memory = createRecordMemory();
  const first = comment();
  const second = comment();
  memory.drew(first, null, "");
  memory.drew(second, null, "");
  assert.deepEqual(memory.ids(), [first.id, second.id]);
  memory.forget(first.id);
  assert.deepEqual(memory.ids(), [second.id]);
  assert.equal(memory.isDrawn(first, null, ""), false);
  memory.clear();
  assert.deepEqual(memory.ids(), []);
});

test("a record drawn on one card is not drawn on another", () => {
  const memory = createRecordMemory();
  const item = comment();
  const card = element();
  memory.drew(item, card, "");
  assert.equal(memory.isDrawn(item, card, ""), true);
  assert.equal(memory.isDrawn(item, element(), ""), false);
});
