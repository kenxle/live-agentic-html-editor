/*
 * read-when: Changing how the comment pieces are put together, or when these tests fail.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { createComments } from "../../../../../src/browser/review-layer/review/comments.ts";
import type { Comments } from "../../../../../src/browser/review-layer/review/comments.ts";
import { createStore } from "../../../../../src/browser/review-layer/storage/store.ts";
import type { Store } from "../../../../../src/browser/review-layer/storage/store.ts";
import { KIND, STATE } from "../../../../../src/contract/record.ts";
import { fakeStorage } from "../support/fake-storage.ts";
import { PAGE, REVIEW, quotaError } from "./words-fixtures.ts";

interface Rig {
  readonly comments: Comments;
  readonly store: Store;
  readonly full: { now: boolean };
  readonly left: () => number;
}

function rig(): Rig {
  const backing = fakeStorage();
  const full = { now: false };
  const realSet = backing.setItem.bind(backing);
  backing.setItem = (key, value) => {
    if (full.now) throw quotaError();
    realSet(key, value);
  };
  const store = createStore({ backing });
  let left = 0;
  const comments = createComments({
    store,
    reviewId: REVIEW,
    document: null,
    page: PAGE,
    onLeave: () => {
      left += 1;
    }
  });
  return { comments, store, full, left: () => left };
}

export function domTypesFit(doc: Document, store: Store): Comments {
  return createComments({ store, reviewId: REVIEW, document: doc });
}

test("with no document a box still saves every word, and nothing is drawn or bound", () => {
  const { comments, store } = rig();
  const box = comments.openBox({ quote: "Warm up." });
  assert.equal(box.node, null);
  box.type("say why");
  assert.equal(store.readItem(REVIEW, box.id)?.note, "say why");
  assert.equal(store.readItem(REVIEW, box.id)?.context.quote, "Warm up.");
  assert.deepEqual(comments.bind(), { bound: false, listeners: 0 });
  assert.equal(comments.selectionPopover().visible, false);
  assert.equal(comments.enterPickMode().active, false);
});

test("closing a box tells the host the reviewer left it", () => {
  const { comments, left } = rig();
  const box = comments.openBox({ quote: "q" });
  box.type("half a thought");
  assert.equal(left(), 0);
  box.close();
  assert.equal(left(), 1);
});

test("a box whose words cannot be saved stays through close, and closeAll takes every box down", () => {
  const { comments, full } = rig();
  const first = comments.openBox({ quote: "a" });
  const second = comments.openBox({ quote: "b" });
  first.type("one");
  full.now = true;
  first.type("one more");
  second.type("two");
  assert.equal(first.close(), null);
  assert.equal(comments.boxFor(first.id), first);
  comments.closeAll();
  assert.equal(comments.openBoxes().length, 0);
  assert.deepEqual(
    comments.busyBoxes().map((box) => box.id).sort(),
    [first.id, second.id].sort(),
    "the refused words still stop a reload"
  );
  assert.deepEqual(comments.outstanding().map((item) => item.note).sort(), ["one more", "two"]);
});

test("an empty box nobody is in is not busy", () => {
  const { comments } = rig();
  comments.openBox({ quote: "q" });
  assert.deepEqual(comments.busyBoxes(), []);
});

test("the keep request is one ready note with the exact words, for this page, and no box", () => {
  const { comments, store } = rig();
  const heard: [string, string][] = [];
  comments.onChange((item, event) => heard.push([item.id, event]));
  const words = "Use the Sample style for this page (lahe-style: sample).";
  const item = comments.mintReadyNote(words);
  assert.ok(item);
  assert.equal(item.kind, KIND.NOTE);
  assert.equal(item.state, STATE.READY);
  assert.equal(item.note, words);
  assert.equal(item.page_path, "/clients");
  assert.deepEqual(store.read(REVIEW).map((each) => each.id), [item.id]);
  assert.deepEqual(heard, [[item.id, "ready"]]);
  assert.equal(comments.openBoxes().length, 0);
  assert.throws(() => comments.mintReadyNote("  "), /words are required/);
});

test("deleting an open box takes it down first, and it does not come back", () => {
  const { comments, store } = rig();
  const box = comments.openBox({ quote: "q" });
  box.type("half");
  assert.equal(comments.remove(box.id), true);
  assert.equal(store.readItem(REVIEW, box.id), null);
  assert.equal(comments.openBoxes().length, 0);
});
