/*
 * read-when: Changing src/browser/review-layer/rail/tabs/proofread.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { PROOFREAD, answeredProofread, keepMineRecord, proofreadOffer } from "../../../../../../src/browser/review-layer/rail/tabs/proofread.ts";
import { STATE } from "../../../../../../src/contract/record.ts";
import type { Item, RunBlock } from "../../../../../../src/contract/record.ts";
import type { Suggestion } from "../../../../../../src/contract/replies.ts";
import { followUp } from "../../../../../../src/domain/thread.ts";
import { comment, fixtures, question } from "./tab-fixtures.ts";

function asking(suggestions?: readonly Suggestion[]): Item {
  const item = fixtures.proofreadQuestion();
  assert.ok(item.reply);
  return suggestions === undefined ? item : { ...item, reply: { ...item.reply, suggestions } };
}

test("only a question marked proofread on a run offers the two answers", () => {
  const item = asking();
  assert.ok(item.reply);
  assert.ok(proofreadOffer(item)?.useFixes);
  assert.equal(proofreadOffer({ ...item, reply: question({ text: "Should this go under Intro?" }) }), null);
  assert.equal(proofreadOffer({ ...item, reply: { ...item.reply, status: "handled" } }), null);
  assert.equal(proofreadOffer({ ...comment(), reply: item.reply }), null, "not a run");
  assert.equal(proofreadOffer(comment()), null);
});

test("each fix is named by its block's first words, with from and to as text", () => {
  assert.deepEqual(proofreadOffer(asking())?.fixes, [
    { where: "Block 2: I lost my place every time zqxcanary", from: "place", to: "spot" },
    { where: "Block 1: What the chat window cost me zqxcanary", from: "cost me", to: "cost us" }
  ]);
  const odd = proofreadOffer(asking([{ block: 9, from: "<b>a</b>", to: "<img onerror=x>" }]));
  assert.deepEqual(odd?.fixes, [{ where: "Block 10", from: "<b>a</b>", to: "<img onerror=x>" }]);
});

test("a long block is named by its first 40 characters", () => {
  const item = asking();
  const long: RunBlock = { tag: "p", html: "one two three four five six seven eight nine ten &amp; more" };
  const offer = proofreadOffer({ ...item, new_blocks: [long, long] });
  assert.equal(offer?.fixes[0]?.where, "Block 2: one two three four five six seven eight ...");
});

test("a fix that cannot apply, or that touches the page's own words, leaves Keep mine only", () => {
  assert.equal(proofreadOffer(asking([{ block: 0, from: "words that are not there", to: "x" }]))?.useFixes, null);
  assert.equal(proofreadOffer(asking([]))?.useFixes, null);
  const item = asking();
  const blocks = item.new_blocks?.map((block) => ({ ...block, from_anchor: true })) ?? [];
  assert.equal(proofreadOffer({ ...item, new_blocks: blocks })?.useFixes, null);
});

test("Use the fixes is one revision on, with the fixed words, the pinned reply and the question archived", () => {
  const item = asking();
  const next = proofreadOffer(item)?.useFixes;
  assert.ok(next);
  assert.equal(next.rev, item.rev + 1);
  assert.equal(next.state, STATE.READY);
  assert.equal(next.reply, null);
  assert.equal(next.note, "Use the fixes you listed. Change nothing else.");
  assert.equal(next.new_blocks?.[1]?.html, "I lost my spot <strong>every</strong> time zqxcanary");
  assert.equal(next.new_blocks[0]?.html, "What the chat window cost us zqxcanary");
  assert.match(next.after ?? "", /cost us/);
  assert.equal(next.thread.length, item.thread.length + 1);
  assert.equal(next.thread.at(-1)?.agent.status, "question");
  assert.match(next.change ?? "", /took your proofreading fixes/);
});

test("Keep mine carries the pinned text and changes no words", () => {
  const item = asking();
  const next = keepMineRecord(item);
  assert.equal(next.rev, item.rev + 1);
  assert.equal(next.note, "Keep mine as written. No changes.");
  assert.deepEqual(next.new_blocks, item.new_blocks);
  assert.equal(next.change, item.change);
  assert.equal(next.state, STATE.READY);
});

test("a record waits on the agent after either answer, until the agent replies", () => {
  const item = asking();
  const kept = keepMineRecord(item);
  assert.equal(answeredProofread(kept), true);
  const used = proofreadOffer(item)?.useFixes;
  assert.equal(used && answeredProofread(used), true);
  assert.equal(answeredProofread(item), false);
  assert.equal(answeredProofread({ ...kept, reply: question() }), false);
  assert.equal(answeredProofread({ ...kept, state: STATE.DRAFT }), false);
  assert.equal(answeredProofread(comment()), false);
});

test("the same sentence typed into an ordinary follow-up is not an answer to a proofread", () => {
  const plain = { ...fixtures.runItem(), reply: question() };
  assert.equal(answeredProofread(followUp(plain, "Keep mine as written. No changes.")), false);
  assert.equal(answeredProofread(followUp(asking(), "Only the first one.")), false);
});

test("the pinned words", () => {
  assert.equal(PROOFREAD.USE_LABEL, "Use the fixes");
  assert.equal(PROOFREAD.KEEP_LABEL, "Keep mine");
  assert.equal(PROOFREAD.WAITING, "Waiting on the agent");
});
