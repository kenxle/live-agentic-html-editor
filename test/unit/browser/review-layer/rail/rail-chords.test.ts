/*
 * read-when: A chord that hides, shows or opens the rail does nothing or takes the page's key.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { chordAct } from "../../../../../src/browser/review-layer/rail/rail-chords.ts";
import type { ChordAct } from "../../../../../src/browser/review-layer/rail/rail-chords.ts";

const chord = (key: string, code = "") => ({ key, code, metaKey: true, ctrlKey: false, shiftKey: true });
const PRESENT = chord("x");
const RAIL = chord("!", "Digit1");
const COMMENT = chord("c");
const EDIT = chord("e");
const PLAIN = { key: "a", code: "KeyA", metaKey: false, ctrlKey: false, shiftKey: false };

const WRITING = { isReadOnly: false, isPresenting: false };
const REFUSED = { isReadOnly: true, isPresenting: false };
const PRESENTING = { isReadOnly: false, isPresenting: true };
const BOTH = { isReadOnly: true, isPresenting: true };

function acts(facts: typeof WRITING): readonly ChordAct[] {
  return [PRESENT, RAIL, COMMENT, EDIT, PLAIN].map((event) => chordAct(event, facts).act);
}

test("the chord that hides and shows the review works in every state", () => {
  for (const facts of [WRITING, REFUSED, PRESENTING, BOTH]) {
    assert.deepEqual(chordAct(PRESENT, facts), { act: "present", preventDefault: true, needsRail: true }, JSON.stringify(facts));
  }
});

test("while presenting it is the only key that is taken", () => {
  assert.deepEqual(acts(PRESENTING), ["present", "the page's", "the page's", "the page's", "the page's"]);
  assert.deepEqual(acts(BOTH), ["present", "the page's", "the page's", "the page's", "the page's"]);
  assert.equal(chordAct(RAIL, PRESENTING).preventDefault, false);
});

test("a read-only window answers a comment or edit chord, and still opens and closes the rail", () => {
  assert.deepEqual(acts(REFUSED), ["present", "toggle rail", "nudge", "nudge", "the page's"]);
  assert.equal(chordAct(COMMENT, REFUSED).preventDefault, true);
});

test("in a window that may write, comment and edit chords are left to their own handlers", () => {
  assert.deepEqual(acts(WRITING), ["present", "toggle rail", "the page's", "the page's", "the page's"]);
  assert.equal(chordAct(COMMENT, WRITING).preventDefault, false);
});

test("every chord that shows something of Lahe's needs the rail on the page, and no other key does", () => {
  const needs = (facts: typeof WRITING): readonly boolean[] =>
    [PRESENT, RAIL, COMMENT, EDIT, PLAIN].map((event) => chordAct(event, facts).needsRail);
  assert.deepEqual(needs(WRITING), [true, true, true, true, false]);
  assert.deepEqual(needs(REFUSED), [true, true, true, true, false]);
  assert.deepEqual(needs(PRESENTING), [true, false, false, false, false]);
});
