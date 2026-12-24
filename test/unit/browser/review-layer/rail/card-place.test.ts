/*
 * read-when: A test of which tab a card is in, or what it stands before, fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { activityAt, paneForItem, placeIn, standsBefore } from "../../../../../src/browser/review-layer/rail/card-place.ts";
import type { Placed } from "../../../../../src/browser/review-layer/rail/card-place.ts";
import { TAB, TABS, isTabName } from "../../../../../src/browser/review-layer/rail/rail-names.ts";
import { KIND, STATE, TOOL_ROUND, emptyRegion, isHandEdit } from "../../../../../src/contract/record.ts";
import { REPLY_STATUS } from "../../../../../src/contract/replies.ts";
import type { Item } from "../../../../../src/contract/record.ts";
import { newItem } from "../../../../../src/domain/item-revisions.ts";
import type { NewItemInput } from "../../../../../src/domain/item-revisions.ts";

function itemOf(overrides: Partial<NewItemInput> = {}): Item {
  return newItem({
    kind: KIND.COMMENT,
    state: STATE.READY,
    note: "shorten this heading",
    page_origin: "http://127.0.0.1:4321",
    page_path: "/",
    ...overrides
  });
}

test("the rail has two tabs, Active and Done", () => {
  assert.deepEqual(TABS, ["active", "done"]);
  assert.equal(isTabName("done"), true);
  assert.equal(isTabName("edits"), false, "nothing names the removed tab");
});

test("a hand edit that is not handled is an Active card; a handled one is Done", () => {
  for (const kind of [KIND.EDIT, KIND.DELETE, KIND.FORMAT_ONLY]) {
    const edit = { kind, before: "Our Mission", after: "Our mission" };
    assert.equal(paneForItem(itemOf(edit)), TAB.ACTIVE, kind);
    assert.equal(paneForItem(itemOf({ ...edit, state: STATE.DRAFT })), TAB.ACTIVE, kind);
    assert.equal(paneForItem(itemOf({ ...edit, state: STATE.HANDLED })), TAB.DONE, kind);
  }
  assert.equal(paneForItem(itemOf()), TAB.ACTIVE);
});

const A_STAMP_TIME = "2026-08-01T00:00:00.000Z";

test("an open tool round stays in Done", () => {
  const item = itemOf();
  item.region = { ...emptyRegion(), check_reopen: { rev: item.rev, at: A_STAMP_TIME, stamp: null, tool: TOOL_ROUND.PAGE_CHECK_STAMP } };
  assert.equal(paneForItem(item), TAB.DONE);
});

test("the filter's Edits are exactly the hand-edit kinds", () => {
  assert.equal(isHandEdit(itemOf({ kind: KIND.EDIT })), true);
  assert.equal(isHandEdit(itemOf({ kind: KIND.DELETE })), true);
  assert.equal(isHandEdit(itemOf({ kind: KIND.FORMAT_ONLY })), true);
  assert.equal(isHandEdit(itemOf()), false);
  assert.equal(isHandEdit(itemOf({ kind: KIND.NOTE })), false);
});

const A = "2026-08-01T00:00:00.000Z";
const B = "2026-08-02T00:00:00.000Z";
const C = "2026-08-03T00:00:00.000Z";

test("activity is the reply's time, else the update, else the creation, and last when none is a date", () => {
  const reply = { status: REPLY_STATUS.HANDLED, agent: "claude", at: C, reason: null, text: null, files: [] };
  assert.equal(activityAt({ reply, updated_at: B, created_at: A }), Date.parse(C));
  assert.equal(activityAt({ reply: null, updated_at: B, created_at: A }), Date.parse(B));
  assert.equal(activityAt({ reply: null, updated_at: "", created_at: A }), Date.parse(A));
  assert.equal(activityAt({ reply: null, updated_at: "soon", created_at: A }), -Infinity);
});

test("newest activity stands first, and between equals the card made later", () => {
  assert.equal(standsBefore({ at: 2, sequence: 1 }, { at: 1, sequence: 9 }), true);
  assert.equal(standsBefore({ at: 1, sequence: 9 }, { at: 2, sequence: 1 }), false);
  assert.equal(standsBefore({ at: 1, sequence: 2 }, { at: 1, sequence: 1 }), true);
  assert.equal(standsBefore({ at: -Infinity, sequence: 2 }, { at: -Infinity, sequence: 1 }), true);
});

test("a card's place in a sorted pane is where a sort would put it, at any size", () => {
  for (const size of [100, 1000]) {
    const order: Placed[] = [];
    let seed = 7;
    for (let sequence = 1; sequence <= size; sequence += 1) {
      seed = (seed * 48271) % 2147483647;
      const card = { at: seed % 50, sequence };
      order.splice(placeIn(order, card), 0, card);
    }
    const sorted = [...order].sort((a, b) => b.at - a.at || b.sequence - a.sequence);
    assert.deepEqual(order, sorted);
  }
});
