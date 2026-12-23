/*
 * read-when: Changing which words of a split block count as the page's own, or when these tests fail.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { foldWords, isOnlyMovedWords, movedOffAnchor, movedOnSplit } from "../../../../../src/browser/review-layer/editing/moved-words.ts";

test("words are compared with their white space folded and zero width characters gone", () => {
  assert.equal(foldWords("  Easy \n\t days\u00a0easy\u200b, hard "), "Easy days easy, hard");
  assert.equal(foldWords(" \n\u200b"), "");
});

test("a tail split off the anchor is the page's only when its words were there before the edit", () => {
  assert.equal(movedOffAnchor("Easy days\neasy, hard days hard.", " hard  days hard."), "hard days hard.");
  assert.equal(movedOffAnchor("Easy days easy.", "typed just now"), null);
  assert.equal(movedOffAnchor("Easy days easy.", " "), null);
  assert.equal(movedOffAnchor(null, "Easy"), null);
});

test("a moved block split again gives each half its own words", () => {
  assert.deepEqual(movedOnSplit("hard days hard.", "hard days", "hard."), { head: "hard days", tail: "hard." });
  assert.deepEqual(movedOnSplit("hard days hard.", "", "hard days hard."), { head: null, tail: "hard days hard." });
});

test("a moved block the reviewer typed into hands its words on, and a new block has none", () => {
  assert.deepEqual(movedOnSplit("hard days hard.", "hard long days", "hard."), { head: "hard days hard.", tail: "hard days hard." });
  assert.deepEqual(movedOnSplit(null, "one", "two"), { head: null, tail: null });
});

test("one typed word makes the whole block new", () => {
  assert.equal(isOnlyMovedWords("hard  days hard. ", "hard days hard."), true);
  assert.equal(isOnlyMovedWords("hard days very hard.", "hard days hard."), false);
  assert.equal(isOnlyMovedWords("", null), false);
});
