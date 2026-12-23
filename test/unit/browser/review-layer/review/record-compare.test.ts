/*
 * read-when: A test of which of the four answers replay gives fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import type { Item } from "../../../../../src/contract/record.ts";
import { acceptPageText } from "../../../../../src/domain/accepted-page-texts.ts";
import { bumpRev } from "../../../../../src/domain/item-revisions.ts";
import { BRANCH, compare, formattingLost, missingEmphasis } from "../../../../../src/browser/review-layer/review/record-compare.ts";
import type { Branch } from "../../../../../src/browser/review-layer/review/record-compare.ts";
import { createFixtures } from "../../../../support/data/record-fixtures.ts";

const fixtures = createFixtures({ seed: "record-compare" });

function edit(before: string, after: string): Item {
  return { ...fixtures.edit(), before, after, before_html: null, after_html: null, after_history: [] };
}

function branchOf(item: Item, text: string, following: readonly string[] | null = null): Branch {
  return compare(item, { text, following }).branch;
}

test("a delete: gone is applied, its before or an accepted text is written again, anything else is a conflict", () => {
  const item: Item = { ...fixtures.deletion(), before: "Take this out." };
  assert.equal(compare(item, null).branch, BRANCH.ALREADY_APPLIED);
  assert.equal(branchOf(item, "Take this out."), BRANCH.REAPPLY);
  assert.equal(branchOf(item, "Take that out."), BRANCH.CONTENT_CHANGED);
  acceptPageText(item, "Take that out.");
  assert.equal(branchOf(item, "Take that out."), BRANCH.REAPPLY);
});

test("only a delete can be asked about a block that is gone", () => {
  assert.throws(() => compare(edit("a", "b"), null), TypeError);
});

test("the after, the before, an earlier after, an accepted text and anything else", () => {
  const first = edit("The old line.", "The first wording.");
  first.after_history = [{ rev: 1, after: "The first wording.", after_html: null, at: first.created_at }];
  const item = bumpRev(first, { after: "The second wording." });
  assert.equal(branchOf(item, "The second wording."), BRANCH.ALREADY_APPLIED);
  assert.equal(branchOf(item, "The old line."), BRANCH.REAPPLY);
  assert.deepEqual(compare(item, { text: "The first wording." }), { branch: BRANCH.EARLIER_REVISION, earlierAfter: "The first wording." });
  assert.equal(branchOf(item, "The agent's line."), BRANCH.CONTENT_CHANGED);
  acceptPageText(item, "The agent's line.");
  assert.equal(branchOf(item, "The agent's line."), BRANCH.REAPPLY);
});

test("an earlier wording is asked before an accepted one", () => {
  const first = edit("The old line.", "The first wording.");
  first.after_history = [{ rev: 1, after: "The first wording.", after_html: null, at: first.created_at }];
  const item = bumpRev(first, { after: "The second wording." });
  acceptPageText(item, "The first wording.");
  assert.equal(branchOf(item, "The first wording."), BRANCH.EARLIER_REVISION);
});

const ITALIC = "The trainer writes the plan <em>each</em> week.";

function italicEdit(): Item {
  return {
    ...edit("The trainer writes the plan every week.", "The trainer writes the plan each week."),
    before_html: "The trainer writes the plan every week.",
    after_html: ITALIC
  };
}

test("the words are there and the emphasis is not: written again", () => {
  const item = italicEdit();
  const text = "The trainer writes the plan each week.";
  assert.equal(compare(item, { text, html: text }).branch, BRANCH.REAPPLY);
  assert.equal(compare(item, { text, html: ITALIC }).branch, BRANCH.ALREADY_APPLIED);
  assert.equal(compare(item, { text }).branch, BRANCH.ALREADY_APPLIED, "no markup to read, nothing to say about it");
});

test("lost formatting: what is compared, and what is not", () => {
  const item = italicEdit();
  assert.equal(formattingLost(item, 'The trainer <a href="https://example.com">writes</a> the plan\n  <i>each</i> week.'), false);
  assert.equal(formattingLost(item, "The trainer writes the plan each week."), true);
  const reworded = { ...item, after: "The trainer writes a different plan." };
  assert.equal(formattingLost(reworded, "The trainer writes a different plan."), false, "its markup no longer says its words");
});

test("emphasis the page adds is not missing, and a not-bold run is missing while the page has the bold", () => {
  assert.equal(missingEmphasis("plain words", "plain <strong>words</strong>"), false);
  assert.equal(missingEmphasis("<strong>two words</strong>", "<strong>some two words here</strong>"), false);
  assert.equal(missingEmphasis("come back <not-bold>too fast</not-bold>", "come back <strong>too fast</strong>"), true);
  assert.equal(missingEmphasis("come back <not-italic>too fast</not-italic>", "come back too fast"), false);
});

test("a format change compares markup: a change that keeps the words is still a change", () => {
  const item: Item = {
    ...fixtures.formatOnly(),
    before: "This part matters.",
    after: "This part matters.",
    before_html: "This part matters.",
    after_html: "This part <strong>matters</strong>.",
    after_history: []
  };
  assert.equal(branchOf(item, "This part matters."), BRANCH.REAPPLY);
  assert.equal(branchOf(item, "This part <b>matters</b>."), BRANCH.ALREADY_APPLIED);
  assert.equal(branchOf(item, "<em>This part</em> matters."), BRANCH.CONTENT_CHANGED);
});

test("split: paragraphs over the block and the next ones are already applied", () => {
  const item = edit("(open, your words go here)", "First paragraph.\n\nSecond paragraph.");
  assert.equal(branchOf(item, "First paragraph.", ["Second paragraph."]), BRANCH.ALREADY_APPLIED);
});

test("split: a line break the page made a block of its own is already applied", () => {
  assert.equal(branchOf(edit("Old line.", "First line.\nSecond line."), "First line.", ["Second line."]), BRANCH.ALREADY_APPLIED);
});

test("split: a line break the page ran into one line, or made a paragraph, is already applied", () => {
  const item = edit("Old line.", "First line.\nSecond line.");
  assert.equal(branchOf(item, "First line. Second line."), BRANCH.ALREADY_APPLIED);
  assert.equal(branchOf(item, "First line.\n\nSecond line."), BRANCH.ALREADY_APPLIED);
});

test("split: three pieces over three blocks, or two with a break in one, and what follows is the page's own", () => {
  const item = edit("Old.", "One.\n\nTwo.\n\nThree.");
  assert.equal(branchOf(item, "One.", ["Two.", "Three."]), BRANCH.ALREADY_APPLIED);
  assert.equal(branchOf(item, "One.", ["Two.\nThree."]), BRANCH.ALREADY_APPLIED);
  assert.equal(branchOf(item, "One.", ["Two.", "Three.", "The page's next paragraph."]), BRANCH.ALREADY_APPLIED);
});

test("split: a next block that differs, is missing or is empty is a conflict", () => {
  const item = edit("Old.", "One.\n\nTwo.\n\nThree.");
  assert.equal(branchOf(item, "One.", ["Two, as the agent wrote it.", "Three."]), BRANCH.CONTENT_CHANGED);
  assert.equal(branchOf(item, "One.", ["Two."]), BRANCH.CONTENT_CHANGED);
  assert.equal(branchOf(item, "One.", []), BRANCH.CONTENT_CHANGED);
  assert.equal(branchOf(item, "One.", ["", "Two.", "Three."]), BRANCH.CONTENT_CHANGED);
});

test("split: the first piece has to be this block", () => {
  const item = edit("Old.", "One.\n\nTwo.\n\nThree.");
  assert.equal(branchOf(item, "Two.", ["Three."]), BRANCH.CONTENT_CHANGED);
  assert.equal(branchOf(item, "Something else.", ["One.", "Two.", "Three."]), BRANCH.CONTENT_CHANGED);
});

test("split: asked before the before, so a paragraph that did not change does not write the rest again", () => {
  const item = edit("One.", "One.\n\nTwo.\n\nThree.");
  assert.equal(branchOf(item, "One.", ["Two.", "Three."]), BRANCH.ALREADY_APPLIED);
  assert.equal(branchOf(item, "One.", ["The page's next paragraph."]), BRANCH.REAPPLY);
});

test("a before whose breaks the page ran together is still the before, and never the other way round", () => {
  assert.equal(branchOf(edit("One.\n\nTwo.", "One, rewritten."), "One. Two."), BRANCH.REAPPLY);
  assert.equal(branchOf(edit("One. Two.", "One, rewritten."), "One.\n\nTwo."), BRANCH.CONTENT_CHANGED);
});

test("breaks decide nothing when the before and the after differ only in breaks", () => {
  assert.equal(branchOf(edit("One. Two.", "One.\nTwo."), "One. Two."), BRANCH.REAPPLY);
  assert.equal(branchOf(edit("One.\n\nTwo.", "One.\nTwo."), "One. Two."), BRANCH.CONTENT_CHANGED);
});

test("typography: a curled quote and a longer dash in a split are read past", () => {
  const drawn = ["The builder\u2019s day is not over \u2014 it starts."];
  for (const typed of ["The builder's day is not over - it starts.", "The builder's day is not over -- it starts."]) {
    assert.equal(branchOf(edit("First paragraph.", "First paragraph.\n\n" + typed), "First paragraph.", drawn), BRANCH.ALREADY_APPLIED);
  }
});

test("typography: one block is compared strictly", () => {
  const item = edit("The builder's day - old.", "The builder's day - new.");
  assert.equal(branchOf(item, "The builder\u2019s day \u2014 new."), BRANCH.CONTENT_CHANGED);
});

test("typography: an edit that changes only quotes and dashes is never read as applied", () => {
  const item = edit("He said 'go'.\n\nShe said 'stay'.", "He said \u2018go\u2019.\n\nShe said \u2018stay\u2019.");
  assert.equal(branchOf(item, "He said 'go'.", ["She said 'stay'."]), BRANCH.CONTENT_CHANGED);
});
