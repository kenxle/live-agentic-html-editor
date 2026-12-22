// read-when: Changing the lifecycle transition table or the merge rule, or when its tests fail.

// The lifecycle transition table with its actor column, and the merge rule.
//
// Ranked test 11 is in this file: the merge rule as a pure unit test, browser
// wins on content, store wins on lifecycle per revision, and a stale revision
// cannot retire a current one.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const record = require("../../src/shared/record.js");
const lifecycle = require("../../src/shared/lifecycle.js");
const merge = require("../../src/shared/merge.js");

const PAGE = { page_origin: "http://localhost:3000", page_path: "/clients", page_title: "Clients", page_seq: 1 };

function anItem(overrides) {
  return record.newItem(
    Object.assign(
      {
        kind: record.KIND.EDIT,
        state: record.STATE.READY,
        before: "old wording",
        after: "new wording",
        change: "tightened the sentence"
      },
      PAGE,
      overrides || {}
    )
  );
}

// ---------------------------------------------------------------------------
// The lifecycle: four states, and the actor column
// ---------------------------------------------------------------------------

test("the agent may only move a READY item, and never a draft", () => {
  const A = lifecycle.ACTOR.AGENT;
  const S = record.STATE;
  assert.equal(lifecycle.canTransition(S.READY, S.HANDLED, A), true);
  assert.equal(lifecycle.canTransition(S.READY, S.NOT_HANDLED, A), true);
  // The forged burn-down with a friendly face.
  assert.equal(lifecycle.canTransition(S.DRAFT, S.HANDLED, A), false);
  assert.equal(lifecycle.canTransition(S.DRAFT, S.READY, A), false);
  assert.equal(lifecycle.canTransition(S.NOT_HANDLED, S.HANDLED, A), false);
  assert.equal(lifecycle.canTransition(S.HANDLED, S.READY, A), false, "only the reviewer reopens");
});

test("the helper makes no lifecycle transition on its own initiative", () => {
  for (const t of lifecycle.TRANSITIONS) {
    assert.notEqual(t.actor, lifecycle.ACTOR.HELPER);
  }
});

test("reopening is a transition from handled back to ready, and it is the reviewer's (R38)", () => {
  const R = lifecycle.ACTOR.REVIEWER;
  const S = record.STATE;
  assert.equal(lifecycle.canTransition(S.HANDLED, S.READY, R), true);
  assert.equal(lifecycle.canTransition(S.NOT_HANDLED, S.READY, R), true);
});

test("rewording takes a ready or not_handled item back to draft, and only the reviewer does it", () => {
  const R = lifecycle.ACTOR.REVIEWER;
  const A = lifecycle.ACTOR.AGENT;
  const S = record.STATE;
  assert.equal(lifecycle.canTransition(S.READY, S.DRAFT, R), true);
  assert.equal(lifecycle.canTransition(S.NOT_HANDLED, S.DRAFT, R), true);
  assert.equal(lifecycle.canTransition(S.DRAFT, S.NOT_HANDLED, R), true, "typing the refused wording back");
  assert.equal(lifecycle.canTransition(S.HANDLED, S.DRAFT, R), false, "a handled edit is never withdrawn by typing");
  assert.equal(lifecycle.canTransition(S.READY, S.DRAFT, A), false);
  assert.equal(lifecycle.canTransition(S.NOT_HANDLED, S.DRAFT, A), false);
  assert.equal(lifecycle.canTransition(S.DRAFT, S.NOT_HANDLED, A), false);
});

test("a handled item cannot be deleted, because it is the record that a fix landed", () => {
  const R = lifecycle.ACTOR.REVIEWER;
  assert.equal(lifecycle.canDelete(record.STATE.DRAFT, R), true);
  assert.equal(lifecycle.canDelete(record.STATE.READY, R), true);
  // The agent replied that it did NOT make the change, so nothing landed in the
  // source and the item is still the reviewer's own outstanding work. Dropping
  // it costs nobody anything, which is what the rule under DELETABLE_FROM says.
  assert.equal(lifecycle.canDelete(record.STATE.NOT_HANDLED, R), true);
  assert.equal(record.isOutstanding({ state: record.STATE.NOT_HANDLED }), true, "and the codebase already calls it that");
  // Handled is the one no, and it is not a refusal to the reviewer: undo still
  // runs on a handled edit, and instead of dropping the record it mints the work
  // of taking the change back out of the source (record.revertOf).
  assert.equal(lifecycle.canDelete(record.STATE.HANDLED, R), false);
  assert.equal(lifecycle.canDelete(record.STATE.READY, lifecycle.ACTOR.AGENT), false);
});

test("an illegal transition throws rather than being ignored", () => {
  assert.throws(
    () => lifecycle.assertTransition(record.STATE.HANDLED, record.STATE.NOT_HANDLED, lifecycle.ACTOR.AGENT),
    /illegal lifecycle transition/
  );
});

test("only ready items are actionable, so a draft never reaches an agent (R7)", () => {
  assert.deepEqual(lifecycle.ACTIONABLE_STATES, [record.STATE.READY]);
});

// ---------------------------------------------------------------------------
// The revision rule, and question as a reply status
// ---------------------------------------------------------------------------

test("a reply applies only for the revision it names (R9, R21)", () => {
  const item = anItem();
  assert.equal(lifecycle.replyApplies(item, 1), true);
  const reworded = record.bumpRev(item, { after: "reworded after the agent read it" });
  assert.equal(lifecycle.replyApplies(reworded, 1), false, "the older rev must not win");
  assert.equal(lifecycle.replyApplies(reworded, 2), true);
});

