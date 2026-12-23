/*
 * read-when: During a load a card comes in above one that is already drawn.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { comingOrder } from "../../../../../src/browser/review-layer/rail/coming-order.ts";
import { STATE } from "../../../../../src/contract/record.ts";
import type { Item } from "../../../../../src/contract/record.ts";
import { createFixtures } from "../../../../support/data/record-fixtures.ts";
import { answer } from "./tabs/tab-fixtures.ts";

const fixtures = createFixtures({ seed: "coming-order" });
const at = (minute: number): Pick<Item, "created_at" | "updated_at"> => {
  const time = new Date(Date.UTC(2026, 0, 1, 0, minute)).toISOString();
  return { created_at: time, updated_at: time };
};
const open = (id: string, minute: number): Item => ({ ...fixtures.comment({ id, state: STATE.READY }), ...at(minute) });
const done = (id: string, minute: number): Item => ({ ...open(id, minute), state: STATE.HANDLED });
const edit = (id: string, minute: number): Item => ({ ...fixtures.edit({ id, state: STATE.READY }), ...at(minute) });
const order = (...items: readonly Item[]): string => comingOrder(items).map((item) => item.id).join(" ");

test("open cards before done ones, and in each tab the newest first", () => {
  assert.equal(order(done("d9", 9), open("a1", 1), edit("e2", 2), done("d1", 1), open("a3", 3)), "a3 e2 a1 d9 d1");
});

test("a card's last sign of life counts, not when it was made", () => {
  const answered = { ...open("a1", 1), reply: answer({ at: at(5).updated_at }) };
  assert.equal(order(open("a3", 3), answered), "a1 a3");
});

test("records of one time stand as the tabs would have drawn them all at once: the last drawn on top", () => {
  assert.equal(order(open("a", 1), open("b", 1), open("c", 1)), "a b c", "the Active tab draws the last stored first");
  assert.equal(order(done("a", 1), done("b", 1), done("c", 1)), "c b a", "the Done tab draws in the store's order");
  assert.equal(order(open("a", 1), edit("e", 1)), "e a", "the edit rows are drawn after the comments");
});
