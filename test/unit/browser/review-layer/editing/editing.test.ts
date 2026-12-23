/*
 * read-when: Changing what the editor answers with no edit open or no page, or when this test fails.
 */

import assert from "node:assert/strict";
import test from "node:test";

import { createEditing } from "../../../../../src/browser/review-layer/editing/editing.ts";
import type { Editing } from "../../../../../src/browser/review-layer/editing/editing-types.ts";
import { committedEdit, draftEdit } from "../../../../../src/browser/review-layer/editing/edit-record.ts";
import { createStore } from "../../../../../src/browser/review-layer/storage/store.ts";
import type { Store } from "../../../../../src/browser/review-layer/storage/store.ts";
import type { Item } from "../../../../../src/contract/record.ts";
import { fakeStorage } from "../support/fake-storage.ts";
import { REVIEW, opened, sitting } from "./edit-rig.ts";

function editor(store: Store = createStore({ backing: fakeStorage() })): Editing {
  return createEditing({ document: null, reviewId: REVIEW, store });
}

function left(words: string): Item {
  return draftEdit(opened(), sitting(words), "plain");
}

test("committing nothing, with nothing open, does nothing", () => {
  const surface = editor();
  assert.equal(surface.isEditing(), false);
  assert.equal(surface.commit(), null);
  assert.equal(surface.state().open, false);
});

test("with no page there is nothing to open, listen to or draw, and undo says why", () => {
  const store = createStore({ backing: fakeStorage() });
  const surface = editor(store);
  assert.deepEqual(surface.bind(), { bound: false, listeners: 0 });
  assert.equal(surface.editBlock(null), null);
  assert.equal(surface.barInfo(), null);
  const committed = committedEdit(opened(), sitting("Warm up slowly."), "plain", false);
  assert.ok(committed);
  store.write(REVIEW, committed);
  const undone = surface.undo(committed.id);
  assert.equal(undone.reverted, false);
  assert.match(undone.reason ?? "", /not on the page/);
});

test("a listener that throws stops neither the other listeners nor the next edit's recovery", (t) => {
  const store = createStore({ backing: fakeStorage() });
  store.write(REVIEW, left("Warm up slowly."));
  store.write(REVIEW, left("Warm up twice."));
  const surface = editor(store);
  const later: (() => void)[] = [];
  t.mock.method(globalThis, "queueMicrotask", (run: () => void) => {
    later.push(run);
  });
  const heard: string[] = [];
  surface.onChange(() => {
    throw new Error("a card that cannot be drawn");
  });
  surface.onChange((item, event) => {
    heard.push(event + " " + String(item.after));
  });
  assert.equal(surface.recoverWithdrawn().length, 2);
  assert.deepEqual(heard, ["committed Warm up slowly.", "committed Warm up twice."]);
  assert.deepEqual(store.read(REVIEW).map((item) => item.state), ["ready", "ready"]);
  assert.equal(later.length, 2, "and each error is still thrown, a moment later");
});

test("words that storage refuses are named until it takes them", () => {
  const storage = fakeStorage();
  const store = createStore({ backing: storage });
  const item = left("Warm up slowly.");
  store.write(REVIEW, item);
  const surface = editor(store);
  assert.deepEqual(surface.waiting(), []);
  storage.refuse = "";
  surface.recoverWithdrawn();
  assert.deepEqual(surface.waiting(), [item.id]);
  assert.equal(surface.isEditing(), false, "no edit is open, so only waiting() can say it");
  storage.refuse = null;
  surface.bind();
  assert.deepEqual(surface.waiting(), []);
  assert.equal(store.readItem(REVIEW, item.id)?.state, "ready");
});
