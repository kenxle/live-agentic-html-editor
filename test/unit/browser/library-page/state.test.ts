/*
 * read-when: Changing src/browser/library-page/state.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DRAW_STEP,
  afterList,
  beginEdit,
  cancelEdit,
  forgetDraft,
  initialState,
  isOpening,
  nameToSend,
  shouldPoll,
  targetKey,
  withCardMore,
  withCopied,
  withDialog,
  withDraft,
  withExpanded,
  withFetch,
  withMenu,
  withMoreDrawn,
  withNote,
  withPagesOpen,
  withPanel,
  withProject,
  withQuery,
  withShowMissing
} from "../../../../src/browser/library-page/state.ts";
import type { PageState, RenameTarget } from "../../../../src/browser/library-page/state.ts";
import { NO_ANSWER, refusal } from "./support/answers.ts";
import { NOW, freshList, okState, view } from "./support/list.ts";

const REVIEW: RenameTarget = { kind: "review", review: "r1" };
const SESSION: RenameTarget = { kind: "session", session: "s1", card: "s1:earlier" };

test("a 401 says Lahe restarted and stops polling", () => {
  const state = withFetch(okState(), refusal(401, "PROTO_UNAUTHORIZED"));
  assert.deepEqual(view(freshList(), state).banner, { tone: "error", text: "Lahe restarted, reload this page.", reload: true });
  assert.equal(shouldPoll(state), false);
  assert.equal(shouldPoll(okState()), true);
});

test("no answer from the helper gives the not-running banner, and polling goes on", () => {
  const state = withFetch(okState(), NO_ANSWER);
  assert.equal(view(freshList(), state).banner?.text, "Lahe is not running. Ask an agent to open the lahe library.");
  assert.equal(shouldPoll(state), true);
});

test("a recovered helper clears the not-running banner", () => {
  assert.equal(view(freshList(), withFetch(withFetch(okState(), NO_ANSWER), { ok: true })).banner, null);
});

test("a list refused for another reason shows the helper's own words, and polling goes on", () => {
  const state = withFetch(okState(), refusal(500, "PROTO_X", "The list could not be built.", "Check the helper log."));
  assert.equal(view(freshList(), state).banner?.text, "The Library couldn't load the list: The list could not be built. Check the helper log.");
  assert.equal(shouldPoll(state), true);
  assert.equal(view(freshList(), withFetch(okState(), refusal(500, null, null, null))).banner?.text, "The Library couldn't load the list: Something went wrong.");
});

test("a function that changes nothing returns the same state", () => {
  const state = withMenu(withPagesOpen(withCardMore(withExpanded(okState(), "a", true), "a", true), "r1", true), "r1");
  const same: readonly PageState[] = [
    withFetch(state, { ok: true }),
    afterList(state, 4),
    withQuery(state, ""),
    withProject(state, ""),
    withShowMissing(state, false),
    withExpanded(state, "a", true),
    withCardMore(state, "a", true),
    withCardMore(state, "b", false),
    withPagesOpen(state, "r1", true),
    withMenu(state, "r1"),
    withPanel(state, null),
    withCopied(state, "r1", true),
    withDialog(state, null),
    cancelEdit(state)
  ];
  same.forEach((next, i) => {
    assert.equal(next, state, "case " + String(i));
  });
  const panel = withPanel(state, "r1");
  assert.equal(withPanel(panel, "r1"), panel);
  assert.equal(withCopied(panel, "r2", true), panel);
  const editing = beginEdit(state, REVIEW);
  assert.equal(beginEdit(editing, REVIEW), editing);
  const typed = withDraft(editing, REVIEW, "x");
  assert.equal(withDraft(typed, REVIEW, "x"), typed);
  const dialog = withDialog(state, "r1", "launch");
  assert.equal(withDialog(dialog, "r1", "launch"), dialog);
});

test("the search and the project start the drawing again from the top", () => {
  const far = withMoreDrawn(withMoreDrawn(okState()));
  assert.equal(far.shown, DRAW_STEP * 3);
  assert.equal(withQuery(far, "a").shown, DRAW_STEP);
  assert.equal(withProject(far, "a").shown, DRAW_STEP);
  assert.equal(withShowMissing(far, true).shown, DRAW_STEP * 3);
});

test("closing a card during a search lasts until the query changes, and leaves the other choice alone", () => {
  const searching = withQuery(withExpanded(okState(), "a", true), "x");
  const closed = withExpanded(searching, "a", false);
  assert.equal(closed.searchFolds.get("a"), false);
  assert.equal(closed.folds.get("a"), true);
  assert.equal(withQuery(closed, "xy").searchFolds.size, 0);
  assert.equal(withQuery(closed, "").folds.get("a"), true);
});

test("initial state", () => {
  const state = initialState();
  assert.equal(state.list.kind, "loading");
  assert.equal(state.shown, 60);
});

test("a note is kept with the time it was written", () => {
  const state = withNote(okState(), "r1", { text: "t", tone: "info" }, NOW);
  assert.deepEqual(state.notes.get("r1"), { text: "t", tone: "info", at: NOW, requestId: null, waitsFor: null, untilAnswered: false });
  assert.equal(isOpening(state, "r1"), false);
});

test("one field is open at a time, typing is kept, and cancelling forgets it", () => {
  const editing = beginEdit(beginEdit(okState(), REVIEW), SESSION);
  assert.deepEqual(editing.renaming, SESSION);
  const typed = withDraft(editing, SESSION, "New");
  assert.equal(typed.drafts.get(targetKey(SESSION)), "New");
  const cancelled = cancelEdit(typed);
  assert.equal(cancelled.renaming, null);
  assert.equal(cancelled.drafts.has(targetKey(SESSION)), false);
  assert.notEqual(targetKey(REVIEW), targetKey({ kind: "session", session: "r1", card: "r1" }));
  assert.equal(targetKey(SESSION), targetKey({ kind: "session", session: "s1", card: "s1" }), "one session, one typed name");
});

test("what a field sends", () => {
  assert.equal(nameToSend("  ", "Now", "Original"), null);
  assert.equal(nameToSend(" Now ", "Now", "Original"), null);
  assert.equal(nameToSend("Original", "Now", "Original"), "");
  assert.equal(nameToSend(" New ", "Now", "Original"), "New");
});

test("forgetting one field's typing leaves the field that is open alone", () => {
  const typed = withDraft(beginEdit(okState(), REVIEW), REVIEW, "");
  const other = beginEdit(typed, SESSION);
  const next = forgetDraft(other, REVIEW);
  assert.equal(next.drafts.has(targetKey(REVIEW)), false);
  assert.deepEqual(next.renaming, SESSION);
  assert.equal(forgetDraft(next, REVIEW), next);
});
