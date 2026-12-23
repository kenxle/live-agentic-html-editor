/*
 * read-when: The page check asks twice, or not at all.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { createCheckOnce } from "../../../../../src/browser/review-layer/review/check-once.ts";
import { emptyRegion } from "../../../../../src/contract/record.ts";
import type { Item } from "../../../../../src/contract/record.ts";
import { createFixtures } from "../../../../support/data/record-fixtures.ts";
import { FakeDocument } from "../support/fake-page.ts";
import type { FakeElement } from "../support/fake-page.ts";

const fixtures = createFixtures({ seed: "check-once" });
const AFTER = "The trainer writes the plan each week.";

function handledEdit(stamp: string): Item {
  const reply = { status: "handled", agent: "agent", reason: null, text: null, files: [], at: "2026-09-10T16:30:00.000Z" } as const;
  return { ...fixtures.edit({ after: AFTER, region: { ...emptyRegion(), ref: { stamp } } }), state: "handled", reply };
}

function isBody(node: object): node is Element {
  return "querySelectorAll" in node;
}

function bodyWith(words: string): Element {
  const page = new FakeDocument();
  const body: FakeElement = page.body;
  body.append(page.element("p", {}, words));
  if (!isBody(body)) throw new Error("not a body");
  return body;
}

function world(records: Item[]) {
  const reopened: string[] = [];
  const state: { mayWrite: boolean; carriable: boolean | null } = { mayWrite: true, carriable: true };
  const check = createCheckOnce({
    body: () => bodyWith(AFTER),
    records: () => records,
    stampCarriable: () => state.carriable,
    mayWrite: () => state.mayWrite,
    reopen: (id) => {
      reopened.push(id);
    }
  });
  return { check, reopened, state };
}

test("an id that did not reach the source is asked for once in a load, however often the check runs", () => {
  const item = handledEdit("e-1a2b3c");
  const { check, reopened } = world([item]);
  assert.deepEqual(check.run(), [item.id]);
  assert.deepEqual(check.run(), []);
  assert.deepEqual(check.run(), []);
  assert.deepEqual(reopened, [item.id]);
});

test("a window that may not write asks nothing, and asks when it gets the review", () => {
  const item = handledEdit("e-1a2b3c");
  const { check, reopened, state } = world([item]);
  state.mayWrite = false;
  assert.deepEqual(check.run(), []);
  assert.deepEqual(reopened, []);
  state.mayWrite = true;
  assert.deepEqual(check.run(), [item.id]);
});

test("nothing is asked before the server has said that the source can hold an id", () => {
  const item = handledEdit("e-1a2b3c");
  const { check, state } = world([item]);
  state.carriable = null;
  assert.deepEqual(check.run(), []);
  state.carriable = false;
  assert.deepEqual(check.run(), []);
  state.carriable = true;
  assert.deepEqual(check.run(), [item.id]);
});

test("a record that is handled later in the load is still asked for, once", () => {
  const first = handledEdit("e-1a2b3c");
  const later = handledEdit("e-4d5e6f");
  const records = [first];
  const { check, reopened } = world(records);
  check.run();
  records.push(later);
  check.run();
  check.run();
  assert.deepEqual(reopened, [first.id, later.id]);
});
