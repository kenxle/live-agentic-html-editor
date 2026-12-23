/*
 * read-when: Changing what undo, retire, a deletion or a late answer does to the records, or when these tests fail.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { openedEdit } from "../../../../../src/browser/review-layer/editing/edit-record.ts";
import type { RecordFinder } from "../../../../../src/browser/review-layer/editing/record-finder.ts";
import { UNDO_ALREADY_TAKEN_BACK } from "../../../../../src/browser/review-layer/editing/edit-words.ts";
import { createTakeBack } from "../../../../../src/browser/review-layer/editing/take-back.ts";
import type { TakeBack } from "../../../../../src/browser/review-layer/editing/take-back.ts";
import { keepTaken, takenBlock } from "../../../../../src/browser/review-layer/review/taken-blocks.ts";
import { KIND, STATE } from "../../../../../src/contract/record.ts";
import type { FoldedReply, Item } from "../../../../../src/contract/record.ts";
import { REVERT_DELETE } from "../../../../../src/domain/revert.ts";
import { createFixtures } from "../../../../support/data/record-fixtures.ts";
import { ORIGIN, REVIEW, editRig } from "./edit-rig.ts";
import type { EditRig } from "./edit-rig.ts";
import type { FakeStorage } from "../support/fake-storage.ts";

const fixtures = createFixtures({ seed: "back", page: { origin: "http://localhost:3000", path: "/plan" } });
const BEFORE = "Warm up for ten minutes.";
const AFTER = "Warm up for fifteen minutes.";
const QUESTION: FoldedReply = { status: "question", agent: "claude", reason: null, text: "Sure?", files: [], at: null };

class FakeBlock {
  readonly tagName = "P";
  readonly nextSibling = null;
  parentNode: FakeParent | null;
  innerHTML: string;

  constructor(parent: FakeParent, innerHTML: string) {
    this.parentNode = parent;
    this.innerHTML = innerHTML;
    parent.blocks.push(this);
  }

  remove(): void {
    const parent = this.parentNode;
    if (parent) parent.blocks = parent.blocks.filter((block) => block !== this);
    this.parentNode = null;
  }
}

class FakeParent {
  isConnected = true;
  blocks: FakeBlock[] = [];

  insertBefore(block: FakeBlock): void {
    block.parentNode = this;
    this.blocks.push(block);
  }
}

function isElement(value: unknown): value is Element {
  return value instanceof FakeBlock;
}
function isNode(value: unknown): value is Node {
  return value instanceof FakeParent;
}
function elementOf(block: unknown): Element {
  assert.ok(isElement(block));
  return block;
}

interface Rig extends EditRig {
  readonly back: TakeBack;
  readonly parent: FakeParent;
  readonly block: FakeBlock;
  readonly left: string[];
  readonly passes: string[];
}

function rig(shown = AFTER, storage?: FakeStorage): Rig {
  const base = editRig(storage);
  const parent = new FakeParent();
  const block = new FakeBlock(parent, shown);
  const left: string[] = [];
  const passes: string[] = [];
  const finder: RecordFinder = {
    remember: () => undefined,
    forget: () => undefined,
    placeOf: () => (block.parentNode ? elementOf(block) : null),
    editOn: () => null,
    ownBlocks: () => []
  };
  const back = createTakeBack({
    reviewId: REVIEW,
    records: base.records,
    finder,
    undone: base.store,
    originOf: () => ORIGIN,
    leaveSession: (id) => left.push(id),
    replay: (reason) => passes.push(reason)
  });
  return { ...base, back, parent, block, left, passes };
}

function held(rigged: Rig, more: Partial<Item> = {}): Item {
  const item = { ...fixtures.edit({ before: BEFORE, before_html: BEFORE, after: AFTER, after_html: AFTER }), ...more };
  rigged.store.write(REVIEW, item);
  return item;
}

function mintedFrom(rigged: Rig, id: string | null | undefined): Item {
  const item = rigged.stored(id ?? "");
  assert.ok(item);
  return item;
}

test("undoing a record that does not exist says so", () => {
  assert.deepEqual(rig().back.undo("itm_nope"), { reverted: false, kind: null, reason: "no record itm_nope" });
});

test("undo puts the words back and takes the record out of the browser and the helper", () => {
  const on = rig();
  const item = held(on);
  assert.deepEqual(on.back.undo(item.id), { reverted: true, kind: KIND.EDIT, reason: null, revert: null });
  assert.equal(on.block.innerHTML, BEFORE);
  assert.equal(on.stored(item.id), null);
  assert.deepEqual(on.log, ["queued a delete", "told undone"]);
  assert.deepEqual(on.left, [item.id]);
  assert.deepEqual(on.passes, ["undo"]);
});

test("a stored record's markup is cleaned before undo writes it", () => {
  const on = rig();
  const item = held(on, { before_html: 'Warm  up <img src="x" onerror="steal()"><a href="javascript:steal()">now</a><script>steal()</script>' });
  on.back.undo(item.id);
  assert.equal(on.block.innerHTML, 'Warm  up <img src="x"><a>now</a>');
});

test("undo of a handled edit keeps it and asks the agent to take the words out, once", () => {
  const on = rig();
  const item = held(on, { state: STATE.HANDLED });
  const { reverted, revert } = on.back.undo(item.id);
  assert.equal(reverted, true);
  assert.equal(on.stored(item.id)?.state, STATE.HANDLED);
  const back = mintedFrom(on, revert);
  assert.equal(back.reverts, item.id);
  assert.equal(back.state, STATE.READY);
  assert.equal(back.after, BEFORE);
  assert.deepEqual(on.posted.map((each) => "item" in each && each.options), [{ immediate: "ready" }]);
  assert.deepEqual(on.back.undo(item.id), { reverted: false, kind: KIND.EDIT, reason: UNDO_ALREADY_TAKEN_BACK, revert: null });
});

test("undo of a sent edit the agent asked about sends a take-back and drops the edit", () => {
  const on = rig();
  const item = held(on, { reply: QUESTION });
  const { revert } = on.back.undo(item.id);
  assert.equal(mintedFrom(on, revert).reverts, item.id);
  assert.equal(on.stored(item.id), null);
  assert.deepEqual(on.told.map(({ event }) => event), ["reverted", "undone"]);
});

test("undo changes nothing when the passage is not on the page", () => {
  const on = rig();
  const item = held(on);
  on.block.remove();
  const got = on.back.undo(item.id);
  assert.equal(got.reverted, false);
  assert.match(got.reason ?? "", /not on th/);
  assert.deepEqual(on.stored(item.id), item);
});

test("undo leaves the page alone when the record cannot be removed, and says why", () => {
  const on = rig();
  const item = held(on);
  on.fill();
  const got = on.back.undo(item.id);
  assert.equal(got.reverted, false);
  assert.match(got.reason ?? "", /storage is full/);
  assert.equal(on.block.innerHTML, AFTER);
  assert.deepEqual(on.stored(item.id), item);
  assert.equal(on.store.undoneEdit(REVIEW, item.id), null);
  assert.deepEqual(on.log, []);
});

test("undo leaves the page alone when the take-back cannot be saved, and no take-back comes later", () => {
  const on = rig();
  const item = held(on, { state: STATE.HANDLED });
  on.fill();
  assert.equal(on.back.undo(item.id).reverted, false);
  assert.equal(on.block.innerHTML, AFTER);
  assert.deepEqual(on.records.waiting(), []);
  on.free();
  assert.equal(on.back.undo(item.id).reverted, true);
  assert.equal(on.block.innerHTML, BEFORE);
});

test("a deletion is saved before the block goes, and undo puts the same block back with its words", () => {
  const on = rig(BEFORE);
  const item = on.back.deleteBlock(elementOf(on.block), null);
  assert.ok(item);
  assert.equal(item.kind, KIND.DELETE);
  assert.equal(item.before, BEFORE);
  assert.deepEqual(on.parent.blocks, []);
  assert.deepEqual(on.passes, ["commit"]);
  assert.equal(on.back.undo(item.id).reverted, true);
  assert.deepEqual(on.parent.blocks, [on.block]);
  assert.equal(takenBlock(item.id), null);
});

test("a deletion that cannot be saved leaves the block and no record", () => {
  const on = rig(BEFORE);
  on.fill();
  assert.equal(on.back.deleteBlock(elementOf(on.block), null), null);
  assert.deepEqual(on.parent.blocks, [on.block]);
  assert.equal(on.failures.length, 1);
  assert.deepEqual(on.records.all(), []);
});

test("a block deleted in the middle of an edit comes back with the page's words", () => {
  const on = rig("Half typed");
  const draft = { ...openedEdit({ text: BEFORE, html: BEFORE }, ORIGIN), after: "Half typed", after_html: "Half typed" };
  on.store.write(REVIEW, draft);
  const item = on.back.deleteBlock(elementOf(on.block), draft);
  assert.equal(item?.id, draft.id);
  assert.equal(item.before, BEFORE);
  on.back.undo(item.id);
  assert.equal(on.block.innerHTML, BEFORE);
});

test("undo of a deletion says so when its place is gone or was never known", () => {
  const on = rig(BEFORE);
  const item = { ...fixtures.deletion(), page_path: "/plan" };
  on.store.write(REVIEW, item);
  assert.match(on.back.undo(item.id).reason ?? "", /nothing is remembered/);
  assert.ok(isNode(on.parent));
  keepTaken(item.id, { block: elementOf(on.block), parent: on.parent, next: null });
  on.parent.isConnected = false;
  assert.match(on.back.undo(item.id).reason ?? "", /gone from the page/);
  assert.ok(on.stored(item.id));
});

test("retire drops the record and leaves the page alone", () => {
  const on = rig();
  const item = held(on);
  assert.deepEqual(on.back.retire(item.id), { retired: true, kind: KIND.EDIT, reason: null });
  assert.equal(on.stored(item.id), null);
  assert.equal(on.block.innerHTML, AFTER);
  const other = held(on);
  on.fill();
  assert.equal(on.back.retire(other.id).retired, false);
  assert.ok(on.stored(other.id));
});

test("an answer to an undone edit asks for the words back, also on the next page", () => {
  const first = rig();
  const item = held(first);
  first.back.undo(item.id);
  const next = rig(BEFORE, first.storage);
  const back = mintedFrom(next, next.back.answeredAfterUndo(item.id, item.rev, "handled"));
  assert.equal(back.reverts, item.id);
  assert.equal(back.after, BEFORE);
  assert.deepEqual(next.told.map(({ event }) => event), ["reverted"]);
  assert.equal(next.back.answeredAfterUndo(item.id, item.rev, "handled"), null, "once");
});

test("an answer to an undone deletion asks for the block back", () => {
  const on = rig(BEFORE);
  const item = on.back.deleteBlock(elementOf(on.block), null);
  assert.ok(item);
  on.back.undo(item.id);
  assert.equal(mintedFrom(on, on.back.answeredAfterUndo(item.id, 1, "handled")).change, REVERT_DELETE);
});

test("only an answer to the undone revision that changed something makes a take-back", () => {
  const on = rig();
  const item = held(on);
  assert.equal(on.back.answeredAfterUndo(item.id, 1, "handled"), null, "nobody undid it");
  on.back.undo(item.id);
  assert.equal(on.back.answeredAfterUndo(item.id, 2, "handled"), null);
  assert.equal(on.back.answeredAfterUndo(item.id, 1, "not_handled"), null);
  assert.equal(on.back.answeredAfterUndo(item.id, 1, "handled"), null, "it was answered");
  assert.deepEqual(on.records.all(), []);
});

test("an edit that was never sent is forgotten once undone", () => {
  const on = rig();
  const item = held(on, { state: STATE.DRAFT, after_history: [] });
  on.back.undo(item.id);
  assert.equal(on.store.undoneEdit(REVIEW, item.id), null);
});

test("a take-back a full storage refused waits, and is not made twice", () => {
  const on = rig();
  const item = held(on);
  on.back.undo(item.id);
  on.fill();
  const id = on.back.answeredAfterUndo(item.id, 1, "handled");
  assert.deepEqual(on.records.waiting(), [id]);
  assert.equal(on.back.answeredAfterUndo(item.id, 1, "handled"), null);
  on.free();
  on.records.retry();
  assert.equal(mintedFrom(on, id).reverts, item.id);
});
