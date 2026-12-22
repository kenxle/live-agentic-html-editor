/*
 * read-when: Changing the note that asks the agent for a style, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { isWaiting, noteWords } from "../../../../../src/browser/review-layer/rail/style-request.ts";
import type { DocumentStyleId } from "../../../../../src/browser/review-layer/rail/installed-styles.ts";
import { KIND, STATE } from "../../../../../src/contract/record.ts";
import type { Item } from "../../../../../src/contract/record.ts";
import { isStyleId } from "../../../../../src/contract/style-rules.ts";
import { createFixtures } from "../../../../support/data/record-fixtures.ts";
import { folded } from "../../../domain/support/items.ts";

const fixtures = createFixtures({ seed: "style" });

function styleId(value: string): DocumentStyleId {
  if (!isStyleId(value)) throw new Error("not a style id: " + value);
  return value;
}

const note = (words: string | null): Item => fixtures.note({ note: words });

test("the note's words are exactly the architecture's sentence", () => {
  assert.equal(noteWords("sample", "Sample"), "Use the Sample style for this page (lahe-style: sample).");
  assert.equal(noteWords("international", "anything"), "Use the International Style for this page (lahe-style: international).");
  assert.equal(noteWords("../x", "X"), null);
  assert.equal(noteWords("folio", "Bad: name"), null);
});

test("each wording's marker is read for exactly that id", () => {
  const cases: [string, string, boolean][] = [
    ["Use the Sample style for this page (lahe-style: sample).", "sample", true],
    ["lahe-style:sample-dark", "sample-dark", true],
    ["lahe-style:sample-dark", "sample", false],
    ["no marker here", "sample", false],
    ["lahe-style: Bad", "bad", false]
  ];
  for (const [words, id, waiting] of cases) assert.equal(isWaiting([note(words)], styleId(id)), waiting, words);
});

test("waiting is a ready, unanswered note; a reply, a rewording, a delete, a draft and a comment are not", () => {
  const asked = note(noteWords("sample", "Sample"));
  const sample = styleId("sample");
  assert.equal(isWaiting([asked], sample), true);
  assert.equal(isWaiting([asked], styleId("folio")), false);
  assert.equal(isWaiting([{ ...asked, reply: folded() }], sample), false);
  assert.equal(isWaiting([{ ...asked, reply: folded({ status: "question" }) }], sample), false);
  assert.equal(isWaiting([{ ...asked, note: "Actually never mind" }], sample), false);
  assert.equal(isWaiting([], sample), false);
  assert.equal(isWaiting([{ ...asked, state: STATE.DRAFT }], sample), false);
  assert.equal(isWaiting([{ ...asked, kind: KIND.COMMENT }], sample), false);
});
