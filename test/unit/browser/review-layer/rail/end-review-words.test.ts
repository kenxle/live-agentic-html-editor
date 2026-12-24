/*
 * read-when: A test of what ending a review says or counts fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { END_REVIEW, endReviewCounts, unfinishedSentence } from "../../../../../src/browser/review-layer/rail/end-review-words.ts";
import { STATE, KIND } from "../../../../../src/contract/record.ts";
import { REPLY_STATUS } from "../../../../../src/contract/replies.ts";
import type { Item } from "../../../../../src/contract/record.ts";
import { newItem } from "../../../../../src/domain/item-revisions.ts";
import type { NewItemInput } from "../../../../../src/domain/item-revisions.ts";

const AT = "2026-08-24T00:00:00.000Z";

function itemOf(overrides: Partial<NewItemInput> = {}): Item {
  return newItem({
    kind: KIND.COMMENT,
    state: STATE.READY,
    note: "the reviewer's own words",
    page_origin: "http://127.0.0.1:4321",
    page_path: "/",
    ...overrides
  });
}

function answered(status: typeof REPLY_STATUS.HANDLED | typeof REPLY_STATUS.QUESTION, state: Item["state"]): Item {
  return { ...itemOf({ state }), reply: { status, agent: "claude", at: AT, reason: null, text: null, files: [] } };
}

test("nothing pending is said plainly, and never with a zero in it", () => {
  const counts = endReviewCounts([answered(REPLY_STATUS.HANDLED, STATE.HANDLED), answered(REPLY_STATUS.HANDLED, STATE.READY)]);
  assert.deepEqual(counts, { unanswered: 0, drafts: 0 });
  assert.equal(unfinishedSentence(counts), "Nothing is waiting on an agent.");
});

test("unanswered items are counted and named, singular and plural", () => {
  assert.deepEqual(endReviewCounts([itemOf(), itemOf(), itemOf(), itemOf()]), { unanswered: 4, drafts: 0 });
  assert.equal(unfinishedSentence({ unanswered: 4, drafts: 0 }), "4 threads are still waiting on an agent.");
  assert.equal(unfinishedSentence({ unanswered: 1 }), "1 thread is still waiting on an agent.");
});

test("drafts are counted separately, and the sentence says why they matter", () => {
  const items = [itemOf({ state: STATE.DRAFT }), itemOf({ state: STATE.DRAFT })];
  assert.deepEqual(endReviewCounts(items), { unanswered: 0, drafts: 2 });
  assert.equal(unfinishedSentence({ drafts: 2 }), "2 drafts have not been marked ready, so no agent has seen them.");
  assert.equal(unfinishedSentence({ drafts: 1 }), "1 draft has not been marked ready, so no agent has seen it.");
});

test("both at once are one sentence, and neither number goes missing", () => {
  const items = [itemOf(), itemOf(), itemOf(), itemOf(), itemOf({ state: STATE.DRAFT }), itemOf({ state: STATE.DRAFT })];
  const counts = endReviewCounts(items);
  assert.deepEqual(counts, { unanswered: 4, drafts: 2 });
  assert.equal(
    unfinishedSentence(counts),
    "4 threads are still waiting on an agent, and 2 drafts have not been marked ready, so no agent has seen them."
  );
});

test("an answered item is not outstanding, and a handled one is not either", () => {
  const items = [answered(REPLY_STATUS.QUESTION, STATE.READY), itemOf({ state: STATE.HANDLED }), itemOf()];
  assert.deepEqual(endReviewCounts(items), { unanswered: 1, drafts: 0 });
  assert.deepEqual(endReviewCounts(null), { unanswered: 0, drafts: 0 });
});

test("the door says the same sentence on hover and to a screen reader", () => {
  assert.equal(END_REVIEW.LABEL, "End this review, close it and show your hand edits");
});
