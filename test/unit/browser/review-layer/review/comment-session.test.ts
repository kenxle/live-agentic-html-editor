/*
 * read-when: Changing how one stretch of typing is saved, reworded or sent, or when these tests fail.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { createCommentSession } from "../../../../../src/browser/review-layer/review/comment-session.ts";
import type { CommentSession } from "../../../../../src/browser/review-layer/review/comment-session.ts";
import { STATE, emptyContext, emptyRegion, emptySlideContext } from "../../../../../src/contract/record.ts";
import type { Item } from "../../../../../src/contract/record.ts";
import { PAGE, REVIEW, rig } from "./words-fixtures.ts";
import type { Rig } from "./words-fixtures.ts";

function opened(records: Rig["records"]): { session: CommentSession; id: string; item: Item } {
  const item = records.mint({ region: emptyRegion(), context: { ...emptyContext(), quote: "q" }, element: null }, PAGE);
  records.save(item, "opened");
  return { session: createCommentSession({ item, records, slide: null }), id: item.id, item };
}

function again(rigged: Rig, id: string): CommentSession {
  const item = rigged.records.current(id);
  assert.ok(item);
  return createCommentSession({ item, records: rigged.records, slide: null });
}

test("every key is saved at once and moves no revision", () => {
  const rigged = rig();
  const { session, id } = opened(rigged.records);
  session.type("this says the opp");
  assert.equal(rigged.stored(id)?.note, "this says the opp");
  session.type("this says the opposite");
  assert.equal(rigged.stored(id)?.note, "this says the opposite");
  assert.equal(rigged.stored(id)?.rev, 1);
  assert.equal(session.item().note, "this says the opposite");
});

test("a draft this page made is first sent at revision 1", () => {
  const rigged = rig();
  const { session, id } = opened(rigged.records);
  session.type("say this instead");
  assert.equal(session.send()?.state, STATE.READY);
  assert.equal(rigged.stored(id)?.rev, 1);
  assert.equal(rigged.told.at(-1)?.event, "ready");
});

test("a draft left by a reload is sent at a new revision", () => {
  const rigged = rig();
  const { session, id, item } = opened(rigged.records);
  session.type("new words");
  const reloaded = createCommentSession({
    item: { ...item, note: "new words" },
    records: { ...rigged.records, revisionUnsent: () => false },
    slide: null
  });
  reloaded.send();
  assert.equal(rigged.stored(id)?.rev, 2);
  assert.equal(rigged.stored(id)?.state, STATE.READY);
});

test("one rewording is one revision, ended by send or by settling", () => {
  const rigged = rig();
  const { session, id } = opened(rigged.records);
  session.type("say this instead");
  session.send();
  const reword = again(rigged, id);
  reword.type("no, say ");
  reword.type("no, say this instead");
  assert.equal(rigged.stored(id)?.rev, 1);
  reword.send();
  assert.equal(rigged.stored(id)?.rev, 2);
  reword.settle();
  assert.equal(rigged.stored(id)?.rev, 2);

  const closed = again(rigged, id);
  closed.type("third wording");
  closed.settle();
  assert.equal(rigged.stored(id)?.rev, 3);
  assert.equal(rigged.stored(id)?.state, STATE.DRAFT);
});

test("a rewording left unsent and then sent from its card is still one revision", () => {
  const rigged = rig();
  const { session, id } = opened(rigged.records);
  session.type("say this instead");
  session.send();
  const reword = again(rigged, id);
  reword.type("no, say this instead");
  reword.settle();
  assert.equal(rigged.stored(id)?.rev, 2);
  assert.equal(rigged.stored(id)?.state, STATE.DRAFT);

  const card = again(rigged, id);
  assert.equal(card.send()?.state, STATE.READY);
  assert.equal(rigged.stored(id)?.rev, 2);

  const third = again(rigged, id);
  third.type("third wording");
  third.settle();
  again(rigged, id).send();
  assert.equal(rigged.stored(id)?.rev, 3);
});

test("rewording a sent comment takes it back once, and typing the words back returns it", () => {
  const rigged = rig();
  const { session, id } = opened(rigged.records);
  session.type("say this instead");
  session.send();
  const reword = again(rigged, id);
  reword.type("no, say this instead");
  assert.equal(rigged.stored(id)?.state, STATE.DRAFT);
  assert.deepEqual(rigged.told.at(-1)?.note, { withdrawnFromReady: true });
  reword.type("no, say this instead!");
  assert.equal(rigged.told.at(-1)?.note, undefined);
  reword.type("say this instead");
  assert.equal(rigged.stored(id)?.state, STATE.READY);
  reword.settle();
  assert.equal(rigged.stored(id)?.rev, 1);
});

test("a record the agent answered keeps its state while it is typed in", () => {
  const rigged = rig();
  const { item, id } = opened(rigged.records);
  rigged.store.write(REVIEW, { ...item, note: "n", state: STATE.HANDLED });
  again(rigged, id).type("more");
  assert.equal(rigged.stored(id)?.state, STATE.HANDLED);
});

test("an answer folded in while typing is kept", () => {
  const rigged = rig();
  const { session, id } = opened(rigged.records);
  session.type("words");
  const stored = rigged.stored(id);
  assert.ok(stored);
  rigged.store.write(REVIEW, { ...stored, note: "words", handled_not_on_page: true });
  session.type("words and more");
  assert.equal(rigged.stored(id)?.handled_not_on_page, true);
});

test("blank words are not sent", () => {
  const rigged = rig();
  const { session, id } = opened(rigged.records);
  session.type("  ");
  assert.equal(session.send(), null);
  assert.equal(rigged.stored(id)?.state, STATE.DRAFT);
});

test("a refused key keeps the words, and Send sends what was typed", () => {
  const rigged = rig();
  const { session, id } = opened(rigged.records);
  session.type("abc");
  rigged.fill();
  assert.equal(session.type("abc def").note, "abc def");
  assert.equal(session.send(), null);
  assert.equal(session.settle(), null);
  assert.equal(rigged.stored(id)?.note, "abc");
  rigged.free();
  assert.equal(session.send()?.note, "abc def");
  assert.equal(rigged.stored(id)?.note, "abc def");
  assert.equal(rigged.stored(id)?.state, STATE.READY);
});

test("a refused rewording moves nothing, so the next send moves the revision once", () => {
  const rigged = rig();
  const { session, id } = opened(rigged.records);
  session.type("first");
  session.send();
  const reword = again(rigged, id);
  reword.type("second");
  rigged.fill();
  assert.equal(reword.send(), null);
  rigged.free();
  reword.send();
  assert.equal(rigged.stored(id)?.rev, 2);
  assert.equal(rigged.stored(id)?.note, "second");
});

test("leaving a sent comment with new words sends them", () => {
  const rigged = rig();
  const { session, id } = opened(rigged.records);
  session.type("first");
  session.send();
  const reword = again(rigged, id);
  reword.type("second");
  reword.leave();
  assert.equal(rigged.stored(id)?.state, STATE.READY);
  assert.equal(rigged.stored(id)?.rev, 2);
});

test("leaving an untouched sent comment writes nothing", () => {
  const rigged = rig();
  const { session, id } = opened(rigged.records);
  session.type("first");
  session.send();
  const reword = again(rigged, id);
  const before = rigged.told.length;
  rigged.backing.reset();
  reword.leave();
  assert.equal(rigged.told.length, before);
  assert.deepEqual(rigged.backing.writes, []);
});

test("leaving a cleared sent comment does not send it", () => {
  const rigged = rig();
  const { session, id } = opened(rigged.records);
  session.type("first");
  session.send();
  const reword = again(rigged, id);
  reword.type("");
  reword.leave();
  assert.equal(rigged.stored(id)?.state, STATE.DRAFT);
  assert.equal(rigged.stored(id)?.rev, 2);
});

test("leaving a comment that was never sent does not send it", () => {
  const rigged = rig();
  const { session, id } = opened(rigged.records);
  session.type("half a thought");
  session.leave();
  assert.equal(rigged.stored(id)?.state, STATE.DRAFT);
  assert.equal(rigged.stored(id)?.rev, 1);
});

test("a note's slide is read at its first visible character and kept", () => {
  const rigged = rig();
  const note = rigged.records.mintNote(PAGE);
  let reads = 0;
  const session = createCommentSession({
    item: note,
    records: rigged.records,
    slide: () => {
      reads += 1;
      return { ...emptySlideContext(), id: "slide-" + String(reads) };
    }
  });
  session.type(" ");
  assert.equal(reads, 0);
  session.type("a");
  session.type("ab");
  assert.equal(reads, 1);
  assert.equal(rigged.stored(note.id)?.context.slide?.id, "slide-1");
});
