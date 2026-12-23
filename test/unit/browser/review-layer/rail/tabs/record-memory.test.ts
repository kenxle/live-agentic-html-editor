/*
 * read-when: A test of whether a card already shows a record fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { createRecordMemory, sameRecord } from "../../../../../../src/browser/review-layer/rail/tabs/record-memory.ts";
import { createFixtures } from "../../../../../support/data/record-fixtures.ts";
import { fakeElement } from "../support/fake-element.ts";

const fixtures = createFixtures({ seed: "b7b-memory" });

test("two copies of a record nobody wrote are the same record", () => {
  const item = fixtures.comment();
  assert.equal(sameRecord(item, { ...item }), true);
});

test("a changed field, a field that is new, and a nested object replaced by an equal one all differ", () => {
  const item = fixtures.comment();
  assert.equal(sameRecord(item, { ...item, note: (item.note ?? "") + " more" }), false);
  assert.equal(sameRecord(item, { ...item, handled_not_on_page: true }), false);
  assert.equal(sameRecord(item, { ...item, region: { ...item.region } }), false);
});

function element(): HTMLElement {
  const node = fakeElement();
  if (!isElement(node)) throw new Error("a fake element");
  return node;
}

function isElement(node: object): node is HTMLElement {
  return "textContent" in node;
}

test("a card is drawn only after it was drawn, and again for another node, fact or record", () => {
  const memory = createRecordMemory();
  const item = fixtures.comment();
  const card = element();
  assert.equal(memory.isDrawn(item, card, "day"), false);
  memory.drew(item, card, "day");
  assert.equal(memory.isDrawn({ ...item }, card, "day"), true);
  assert.equal(memory.isDrawn(item, element(), "day"), false);
  assert.equal(memory.isDrawn(item, card, "next day"), false);
  assert.equal(memory.isDrawn({ ...item, rev: item.rev + 1 }, card, "day"), false);
});

test("a forgotten record is drawn again, and ids lists what is remembered", () => {
  const memory = createRecordMemory();
  const first = fixtures.comment();
  const second = fixtures.note();
  memory.drew(first, null, "");
  memory.drew(second, null, "");
  assert.deepEqual([...memory.ids()].sort(), [first.id, second.id].sort());
  memory.forget(first.id);
  assert.equal(memory.isDrawn(first, null, ""), false);
  assert.deepEqual(memory.ids(), [second.id]);
  memory.clear();
  assert.deepEqual(memory.ids(), []);
});
