// read-when: Changing what the proofreading question's two buttons would do, or when these tests fail.
// not-for: The card summary and the empty-page lines; see test/unit/browser/review-layer/rail/.

// The pure half of the proofreading question on a free-writing record (plan
// Task 3.3). The drawn half is in test/browser/edits_tab.spec.js and
// agent_replies.spec.js.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const record = require("../../src/shared/record.js");
const tabDone = require("../../src/layer/tab_done.js");
const { createFixtures } = require("../../src/shared/record_fixtures.js");

const fx = createFixtures({ seed: "rail-run-cards" });

// ---------------------------------------------------------------------------
// The proofreading question
// ---------------------------------------------------------------------------

test("only a question marked proofread on a run record offers the two answers", () => {
  const proof = fx.proofreadQuestion();
  const offer = tabDone.proofreadOffer(proof);
  assert.ok(offer, "a proofread question offers answers");
  assert.equal(offer.keepMine, true);
  assert.ok(offer.useFixes, "its suggestions apply, so Use the fixes is offered");

  const plain = fx.proofreadQuestion();
  plain.reply = Object.assign({}, proof.reply);
  delete plain.reply.proofread;
  delete plain.reply.suggestions;
  plain.reply.text = "Should this go under Intro?";
  assert.equal(tabDone.proofreadOffer(plain), null, "a placement question on a run record offers nothing");

  const handled = fx.proofreadQuestion();
  handled.reply = Object.assign({}, handled.reply, { status: record.REPLY_STATUS.HANDLED });
  assert.equal(tabDone.proofreadOffer(handled), null, "a handled reply is not a question");
});

test("a proofread whose suggestion cannot apply offers Keep mine only", () => {
  const proof = fx.proofreadQuestion();
  proof.reply.suggestions = [{ block: 0, from: "words that are not there", to: "x" }];
  const offer = tabDone.proofreadOffer(proof);
  assert.equal(offer.keepMine, true);
  assert.equal(offer.useFixes, null);
});

test("Use the fixes is the reviewer's reword at the next revision, carrying the pinned reply", () => {
  const proof = fx.proofreadQuestion();
  const next = tabDone.proofreadOffer(proof).useFixes;
  assert.equal(next.rev, proof.rev + 1, "one revision, not two");
  assert.equal(next.state, record.STATE.READY);
  assert.equal(next.reply, null);
  assert.equal(next.note, "Use the fixes you listed. Change nothing else.");
  assert.equal(next.new_blocks[1].html, "I lost my spot <strong>every</strong> time zqxcanary");
  assert.equal(next.new_blocks[0].html, "What the chat window cost us zqxcanary");
  assert.match(next.after, /cost us/);
  assert.equal(next.thread.length, proof.thread ? proof.thread.length + 1 : 1, "the question is archived as a round");
  assert.equal(next.thread[next.thread.length - 1].agent.status, record.REPLY_STATUS.QUESTION);
  assert.match(next.change, /took your proofreading fixes/, "the change sentence tells the agent to replace the fixed words in place");
  assert.ok(!next.proofread, "the fixes revision is not proofread again");
});

test("Keep mine carries the pinned text and changes no words", () => {
  const proof = fx.proofreadQuestion();
  const next = tabDone.keepMineRecord(proof);
  assert.equal(next.rev, proof.rev + 1);
  assert.equal(next.note, "Keep mine as written. No changes.");
  assert.deepEqual(next.new_blocks, proof.new_blocks);
  assert.equal(next.state, record.STATE.READY);
});

test("the pinned words", () => {
  assert.equal(tabDone.PROOFREAD.USE_LABEL, "Use the fixes");
  assert.equal(tabDone.PROOFREAD.KEEP_LABEL, "Keep mine");
  assert.equal(tabDone.PROOFREAD.WAITING, "Waiting on the agent");
});
