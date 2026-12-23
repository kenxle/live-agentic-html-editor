/*
 * read-when: Changing an open edit's state, revision or ending, or when these tests fail.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { createEditSession } from "../../../../../src/browser/review-layer/editing/edit-session.ts";
import type { CommitOutcome, EditSession } from "../../../../../src/browser/review-layer/editing/edit-session.ts";
import type { Sitting, SittingStart } from "../../../../../src/browser/review-layer/editing/run-fields.ts";
import { STATE, hasRunFields } from "../../../../../src/contract/record.ts";
import type { FoldedReply, Item } from "../../../../../src/contract/record.ts";
import { WORDS, editRig, opened, sitting } from "./edit-rig.ts";
import type { EditRig } from "./edit-rig.ts";

const LONGER = "Warm up for fifteen minutes.";
const STAY = { isLeaving: false };
const LEAVE = { isLeaving: true };
const HANDLED: FoldedReply = { status: "handled", agent: "claude", reason: null, text: null, files: [], at: null };

function startOf(item: Item, more: Partial<SittingStart> = {}): SittingStart {
  return {
    before: { text: item.before, html: item.before_html },
    anchorTag: "p",
    isContainer: false,
    hadRunFields: hasRunFields(item),
    hasUnseenRun: false,
    ...more
  };
}

function newEdit(rig: EditRig): EditSession {
  const item = opened();
  rig.records.open(item);
  return createEditSession({ item, isNew: true, start: startOf(item), opened: sitting(WORDS), records: rig.records });
}

function reopen(rig: EditRig, id: string, showing: Sitting): EditSession {
  const item = rig.records.current(id);
  assert.ok(item);
  return createEditSession({ item, isNew: false, start: startOf(item), opened: showing, records: rig.records });
}

function committedItem(outcome: CommitOutcome): Item {
  assert.ok(outcome.kind === "committed");
  return outcome.item;
}

function committed(rig: EditRig, words = LONGER): Item {
  const session = newEdit(rig);
  session.key(sitting(words));
  const item = committedItem(session.commit(sitting(words), STAY));
  clear(rig);
  return item;
}

function clear(rig: EditRig): void {
  rig.posted.length = 0;
  rig.told.length = 0;
  rig.log.length = 0;
}

function posts(rig: EditRig): unknown[] {
  return rig.posted.map((each) => ("deleted" in each ? "delete" : [each.item.state, each.item.rev, each.options]));
}

test("each key of a first edit is stored as a draft at revision one", () => {
  const rig = editRig();
  const session = newEdit(rig);
  clear(rig);
  assert.equal(session.key(sitting("Warm up for f")), "saved");
  assert.equal(session.key(sitting(LONGER)), "saved");
  assert.equal(rig.stored(session.id)?.after, LONGER);
  assert.equal(session.item().after, LONGER);
  assert.deepEqual(posts(rig), [["draft", 1, undefined], ["draft", 1, undefined]]);
  assert.deepEqual(rig.told.map((each) => each.event), ["typed", "typed"]);
});

test("a first commit is ready at revision one and goes out at once", () => {
  const rig = editRig();
  const session = newEdit(rig);
  clear(rig);
  const item = committedItem(session.commit(sitting(LONGER), STAY));
  assert.equal(item.rev, 1);
  assert.deepEqual(rig.stored(session.id), item);
  assert.deepEqual(posts(rig), [["ready", 1, { immediate: "ready" }]]);
  assert.deepEqual(rig.told.map((each) => each.event), ["committed"]);
});

test("a commit of a page that is leaving is queued without asking for a post now", () => {
  const rig = editRig();
  const session = newEdit(rig);
  clear(rig);
  session.commit(sitting(LONGER), LEAVE);
  assert.deepEqual(posts(rig), [["ready", 1, undefined]]);
});

test("a block opened and left as it was leaves no record", () => {
  const rig = editRig();
  const session = newEdit(rig);
  assert.deepEqual(session.commit(sitting(WORDS), STAY), { kind: "unchanged" });
  assert.equal(rig.stored(session.id), null);
  assert.deepEqual(rig.told.map((each) => each.event), ["discarded"]);
});

test("opening a sent edit and leaving it writes nothing", () => {
  const rig = editRig();
  const item = committed(rig);
  assert.deepEqual(reopen(rig, item.id, sitting(LONGER)).commit(sitting(LONGER), STAY), { kind: "unchanged" });
  assert.deepEqual(rig.log, []);
  assert.deepEqual(rig.stored(item.id), item);
});

test("the first changed key of a sent edit takes it back, and says so once", () => {
  const rig = editRig();
  const session = reopen(rig, committed(rig).id, sitting(LONGER));
  session.key(sitting(LONGER + " T"));
  session.key(sitting(LONGER + " Th"));
  assert.equal(rig.stored(session.id)?.state, STATE.DRAFT);
  assert.deepEqual(posts(rig), [
    ["draft", 1, { existing: true, withdrawnFromReady: true }],
    ["draft", 1, { existing: true }]
  ]);
});

test("a taken back edit typed back to what it was is ready again at its revision", () => {
  const rig = editRig();
  const session = reopen(rig, committed(rig).id, sitting(LONGER));
  session.key(sitting(LONGER + " T"));
  session.key(sitting(LONGER));
  assert.equal(rig.stored(session.id)?.state, STATE.READY);
  assert.deepEqual(session.commit(sitting(LONGER), STAY), { kind: "unchanged" });
  assert.equal(rig.stored(session.id)?.rev, 1);
});

test("an edit typed back after its last saved key is put right by the commit", () => {
  const rig = editRig();
  const session = reopen(rig, committed(rig).id, sitting(LONGER));
  session.key(sitting(LONGER + " T"));
  assert.deepEqual(session.commit(sitting(LONGER), STAY), { kind: "unchanged" });
  assert.equal(rig.stored(session.id)?.state, STATE.READY);
  assert.equal(rig.stored(session.id)?.after, LONGER);
});

test("a reworded sent edit is the next revision with its first before", () => {
  const rig = editRig();
  const session = reopen(rig, committed(rig).id, sitting(LONGER));
  session.key(sitting("Warm up slowly."));
  const item = committedItem(session.commit(sitting("Warm up slowly."), STAY));
  assert.equal(item.rev, 2);
  assert.equal(item.before, WORDS);
  assert.equal(item.after_history.length, 2);
});

test("a sent edit put back to the page's own words is ready again and no new revision", () => {
  const rig = editRig();
  const session = reopen(rig, committed(rig).id, sitting(LONGER));
  session.key(sitting(WORDS));
  assert.deepEqual(session.commit(sitting(WORDS), STAY), { kind: "unchanged" });
  const item = rig.stored(session.id);
  assert.equal(item?.state, STATE.READY);
  assert.equal(item.rev, 1);
  assert.equal(item.after, WORDS);
});

test("an answer that arrives while the block is open stays, and typing does not ask the agent again", () => {
  const rig = editRig();
  const item = committed(rig);
  const session = reopen(rig, item.id, sitting(LONGER));
  rig.store.write("review-edits", { ...item, state: STATE.HANDLED, reply: HANDLED });
  session.key(sitting(LONGER + " T"));
  assert.equal(rig.stored(item.id)?.state, STATE.HANDLED);
  session.key(sitting(LONGER));
  assert.equal(rig.stored(item.id)?.state, STATE.HANDLED);
  session.key(sitting(LONGER + " Then stretch."));
  const next = committedItem(session.commit(sitting(LONGER + " Then stretch."), STAY));
  assert.equal(next.rev, 2);
  assert.equal(next.state, STATE.READY);
  assert.equal(next.reply?.status, "handled");
});

test("an edit opened with a full storage is saved by the first key that finds room", () => {
  const rig = editRig();
  rig.fill();
  const session = newEdit(rig);
  assert.equal(session.key(sitting("Warm up for f")), "refused");
  rig.free();
  assert.equal(session.key(sitting(LONGER)), "saved");
  assert.equal(rig.stored(session.id)?.after, LONGER);
  assert.deepEqual(rig.records.waiting(), []);
});

test("an edit whose page moved on goes on being saved, for the page it was made on", () => {
  const rig = editRig();
  const session = newEdit(rig);
  rig.moveTo("/next");
  assert.equal(session.key(sitting(LONGER)), "saved");
  assert.equal(rig.stored(session.id)?.after, LONGER);
  const item = committedItem(session.commit(sitting(LONGER), STAY));
  assert.equal(item.page_path, "/plan");
  assert.equal(rig.stored(session.id)?.state, STATE.READY);
});

test("an ending that cannot be saved keeps the edit open and its words as a draft", () => {
  const rig = editRig();
  const session = newEdit(rig);
  rig.fill();
  session.key(sitting(LONGER));
  assert.deepEqual(session.commit(sitting(LONGER), STAY), { kind: "refused" });
  const waiting = rig.records.current(session.id);
  assert.equal(waiting?.state, STATE.DRAFT);
  assert.equal(waiting.after, LONGER);
  rig.free();
  rig.records.retry();
  assert.equal(rig.stored(session.id)?.state, STATE.DRAFT, "nothing half finished reaches the agent");
  const item = committedItem(session.commit(sitting(LONGER + " Then stretch."), STAY));
  assert.equal(item.rev, 1);
  assert.equal(item.after, LONGER + " Then stretch.");
});

test("a refused ending of a sent edit does not use up its next revision", () => {
  const rig = editRig();
  const session = reopen(rig, committed(rig).id, sitting(LONGER));
  rig.fill();
  assert.deepEqual(session.commit(sitting("One."), STAY), { kind: "refused" });
  rig.free();
  assert.equal(committedItem(session.commit(sitting("Two."), STAY)).rev, 2);
  assert.deepEqual(posts(rig).at(-1), ["ready", 2, { immediate: "ready" }]);
});

test("an ending that cannot wait leaves the committed words to be tried again", () => {
  const rig = editRig();
  const session = newEdit(rig);
  clear(rig);
  rig.fill();
  assert.deepEqual(session.commit(sitting(LONGER), LEAVE), { kind: "refused" });
  assert.deepEqual(rig.records.waiting(), [session.id]);
  rig.free();
  rig.records.retry();
  assert.equal(rig.stored(session.id)?.state, STATE.READY);
  assert.deepEqual(rig.told.map((each) => each.event), ["committed"]);
});

test("an untouched edit whose draft cannot be removed still ends", () => {
  const rig = editRig();
  const session = newEdit(rig);
  rig.fill();
  assert.deepEqual(session.commit(sitting(WORDS), STAY), { kind: "unchanged" });
});

test("a sent edit put back to the page's words with a full storage stays open", () => {
  const rig = editRig();
  const session = reopen(rig, committed(rig).id, sitting(LONGER));
  session.key(sitting("W"));
  rig.fill();
  assert.deepEqual(session.commit(sitting(WORDS), STAY), { kind: "refused" });
  assert.equal(rig.records.current(session.id)?.after, WORDS);
  assert.deepEqual(session.commit(sitting(WORDS), LEAVE), { kind: "refused" });
  rig.free();
  rig.records.retry();
  assert.equal(rig.stored(session.id)?.state, STATE.READY);
});

test("an unfinished word is stored and does not take a sent edit back", () => {
  const rig = editRig();
  const session = reopen(rig, committed(rig).id, sitting(LONGER));
  assert.equal(session.keyWhileComposing(sitting(LONGER + " nihon")), "saved");
  assert.equal(rig.stored(session.id)?.after, LONGER + " nihon");
  assert.equal(rig.stored(session.id)?.state, STATE.READY);
  assert.deepEqual(rig.log, []);
  session.key(sitting(LONGER + " 日本"));
  assert.deepEqual(posts(rig), [["draft", 1, { existing: true, withdrawnFromReady: true }]]);
});

test("an unfinished word given up is taken out again by the commit", () => {
  const rig = editRig();
  const session = reopen(rig, committed(rig).id, sitting(LONGER));
  session.keyWhileComposing(sitting(LONGER + " nihon"));
  session.commit(sitting(LONGER), STAY);
  assert.equal(rig.stored(session.id)?.after, LONGER);
  assert.equal(rig.stored(session.id)?.state, STATE.READY);
});

test("an edit that lost all its new blocks stops saying it has any", () => {
  const rig = editRig();
  const session = newEdit(rig);
  session.key(sitting(LONGER, { blocks: [{ tag: "p", html: "Then stop." }] }));
  assert.ok(hasRunFields(rig.stored(session.id)));
  session.key(sitting(LONGER));
  assert.deepEqual(rig.stored(session.id)?.new_blocks, []);
  const item = committedItem(session.commit(sitting(LONGER), STAY));
  assert.equal(hasRunFields(item), false);
  assert.deepEqual(item.new_blocks, []);
});

test("a listener that ends the edit from inside a key commits what the key wrote", () => {
  const rig = editRig();
  const session = newEdit(rig);
  let outcome: CommitOutcome | null = null;
  rig.records.onChange((item, event) => {
    if (event === "typed") outcome = session.commit(sitting(item.after ?? ""), STAY);
  });
  clear(rig);
  session.key(sitting(LONGER));
  assert.ok(outcome);
  assert.equal(rig.stored(session.id)?.state, STATE.READY);
  assert.deepEqual(posts(rig), [["draft", 1, undefined], ["ready", 1, { immediate: "ready" }]]);
});