test("a reply naming an old revision is refused and the item stays outstanding", () => {
  const reworded = record.bumpRev(anItem(), { after: "reworded" });
  const got = lifecycle.applyReply(reworded, { rev: 1, status: "handled", agent: "claude" });
  assert.equal(got.accepted, false);
  assert.equal(got.state, record.STATE.READY, "the rewording stays outstanding");
  assert.match(got.refusal, /rev 1 but the item is at rev 2/);
});

test("a question leaves the item ready, because the work is still outstanding", () => {
  const item = anItem();
  const got = lifecycle.applyReply(item, { rev: 1, status: "question", text: "which of the two headings?" });
  assert.equal(got.accepted, true);
  assert.equal(got.state, record.STATE.READY);
});

test("a handled reply naming the current rev retires the item; not_handled keeps it visible", () => {
  const item = anItem();
  assert.equal(lifecycle.applyReply(item, { rev: 1, status: "handled" }).state, record.STATE.HANDLED);
  assert.equal(lifecycle.applyReply(item, { rev: 1, status: "not_handled", reason: "no such file" }).state, record.STATE.NOT_HANDLED);
});

test("a reply cannot move a draft, whatever revision it names", () => {
  const draft = record.newItem(Object.assign({ kind: record.KIND.COMMENT, note: "half a thought" }, PAGE));
  const got = lifecycle.applyReply(draft, { rev: 1, status: "handled" });
  assert.equal(got.accepted, false);
  assert.equal(got.state, record.STATE.DRAFT);
  assert.match(got.refusal, /only a ready item is actionable/);
});

// ---------------------------------------------------------------------------
// The merge rule (ranked test 11)
// ---------------------------------------------------------------------------

test("the browser wins on content for anything the helper has not acknowledged", () => {
  const stored = anItem({ id: "itm_1", note: "what the helper has", after: "helper's copy" });
  const inBrowser = Object.assign({}, stored, { note: "what the reviewer just typed", after: "browser's copy" });
  const got = merge.mergeItem(inBrowser, stored);
  assert.equal(got.item.note, "what the reviewer just typed");
  assert.equal(got.item.after, "browser's copy");
  assert.equal(got.reason, merge.REASON.SAME_REV_UNACKED);
});

test("the store wins on lifecycle at the same revision", () => {
  const stored = anItem({ id: "itm_1", state: record.STATE.HANDLED });
  const inBrowser = Object.assign({}, stored, { state: record.STATE.READY, note: "local words" });
  const got = merge.mergeItem(inBrowser, stored);
  assert.equal(got.item.state, record.STATE.HANDLED, "lifecycle is the store's");
  assert.equal(got.item.note, "local words", "content is still the browser's");
});

test("a stale revision cannot retire a current one: the reword-offline case", () => {
  // rev 1 was marked handled while the helper was up. The helper went down,
  // the reviewer reworded to rev 2, and the page reloaded.
  const storedRev1Handled = anItem({ id: "itm_1", state: record.STATE.HANDLED, after: "the agent's version" });
  const browserRev2 = record.bumpRev(
    anItem({ id: "itm_1", state: record.STATE.READY, after: "the agent's version" }),
    { after: "the reviewer's rewording" }
  );

  const got = merge.mergeItem(browserRev2, storedRev1Handled);

  assert.equal(got.item.rev, 2);
  assert.equal(got.item.state, record.STATE.READY, "the rewording is NOT swallowed by a handled naming rev 1");
  assert.equal(got.item.after, "the reviewer's rewording");
  assert.equal(got.reason, merge.REASON.BROWSER_NEWER_REV);
});

test("an acknowledged browser copy does not overwrite the store's content", () => {
  const stored = anItem({ id: "itm_1", state: record.STATE.HANDLED, note: "the words the helper stored" });
  const acked = Object.assign({}, stored, { note: "a stale local copy", acknowledged: true });
  const got = merge.mergeItem(acked, stored);
  assert.equal(got.item.note, "the words the helper stored");
  assert.equal(got.reason, merge.REASON.SAME_REV_ACKED);
});

test("a store revision ahead of the browser wins outright", () => {
  const inBrowser = anItem({ id: "itm_1" });
  const stored = record.bumpRev(inBrowser, { after: "another window moved it on" });
  const got = merge.mergeItem(inBrowser, stored);
  assert.equal(got.item.rev, 2);
  assert.equal(got.reason, merge.REASON.STORE_NEWER_REV);
});

test("an item only one side has survives the merge", () => {
  const only = anItem({ id: "itm_only" });
  assert.equal(merge.mergeItem(only, null).reason, merge.REASON.ONLY_BROWSER);
  assert.equal(merge.mergeItem(null, only).reason, merge.REASON.ONLY_STORE);
  assert.throws(() => merge.mergeItem(null, null), /at least one side/);
});

test("merging two lists keeps the browser's order, so the rail does not reshuffle", () => {
  const a = anItem({ id: "itm_a" });
  const b = anItem({ id: "itm_b" });
  const c = anItem({ id: "itm_c" });
  const got = merge.mergeLists([a, b], [b, c]);
  assert.deepEqual(got.items.map((i) => i.id), ["itm_a", "itm_b", "itm_c"]);
  assert.equal(got.reasons.itm_a, merge.REASON.ONLY_BROWSER);
  assert.equal(got.reasons.itm_c, merge.REASON.ONLY_STORE);
});

test("merging two different items is a loud error, never a silent pick", () => {
  assert.throws(() => merge.mergeItem(anItem({ id: "itm_a" }), anItem({ id: "itm_b" })), /two different items/);
});
