/*
 * read-when: Changing src/browser/review-layer/rail/tabs/reply-fold.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { foldReply } from "../../../../../../src/browser/review-layer/rail/tabs/reply-fold.ts";
import { STATE, TOOL_ROUND } from "../../../../../../src/contract/record.ts";
import type { FoldedReply, Item } from "../../../../../../src/contract/record.ts";
import { bumpRev } from "../../../../../../src/domain/item-revisions.ts";
import { closeItem } from "../../../../../../src/domain/lifecycle.ts";
import { PAGE_CHECK_STAMP_NOTE, pageCheckReopenOf } from "../../../../../../src/domain/page-check.ts";
import { followUp } from "../../../../../../src/domain/thread.ts";
import { isUnreadReply } from "../../../../../../src/domain/reply-unread.ts";
import { FIRST_AT, LATER_AT, answer, answered, comment, fixtures, flagged, foldedEvent, question, refusal } from "./tab-fixtures.ts";

function folded(item: Item, reply: FoldedReply): Item {
  const fold = foldReply(item, foldedEvent(item, reply));
  assert.ok(fold.kind === "folded", "expected the answer to be applied, got " + fold.kind);
  return fold.next;
}

test("an answer to the current revision sets the state and the reply, and leaves the record it was given alone", () => {
  const item = comment();
  const next = folded(item, answer({ text: "Done." }));
  assert.equal(next.state, STATE.HANDLED);
  assert.equal(next.reply?.text, "Done.");
  assert.equal(next.note, "shorten this heading");
  assert.equal(item.state, STATE.READY);
  assert.equal(item.reply, null);
});

test("a question leaves the item ready and keeps its words as text", () => {
  const next = folded(comment(), question({ text: "<b>which</b> heading?" }));
  assert.equal(next.state, STATE.READY);
  assert.equal(next.reply?.text, "<b>which</b> heading?");
});

test("a handled claim the page does not show is held open and says so", () => {
  const item = comment();
  const fold = foldReply(item, foldedEvent(item, answer(), { state: STATE.READY, notOnPage: true }));
  assert.ok(fold.kind === "folded");
  assert.equal(fold.next.state, STATE.READY);
  assert.equal(fold.next.handled_not_on_page, true);
});

test("a handled answer finds a lost passage; a refusal and a question leave it lost", () => {
  const item = fixtures.lostAnchor();
  assert.ok(item.region.lost);
  assert.equal(folded(item, answer()).region.lost, null);
  assert.deepEqual(folded(item, refusal()).region.lost, item.region.lost);
  assert.deepEqual(folded(item, question()).region.lost, item.region.lost);
  assert.ok(item.region.lost, "the record it was given still says lost");
});

test("an accepted answer takes a close off the record", () => {
  const item: Item = { ...comment(), closed_by: "reviewer", closed_at: FIRST_AT };
  const next = folded(item, answer());
  assert.equal("closed_by" in next, false);
  assert.equal("closed_at" in next, false);
});

test("a second answer to the same revision keeps the first one under it", () => {
  const next = folded(folded(comment(), flagged({ text: "first" })), flagged({ text: "second", at: LATER_AT }));
  assert.equal(next.reply?.text, "second");
  assert.deepEqual(next.reply.previous?.map((reply) => reply.text), ["first"]);
});

test("the same answers delivered again change nothing, the older one included", () => {
  const item = comment();
  const first = flagged({ text: "first" });
  const second = flagged({ text: "second", at: LATER_AT });
  const held = folded(folded(item, first), second);
  assert.equal(foldReply(held, foldedEvent(item, first)).kind, "nothing");
  assert.equal(foldReply(held, foldedEvent(item, second)).kind, "nothing");
});

test("two answers with one time are each held once, however often a load delivers them", () => {
  const item = comment();
  const first = flagged({ text: "first" });
  const second = flagged({ text: "second" });
  const held = folded(folded(item, first), second);
  assert.equal(foldReply(held, foldedEvent(item, first)).kind, "nothing");
  assert.equal(foldReply(held, foldedEvent(item, second)).kind, "nothing");
});

test("a card the reviewer closed takes no answer, accepted or not", () => {
  const closed = closeItem(comment(), FIRST_AT);
  assert.equal(foldReply(closed, foldedEvent(closed, answer())).kind, "nothing");
  assert.equal(foldReply(closed, foldedEvent(closed, answer(), { accepted: false })).kind, "nothing");
});

test("an answer to a comment being reworded waits, whatever it says", () => {
  const draft = comment({ state: STATE.DRAFT, note: "shorten this heading, and" });
  for (const reply of [answer(), question(), refusal()]) {
    assert.equal(foldReply(draft, foldedEvent(draft, reply)).kind, "wait", reply.status);
  }
});

test("an answer to an older wording, or one the server refused, is stale while the item is open and unanswered", () => {
  const item = comment();
  const reworded = bumpRev(item, { note: "and say when" });
  assert.equal(foldReply(reworded, foldedEvent(item, answer())).kind, "stale");
  assert.equal(foldReply(item, foldedEvent(item, answer(), { accepted: false })).kind, "stale");
  assert.equal(foldReply({ ...reworded, state: STATE.DRAFT }, foldedEvent(item, answer())).kind, "stale");
});

test("an older answer is not news on an item that is handled or already has an answer", () => {
  const item = comment();
  const reworded = bumpRev(item, { note: "and say when" });
  assert.equal(foldReply(answered(reworded, answer({ at: LATER_AT })), foldedEvent(item, answer())).kind, "nothing");
  assert.equal(foldReply(answered(reworded, question({ at: LATER_AT })), foldedEvent(item, answer())).kind, "nothing");
});

test("an answer the reviewer already replied to is not news, and neither is the one before it", () => {
  const item = comment();
  const first = refusal();
  const second = question({ at: LATER_AT });
  const next = followUp(folded(folded(item, first), second), "Use docs/source.md.");
  assert.equal(next.rev, item.rev + 1);
  assert.equal(foldReply(next, foldedEvent(item, second)).kind, "nothing");
  assert.equal(foldReply(next, foldedEvent(item, first)).kind, "nothing");
  assert.equal(foldReply(next, foldedEvent(item, answer({ at: "2026-08-19T10:09:00.000Z" }))).kind, "stale", "another answer to it is");
});

test("the answer to a tool round is applied and is never unread", () => {
  const handled = folded(comment(), answer());
  const round = pageCheckReopenOf(handled, PAGE_CHECK_STAMP_NOTE, FIRST_AT, TOOL_ROUND.PAGE_CHECK_STAMP);
  const next = folded(round, flagged({ at: LATER_AT }));
  assert.equal(next.state, STATE.HANDLED);
  assert.equal(isUnreadReply(next), false);
});
