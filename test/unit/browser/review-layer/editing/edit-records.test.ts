/*
 * read-when: Changing how an edit is saved, queued, told or removed, or when these tests fail.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { draftEdit } from "../../../../../src/browser/review-layer/editing/edit-record.ts";
import { STATE } from "../../../../../src/contract/record.ts";
import type { FoldedReply, Item } from "../../../../../src/contract/record.ts";
import { editRig, opened, sitting } from "./edit-rig.ts";
import type { EditRig } from "./edit-rig.ts";

function typed(item: Item, words: string): Item {
  return draftEdit(item, sitting(words), "plain");
}

function openIn(rig: EditRig): Item {
  const item = opened();
  assert.equal(rig.records.open(item), "saved");
  rig.log.length = 0;
  rig.posted.length = 0;
  return item;
}

function options(rig: EditRig): unknown[] {
  return rig.posted.map((each) => ("options" in each ? each.options : "delete"));
}

const HANDLED: FoldedReply = { status: "handled", agent: "claude", reason: null, text: null, files: [], at: null };

test("an edit is stored and queued the moment it opens, and nobody is told", () => {
  const rig = editRig();
  const item = opened();
  assert.equal(rig.records.open(item), "saved");
  assert.deepEqual(rig.stored(item.id), item);
  assert.deepEqual(rig.log, ["queued null"]);
  assert.deepEqual(options(rig), [undefined]);
});

test("a change is stored, then queued, then told", () => {
  const rig = editRig();
  const item = openIn(rig);
  let atQueue: string | null | undefined = "";
  rig.records.onChange(() => {
    atQueue = rig.stored(item.id)?.after;
  });
  assert.equal(rig.records.save(typed(item, "Ten."), "typed", { existing: true }), "saved");
  assert.deepEqual(rig.log, ["queued Ten.", "told typed"]);
  assert.equal(atQueue, "Ten.");
  assert.deepEqual(options(rig), [{ existing: true }]);
});

test("a listener that commits from inside a key leaves the committed record last in the queue", () => {
  const rig = editRig();
  const item = openIn(rig);
  let done = false;
  rig.records.onChange((heard, event) => {
    if (done || event !== "typed") return;
    done = true;
    rig.records.save({ ...heard, state: STATE.READY }, "committed", { immediate: "ready" });
  });
  rig.records.save(typed(item, "Ten."), "typed");
  const last = rig.posted.at(-1);
  assert.ok(last && "item" in last);
  assert.equal(last.item.state, STATE.READY);
  assert.equal(rig.stored(item.id)?.state, STATE.READY);
});

test("a refused save raises the failure, queues nothing, tells nobody and keeps the words", () => {
  const rig = editRig();
  const item = openIn(rig);
  rig.fill();
  assert.equal(rig.records.save(typed(item, "Fifteen."), "typed"), "refused");
  assert.deepEqual(rig.log, []);
  assert.deepEqual(rig.failures.map((failure) => failure.code), ["STORAGE_QUOTA"]);
  assert.equal(rig.stored(item.id)?.after, null);
  assert.equal(rig.records.current(item.id)?.after, "Fifteen.");
  assert.equal(rig.records.all()[0]?.after, "Fifteen.");
  assert.deepEqual(rig.records.waiting(), [item.id]);
});

test("any other error is thrown", () => {
  const rig = editRig();
  const item = openIn(rig);
  rig.records.onChange(() => {
    throw new Error("a listener is broken");
  });
  assert.throws(() => rig.records.save(typed(item, "Ten."), "typed"), /a listener is broken/);
});

test("a full storage in one listener does not keep the next from hearing", () => {
  const rig = editRig();
  const item = openIn(rig);
  const heard: string[] = [];
  rig.records.onChange(() => {
    rig.fill();
    rig.store.writeFollowupDraft("review-edits", "x", "y");
  });
  const off = rig.records.onChange((changed, event) => {
    heard.push(event + " " + String(changed.after));
  });
  rig.records.save(typed(item, "Ten."), "typed");
  assert.deepEqual(heard, ["typed Ten."]);
  off();
  rig.free();
  rig.records.save(typed(item, "Eleven."), "typed");
  assert.equal(heard.length, 1);
});

test("the next save that lands takes the refused words of another edit with it, with their options", () => {
  const rig = editRig();
  const one = openIn(rig);
  const other = openIn(rig);
  rig.fill();
  rig.records.save({ ...typed(one, "Fifteen."), state: STATE.READY }, "committed", { immediate: "ready" });
  rig.free();
  rig.records.save(typed(other, "Other."), "typed");
  assert.deepEqual(rig.records.waiting(), []);
  assert.equal(rig.stored(one.id)?.after, "Fifteen.");
  assert.deepEqual(rig.log, ["queued Other.", "told typed", "queued Fifteen.", "told committed"]);
  assert.deepEqual(options(rig), [undefined, { immediate: "ready" }]);
});

test("a save of the same edit replaces its refused words", () => {
  const rig = editRig();
  const item = openIn(rig);
  rig.fill();
  rig.records.save(typed(item, "Fift"), "typed");
  rig.free();
  rig.records.save(typed(item, "Fifteen."), "typed");
  assert.deepEqual(rig.records.waiting(), []);
  assert.deepEqual(rig.log, ["queued Fifteen.", "told typed"]);
});

test("a key that took the edit back from the agent is still said once storage takes it", () => {
  const rig = editRig();
  const item = openIn(rig);
  rig.fill();
  rig.records.save(typed(item, "F"), "typed", { existing: true, withdrawnFromReady: true });
  rig.free();
  rig.records.save(typed(item, "Fi"), "typed", { existing: true });
  rig.records.save(typed(item, "Fif"), "typed", { existing: true });
  assert.deepEqual(options(rig), [{ existing: true, withdrawnFromReady: true }, { existing: true }]);
});

test("retry stores what waits, and an edit refused at its opening is still told to nobody", () => {
  const rig = editRig();
  const item = opened();
  rig.fill();
  assert.equal(rig.records.open(item), "refused");
  assert.equal(rig.records.current(item.id)?.id, item.id);
  assert.equal(rig.records.all().length, 1);
  rig.records.retry();
  assert.deepEqual(rig.records.waiting(), [item.id]);
  rig.free();
  rig.records.retry();
  assert.deepEqual(rig.records.waiting(), []);
  assert.deepEqual(rig.log, ["queued null"]);
});

test("an answer that arrived meanwhile stays on the record the words are laid over", () => {
  const rig = editRig();
  const item = openIn(rig);
  const ready = { ...typed(item, "Ten."), state: STATE.READY };
  rig.records.save(ready, "committed");
  rig.fill();
  rig.records.save(typed({ ...ready, state: STATE.DRAFT }, "Fifteen."), "typed");
  rig.free();
  rig.store.write("review-edits", { ...ready, state: STATE.HANDLED, reply: HANDLED });
  const now = rig.records.current(item.id);
  assert.equal(now?.after, "Fifteen.");
  assert.equal(now.state, STATE.HANDLED);
  assert.equal(now.reply?.status, "handled");
  rig.records.retry();
  assert.equal(rig.stored(item.id)?.state, STATE.HANDLED);
  assert.equal(rig.stored(item.id)?.after, "Fifteen.");
});

test("a save that must land or leave no trace does just that", () => {
  const rig = editRig();
  const item = opened();
  rig.fill();
  assert.equal(rig.records.saveNow(item, "deleted", { immediate: "ready" }), "refused");
  assert.deepEqual(rig.records.waiting(), []);
  assert.equal(rig.records.current(item.id), null);
  assert.equal(rig.failures.length, 1);
  rig.free();
  assert.equal(rig.records.saveNow(item, "deleted", { immediate: "ready" }), "saved");
  assert.deepEqual(rig.log, ["queued null", "told deleted"]);
});

test("an unfinished word is stored, and nobody hears of it", () => {
  const rig = editRig();
  const item = openIn(rig);
  assert.equal(rig.records.keep(typed(item, "Ten nihon")), "saved");
  assert.equal(rig.stored(item.id)?.after, "Ten nihon");
  assert.deepEqual(rig.log, []);
  rig.fill();
  assert.equal(rig.records.keep(typed(item, "Ten nihong")), "refused");
  assert.equal(rig.records.current(item.id)?.after, "Ten nihong");
  rig.free();
  rig.records.retry();
  assert.deepEqual(rig.log, []);
  assert.equal(rig.stored(item.id)?.after, "Ten nihong");
});

test("a dropped edit leaves storage, then the helper, then is told", () => {
  const rig = editRig();
  const item = openIn(rig);
  assert.equal(rig.records.drop(item, "undone"), "saved");
  assert.equal(rig.stored(item.id), null);
  assert.deepEqual(rig.log, ["queued a delete", "told undone"]);
});

test("an edit that cannot be removed is as it was", () => {
  const rig = editRig();
  const item = openIn(rig);
  rig.fill();
  assert.equal(rig.records.drop(item, "undone"), "refused");
  assert.deepEqual(rig.stored(item.id), item);
  assert.deepEqual(rig.log, []);
  assert.equal(rig.failures.length, 1);
});

test("an edit that only waits can be dropped", () => {
  const rig = editRig();
  const item = opened();
  rig.fill();
  rig.records.open(item);
  rig.free();
  assert.equal(rig.records.drop(item, "discarded"), "saved");
  assert.equal(rig.records.current(item.id), null);
  assert.deepEqual(rig.records.waiting(), []);
});
