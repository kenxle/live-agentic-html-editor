/*
 * read-when: Changing what a key, a commit, a recovery or a deletion writes into an edit's record, or when these tests fail.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  committedEdit,
  deletedBlock,
  draftEdit,
  isNestedShape,
  letsGoOfBlock,
  openedEdit,
  recoveredEdit,
  wasCommitted
} from "../../../../../src/browser/review-layer/editing/edit-record.ts";
import type { EditOrigin } from "../../../../../src/browser/review-layer/editing/edit-record.ts";
import { versionOfMarkup } from "../../../../../src/browser/review-layer/editing/run-fields.ts";
import type { Sitting } from "../../../../../src/browser/review-layer/editing/run-fields.ts";
import { KIND, PLACEMENT, STATE, emptyContext, emptyRegion, hasRunFields } from "../../../../../src/contract/record.ts";
import type { FoldedReply, Item } from "../../../../../src/contract/record.ts";
import { editChangeText } from "../../../../../src/domain/change-text.ts";
import { runChangeText } from "../../../../../src/domain/run-record.ts";
import { createFixtures } from "../../../../support/data/record-fixtures.ts";

const fixtures = createFixtures({ seed: "record" });
const WORDS = "Warm up for ten minutes.";
const LONGER = "Warm up for fifteen minutes.";
const ORIGIN: EditOrigin = {
  page_origin: "http://localhost:3000",
  page_path: "/plan",
  page_title: "Plan",
  page_seq: 1,
  source_hint: null,
  region: emptyRegion(),
  context: emptyContext()
};

function sitting(html: string, more: Partial<Sitting> = {}): Sitting {
  return { anchor: versionOfMarkup(html), anchorTagAfter: null, blocks: [], placement: PLACEMENT.AFTER_ANCHOR, ...more };
}

function opened(): Item {
  return openedEdit(versionOfMarkup(WORDS), ORIGIN);
}

function committed(html = LONGER): Item {
  const item = committedEdit(opened(), sitting(html), "plain", false);
  assert.ok(item);
  return item;
}

function reply(more: Partial<FoldedReply> = {}): FoldedReply {
  return { status: "question", agent: "claude", reason: null, text: null, files: [], at: null, ...more };
}

test("an opened block is a draft with the page's words and no after", () => {
  const item = opened();
  assert.equal(item.state, STATE.DRAFT);
  assert.equal(item.before, WORDS);
  assert.equal(item.after, null);
  assert.equal(item.rev, 1);
  assert.equal(wasCommitted(item), false);
});

test("a key writes the words and leaves revision, state and before alone", () => {
  const typed = draftEdit(opened(), sitting(LONGER), "plain");
  assert.equal(typed.after, LONGER);
  assert.equal(typed.after_html, LONGER);
  assert.equal(typed.before, WORDS);
  assert.equal(typed.rev, 1);
  assert.equal(typed.state, STATE.DRAFT);
  assert.equal(hasRunFields(typed), false);
});

test("a key in an edit with new blocks writes them, and the words of the whole", () => {
  const typed = draftEdit(opened(), sitting(LONGER, { blocks: [{ tag: "p", html: "Then stop." }] }), "run");
  assert.deepEqual(typed.new_blocks, [{ tag: "p", html: "Then stop." }]);
  assert.equal(typed.anchor_after_html, LONGER);
  assert.equal(typed.placement, PLACEMENT.AFTER_ANCHOR);
  assert.equal(typed.after_html, LONGER + "<p>Then stop.</p>");
  assert.equal(typed.after, LONGER + "\n\nThen stop.");
});

test("an edit whose new blocks are all gone again writes those fields empty", () => {
  const run = draftEdit(opened(), sitting(LONGER, { blocks: [{ tag: "p", html: "Then stop." }] }), "run");
  const cleared = draftEdit(run, sitting(LONGER), "cleared");
  assert.deepEqual(cleared.new_blocks, []);
  assert.equal(cleared.anchor_after_html, null);
  assert.equal(cleared.anchor_tag_after, null);
  assert.equal(cleared.placement, null);
  assert.equal(cleared.after, LONGER);
  assert.equal(hasRunFields(cleared), false);
});

test("the first commit is revision one, with its change line and one entry of history", () => {
  const item = committed();
  assert.equal(item.rev, 1);
  assert.equal(item.state, STATE.READY);
  assert.equal(item.kind, KIND.EDIT);
  assert.equal(item.change, editChangeText(KIND.EDIT, WORDS, LONGER, WORDS, LONGER));
  assert.deepEqual(item.after_history.map((entry) => [entry.rev, entry.after]), [[1, LONGER]]);
  assert.equal(wasCommitted(item), true);
});

test("a later commit is one revision more and keeps before", () => {
  const next = committedEdit({ ...committed(), state: STATE.DRAFT }, sitting("Warm up for twenty minutes."), "plain", true);
  assert.equal(next?.rev, 2);
  assert.equal(next.before, WORDS);
  assert.equal(next.after_history.length, 2);
  assert.equal(next.change, editChangeText(KIND.EDIT, WORDS, "Warm up for twenty minutes."));
});

test("a commit with new blocks says the run's own change line", () => {
  const item = committedEdit(opened(), sitting(WORDS, { blocks: [{ tag: "p", html: "Then stop." }] }), "run", false);
  assert.ok(item);
  assert.equal(item.change, runChangeText(item));
  assert.equal(item.kind, KIND.EDIT);
});

test("a commit back at the page's own words is none", () => {
  assert.equal(committedEdit(opened(), sitting("Warm up  for ten minutes.<br>"), "plain", false), null);
});

test("a dead page's draft is committed: a first edit at revision one, a later one at the next", () => {
  const first = recoveredEdit(draftEdit(opened(), sitting(LONGER), "plain"));
  assert.equal(first?.state, STATE.READY);
  assert.equal(first.rev, 1);
  assert.equal(first.after_history.length, 1);
  const later = recoveredEdit({ ...draftEdit(committed(), sitting(LONGER + " Then stretch."), "plain"), state: STATE.DRAFT });
  assert.equal(later?.rev, 2);
  assert.equal(later.after, LONGER + " Then stretch.");
});

test("a committed edit left at the page's own words goes back to the agent all the same", () => {
  const back = recoveredEdit({ ...draftEdit(committed(), sitting(WORDS), "plain"), state: STATE.DRAFT });
  assert.equal(back?.state, STATE.READY);
  assert.equal(back.after, WORDS);
  assert.equal(back.rev, 2);
});

test("a dead page's draft with new blocks is committed whole", () => {
  const run = fixtures.runItem({ state: STATE.DRAFT, after_history: [] });
  const back = recoveredEdit({ ...run, after_history: [] });
  assert.equal(back?.rev, 1);
  assert.deepEqual(back.new_blocks, run.new_blocks);
  assert.equal(back.change, runChangeText(back));
  assert.equal(back.after_history.length, 1);
});

test("a draft with nothing changed, never typed in, not an edit or already sent is left alone", () => {
  assert.equal(recoveredEdit(opened()), null);
  assert.equal(recoveredEdit(draftEdit(opened(), sitting(WORDS), "plain")), null);
  const blank = { ...openedEdit({ text: "", html: "" }, ORIGIN), after: "", after_html: "", new_blocks: [], anchor_after_html: "" };
  assert.equal(recoveredEdit({ ...blank, placement: PLACEMENT.START_OF_CONTAINER }), null);
  assert.equal(recoveredEdit(committed()), null);
  assert.equal(recoveredEdit(fixtures.draftComment()), null);
});

test("deleting a block with no record makes a ready one for the deletion", () => {
  const item = deletedBlock(versionOfMarkup(WORDS), () => ORIGIN, null);
  assert.equal(item.kind, KIND.DELETE);
  assert.equal(item.state, STATE.READY);
  assert.equal(item.before, WORDS);
  assert.equal(item.after, null);
  assert.equal(item.rev, 1);
});

test("deleting a block that has a record is one more of its revisions, with nothing of the edit left", () => {
  const list = fixtures.runItem({ new_blocks: [] });
  const item = deletedBlock({ text: list.before, html: list.before_html }, () => assert.fail("the record knows its place"), list);
  assert.equal(item.id, list.id);
  assert.equal(item.rev, 2);
  assert.equal(item.kind, KIND.DELETE);
  assert.equal(item.after, null);
  assert.equal(hasRunFields(item), false);
});

test("new blocks the page did not show stay in the record of a deleted anchor", () => {
  const run = fixtures.runItem();
  const item = deletedBlock({ text: run.before, html: run.before_html }, () => ORIGIN, run);
  assert.deepEqual(item.new_blocks, run.new_blocks);
});

test("deleting a block in the middle of its first edit is that record's first revision", () => {
  const draft = draftEdit(opened(), sitting(LONGER), "plain");
  const item = deletedBlock({ text: draft.before, html: draft.before_html }, () => ORIGIN, draft);
  assert.equal(item.id, draft.id);
  assert.equal(item.rev, 1);
  assert.equal(item.before, WORDS);
  assert.equal(item.state, STATE.READY);
});

test("a record lets go of its block once the agent placed or refused it", () => {
  const edit = committed();
  const run = fixtures.runItem();
  assert.equal(letsGoOfBlock(edit), false);
  assert.equal(letsGoOfBlock({ ...edit, reply: reply({ proofread: true }) }), false);
  assert.equal(letsGoOfBlock({ ...edit, state: STATE.HANDLED }), true);
  assert.equal(letsGoOfBlock({ ...edit, state: STATE.HANDLED, handled_not_on_page: true }), false);
  assert.equal(letsGoOfBlock({ ...edit, state: STATE.NOT_HANDLED, handled_not_on_page: true }), true);
  assert.equal(letsGoOfBlock({ ...run, reply: reply({ proofread: true }) }), true);
  assert.equal(letsGoOfBlock({ ...run, reply: reply() }), false);
  const round = { rev: 1, reviewer: { note: null, change: null, at: null }, agent: reply({ proofread: true }) };
  assert.equal(letsGoOfBlock({ ...run, thread: [round] }), true);
});

test("only a record from before new blocks holds blocks inside its own markup", () => {
  assert.equal(isNestedShape(fixtures.oldShapeNested()), true);
  assert.equal(isNestedShape(committed()), false);
  assert.equal(isNestedShape(fixtures.runItem()), false);
});
