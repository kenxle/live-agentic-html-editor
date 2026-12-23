/*
 * read-when: A tab's number is wrong while a large review loads, or folding a whole tab misses a card.
 * not-for: The cards on screen; see test/browser/start_and_stop.spec.js.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { createCardList } from "../../../../../src/browser/review-layer/rail/card-list.ts";
import { TAB } from "../../../../../src/browser/review-layer/rail/rail-names.ts";
import { createRailMemory } from "../../../../../src/browser/review-layer/rail/rail-memory.ts";
import { createStore } from "../../../../../src/browser/review-layer/storage/store.ts";
import { STATE } from "../../../../../src/contract/record.ts";
import type { Item } from "../../../../../src/contract/record.ts";
import { createFixtures } from "../../../../support/data/record-fixtures.ts";
import { fakeStorage } from "../support/fake-storage.ts";
import { REVIEW } from "../support/store-fixtures.ts";

const fixtures = createFixtures({ seed: "card-list" });
const open = (): Item => fixtures.comment({ state: STATE.READY });
const done = (): Item => fixtures.comment({ state: STATE.HANDLED });

function world() {
  const memory = createRailMemory(createStore({ backing: fakeStorage() }), REVIEW);
  const changed: string[] = [];
  const folded: string[] = [];
  const list = createCardList({
    memory,
    page: null,
    held: () => ({ on: false, count: 0, items: new Set() }),
    facts: () => ({ status: null, answer: null, now: 0 }),
    changed: (what) => changed.push(what),
    activate: () => undefined,
    folded: (id, isFolded, more) => folded.push([id, String(isFolded), String(more)].join(" ")),
    close: () => undefined,
    canClose: () => false,
    isStored: () => true
  });
  const numbers = (): string => {
    const { active, done: handled, open: waiting, total } = list.tally();
    return [active, handled, waiting, total].join(" ");
  };
  return { list, memory, changed, folded, numbers };
}

test("cards that are coming are in the numbers from the start, and each counts once however it arrives", () => {
  const { list, numbers } = world();
  const items = [open(), open(), done(), done(), done()];
  list.expectCards(items);
  assert.equal(numbers(), "2 3 2 5");
  for (const item of items) {
    list.upsertCard(item);
    assert.equal(numbers(), "2 3 2 5");
  }
  assert.equal(list.coming().total, 0);
  assert.equal(list.countFor(TAB.DONE), 3);
});

test("a card that is answered as it arrives moves to the other number", () => {
  const { list, numbers } = world();
  const item = open();
  list.expectCards([item, open()]);
  list.upsertCard({ ...item, state: STATE.HANDLED });
  assert.equal(numbers(), "1 1 1 2");
});

test("a card that is already there is not expected, and countFor names drawn cards only", () => {
  const { list, numbers } = world();
  const [here, coming] = [open(), open()];
  list.upsertCard(here);
  list.expectCards([here, coming]);
  assert.equal(numbers(), "2 0 2 2");
  assert.equal(list.countFor(TAB.ACTIVE), 1);
});

test("a record that is deleted before its card came leaves the numbers, and the rail is told", () => {
  const { list, changed, numbers } = world();
  const item = open();
  list.expectCards([item, open()]);
  changed.length = 0;
  assert.equal(list.removeCard(item.id), false);
  assert.equal(numbers(), "1 0 1 1");
  assert.deepEqual(changed, ["tally"]);
  list.removeCard(item.id);
  assert.equal(changed.length, 1);
});

test("the next list takes the place of the last one", () => {
  const { list, numbers } = world();
  list.expectCards([open(), open()]);
  list.expectCards([done()]);
  assert.equal(numbers(), "0 1 0 1");
  list.expectCards([]);
  assert.equal(numbers(), "0 0 0 0");
});

test("folding a whole tab folds the cards that are still to come, and says so once for each", () => {
  const { list, folded, memory } = world();
  const [here, coming, other] = [done(), done(), open()];
  list.upsertCard(here);
  list.expectCards([coming, other]);
  assert.deepEqual(list.setCardsCollapsed(TAB.DONE, true), [here.id, coming.id]);
  assert.deepEqual(folded, [here.id + " true true", coming.id + " true false"]);
  assert.equal(list.isCardCollapsed(coming.id), true);
  assert.deepEqual(Object.keys(memory.read().cards).sort(), [here.id, coming.id].sort());
  assert.deepEqual(list.setCardsCollapsed(TAB.DONE, false), [here.id, coming.id]);
  assert.equal(list.isCardCollapsed(coming.id), false);
});
