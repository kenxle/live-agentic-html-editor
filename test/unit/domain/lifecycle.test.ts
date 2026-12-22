/*
 * read-when: Changing src/domain/lifecycle.ts, who may move an item, or what a reply does to it, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { KIND, STATE, STATES } from "../../../src/contract/record.ts";
import type { Item, ItemState } from "../../../src/contract/record.ts";
import { bumpRev } from "../../../src/domain/item-revisions.ts";
import { isClosedByReviewer, isOutstanding, isReplayable, isUnansweredReady } from "../../../src/domain/item-status.ts";
import {
  ACTOR,
  applyReply,
  assertTransition,
  canClose,
  canDelete,
  canTransition,
  closeItem,
  replyApplies,
  undoTakesBack
} from "../../../src/domain/lifecycle.ts";
import type { Actor } from "../../../src/domain/lifecycle.ts";
import { callUntyped } from "../contract/support/untyped.ts";
import { AT, anItem, archived, folded } from "./support/items.ts";

const REVIEWER_MOVES: ReadonlySet<string> = new Set([
  "draft>draft",
  "draft>ready",
  "draft>not_handled",
  "ready>ready",
  "ready>draft",
  "ready>handled",
  "not_handled>draft",
  "not_handled>ready",
  "not_handled>handled",
  "handled>ready"
]);
const AGENT_MOVES: ReadonlySet<string> = new Set(["ready>handled", "ready>not_handled"]);

function everyPair(): readonly { readonly from: ItemState; readonly to: ItemState }[] {
  return STATES.flatMap((from) => STATES.map((to) => ({ from, to })));
}

function comment(overrides: Partial<Item> = {}): Item {
  return { ...anItem({ kind: KIND.COMMENT, note: "tighten this paragraph" }), ...overrides };
}

test("ACTOR names the two who may move an item", () => {
  assert.deepEqual(ACTOR, { REVIEWER: "reviewer", AGENT: "agent" });
});

test("over every pair of states, the reviewer and the agent have exactly their moves and the helper has none", () => {
  const table: readonly { readonly actor: Actor; readonly moves: ReadonlySet<string> }[] = [
    { actor: "reviewer", moves: REVIEWER_MOVES },
    { actor: "agent", moves: AGENT_MOVES }
  ];
  for (const { actor, moves } of table) {
    for (const { from, to } of everyPair()) {
      assert.equal(canTransition(from, to, actor), moves.has(from + ">" + to), actor + " " + from + " to " + to);
    }
  }
  for (const { from, to } of everyPair()) assert.equal(callUntyped(canTransition, from, to, "helper"), false, from + " to " + to);
});

test("a state or an actor from outside the closed lists has no move", () => {
  assert.equal(callUntyped(canTransition, null, "draft", "reviewer"), false);
  assert.equal(callUntyped(canTransition, "question", "ready", "reviewer"), false);
  assert.equal(callUntyped(canTransition, "ready", "handled", "bot"), false);
  assert.equal(callUntyped(canDelete, "question", "reviewer"), false);
});

test("an allowed move returns the state it moves to, and any other throws with the whole sentence", () => {
  assert.equal(assertTransition(STATE.READY, STATE.HANDLED, ACTOR.AGENT), "handled");
  assert.throws(() => assertTransition(STATE.HANDLED, STATE.NOT_HANDLED, ACTOR.AGENT), {
    name: "Error",
    message: "illegal lifecycle transition: handled -> not_handled by agent. Legal transitions are listed in src/domain/lifecycle.ts"
  });
});

test("a handled item cannot be deleted, and only the reviewer deletes anything", () => {
  for (const state of STATES) {
    assert.equal(canDelete(state, ACTOR.REVIEWER), state !== STATE.HANDLED, state);
    assert.equal(canDelete(state, ACTOR.AGENT), false, state);
    assert.equal(callUntyped(canDelete, state, "helper"), false, state);
  }
});

test("only ready and not_handled items can be closed", () => {
  for (const state of STATES) {
    assert.equal(canClose(comment({ state })), state === "ready" || state === "not_handled", state);
  }
  assert.equal(canClose(null), false);
  assert.equal(canClose(undefined), false);
});

test("closeItem keeps the revision and the reply, names the reviewer, and clears a held claim", () => {
  const held = comment({ reply: folded(), handled_not_on_page: true });
  const closed = closeItem(held, AT);
  assert.deepEqual(closed, { ...held, state: "handled", closed_by: "reviewer", closed_at: AT, handled_not_on_page: false });
  assert.deepEqual(Object.keys(closed), [...Object.keys(held), "closed_by", "closed_at"]);
  assert.equal(held.state, "ready", "the input is untouched");
  assert.ok(isClosedByReviewer(closed));
  assert.ok(!isOutstanding(closed));
  assert.ok(!isReplayable(closed));
  assert.ok(!isUnansweredReady(closed));
});

test("a close with no time takes the current one", () => {
  for (const at of [undefined, null, ""]) {
    assert.match(String(closeItem(comment(), at).closed_at), /^\d{4}-\d\d-\d\dT/);
  }
});

test("closing a draft or a handled item throws", () => {
  for (const state of [STATE.DRAFT, STATE.HANDLED]) {
    assert.throws(() => closeItem(comment({ state })), {
      message: "illegal lifecycle transition: " + state + " -> handled by reviewer. Legal transitions are listed in src/domain/lifecycle.ts"
    });
  }
});

test("a new revision drops the close mark", () => {
  const reopened = bumpRev(closeItem(comment()), { note: "one more thing", state: STATE.READY });
  assert.equal(reopened.closed_by, undefined);
  assert.equal(reopened.closed_at, undefined);
});

test("an undo takes the change back for a handled item and for one an agent has answered", () => {
  assert.equal(undoTakesBack(comment({ state: STATE.HANDLED })), true);
  assert.equal(undoTakesBack(comment({ state: STATE.NOT_HANDLED, reply: folded() })), false);
  for (const state of [STATE.READY, STATE.DRAFT]) {
    assert.equal(undoTakesBack(comment({ state })), false, state);
    assert.equal(undoTakesBack(comment({ state, reply: folded() })), true, state);
    const round = { rev: 1, reviewer: { note: "n", change: null, at: AT }, agent: archived() };
    assert.equal(undoTakesBack(comment({ state, thread: [round] })), true, state);
  }
  assert.equal(undoTakesBack(null), false);
  assert.equal(undoTakesBack(undefined), false);
});

test("a reply applies only for the revision it names", () => {
  const item = anItem();
  assert.equal(replyApplies(item, 1), true);
  const reworded = bumpRev(item, { after: "reworded after the agent read it" });
  assert.equal(replyApplies(reworded, 1), false);
  assert.equal(replyApplies(reworded, 2), true);
  assert.equal(callUntyped(replyApplies, item, "1"), false, "a revision that is not a number names none");
});

test("a reply with an unknown status is refused first, even on a closed item", () => {
  assert.deepEqual(applyReply(closeItem(comment()), { rev: 1, status: "done" }), {
    accepted: false,
    state: "handled",
    refusal: "unknown reply status done"
  });
});

test("no reply moves a closed item, whatever it says", () => {
  const closed = closeItem(comment());
  for (const status of ["handled", "not_handled", "question"]) {
    assert.deepEqual(applyReply(closed, { rev: 9, status }), {
      accepted: false,
      state: "handled",
      refusal: "the reviewer marked this item done; it takes no reply"
    });
  }
});

test("a reply naming an old revision is refused and the item stays outstanding", () => {
  const reworded = bumpRev(anItem(), { after: "reworded" });
  assert.deepEqual(applyReply(reworded, { rev: 1, status: "handled" }), {
    accepted: false,
    state: "ready",
    refusal: "reply names rev 1 but the item is at rev 2; the reviewer reworded it, so it stays outstanding"
  });
  assert.deepEqual(callUntyped(applyReply, anItem(), { rev: "1", status: "handled" }), {
    accepted: false,
    state: "ready",
    refusal: "reply names rev 1 but the item is at rev 1; the reviewer reworded it, so it stays outstanding"
  });
});

test("a reply cannot move a draft, not even a question", () => {
  for (const status of ["handled", "not_handled", "question"]) {
    assert.deepEqual(applyReply(comment({ state: STATE.DRAFT }), { rev: 1, status }), {
      accepted: false,
      state: "draft",
      refusal: "the item is a draft (the reviewer is still writing or rewording it); only a ready item is actionable"
    });
  }
});

test("a question leaves the item where it is", () => {
  for (const state of [STATE.READY, STATE.HANDLED, STATE.NOT_HANDLED]) {
    assert.deepEqual(applyReply(comment({ state }), { rev: 1, status: "question" }), { accepted: true, state, refusal: null });
  }
});

test("a handled claim the page does not show is accepted and does not retire", () => {
  const got = applyReply(comment(), { rev: 1, status: "handled", page_shows_change: false });
  assert.deepEqual(got, { accepted: true, state: "ready", refusal: null, not_on_page: true });
  assert.deepEqual(Object.keys(got), ["accepted", "state", "refusal", "not_on_page"]);
  for (const shown of [true, null]) {
    assert.deepEqual(applyReply(comment(), { rev: 1, status: "handled", page_shows_change: shown }), {
      accepted: true,
      state: "handled",
      refusal: null
    });
  }
});

test("a handled reply retires a ready item, and not_handled keeps it visible", () => {
  assert.deepEqual(applyReply(comment(), { rev: 1, status: "handled" }), { accepted: true, state: "handled", refusal: null });
  assert.deepEqual(applyReply(comment(), { rev: 1, status: "not_handled" }), {
    accepted: true,
    state: "not_handled",
    refusal: null
  });
});

test("an agent may not move an item that is not ready", () => {
  assert.deepEqual(applyReply(comment({ state: STATE.NOT_HANDLED }), { rev: 1, status: "handled" }), {
    accepted: false,
    state: "not_handled",
    refusal: "an agent may not move an item from not_handled to handled; only a ready item is actionable"
  });
});
