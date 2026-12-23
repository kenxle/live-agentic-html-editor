/*
 * read-when: A test of an edit of several paragraphs, cut into pieces, fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import type { Item } from "../../../../../src/contract/record.ts";
import {
  FOLD_MEMO_MAX,
  blocksSpell,
  foldedWords,
  pieceMarkup,
  piecesOf,
  splitPieces
} from "../../../../../src/browser/review-layer/review/split-pieces.ts";
import { createFixtures } from "../../../../support/data/record-fixtures.ts";

const fixtures = createFixtures({ seed: "split-pieces" });

function edit(after: string, afterHtml: string | null = null): Item {
  return { ...fixtures.edit(), after, after_html: afterHtml };
}

test("only an edit with a break and more than one line of words has pieces", () => {
  assert.deepEqual(splitPieces(edit("One.\n\n  \nTwo.")), ["One.", "Two."]);
  assert.equal(splitPieces(edit("One. Two.")), null);
  assert.equal(splitPieces(edit("One.\n\n")), null);
  assert.equal(splitPieces({ ...fixtures.formatOnly(), after: "One.\nTwo." }), null);
  assert.equal(splitPieces({ ...fixtures.deletion(), after: null }), null);
});

test("a block may hold several pieces, never part of one", () => {
  const pieces = ["one", "two", "three"];
  assert.equal(blocksSpell(["one\ntwo", "three", "more"], pieces, false), true);
  assert.equal(blocksSpell(["one\ntwo", "three\nmore"], pieces, false), false);
  assert.equal(blocksSpell(["one", "two thr", "ee"], pieces, false), false);
  assert.equal(blocksSpell(["one", "two"], pieces, false), false);
});

test("the folded words are the same after the memory is full", () => {
  for (let i = 0; i <= FOLD_MEMO_MAX; i += 1) assert.equal(foldedWords("it\u2019s " + String(i)), "it's " + String(i));
  assert.equal(foldedWords("it\u2019s 0"), "it's 0");
});

const FIRST = 'First <strong>bold</strong> <a href="https://example.com/x">link</a> &amp; more.';
const AFTER = "First bold link & more.\n\nSecond.";

test("a piece keeps its markup when the markup cuts into the same paragraphs", () => {
  for (const html of [FIRST + "<p>Second.</p>", "<p>" + FIRST + "</p><p>Second.</p>", FIRST + "<br><br>Second."]) {
    assert.equal(pieceMarkup(edit(AFTER, html), piecesOf(AFTER), 0), FIRST);
  }
});

test("a piece has no markup when the cut is not clean, or gives a block", () => {
  for (const html of [
    "<strong>" + FIRST + "<p>Second.</p></strong>",
    FIRST.replace("First", "Earlier") + "<p>Second.</p>",
    FIRST,
    "<ul><li>" + FIRST + "</li></ul><p>Second.</p>"
  ]) {
    assert.equal(pieceMarkup(edit(AFTER, html), piecesOf(AFTER), 0), null, html);
  }
  assert.equal(pieceMarkup(edit(AFTER), piecesOf(AFTER), 0), null);
});
