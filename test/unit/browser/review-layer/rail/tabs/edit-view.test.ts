/*
 * read-when: A test of what an edit's card says fails.
 * not-for: How the card is judged on screen; see test/browser/edits_tab.spec.js.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { KIND } from "../../../../../../src/contract/record.ts";
import { editView, focusPair, structuralSummary, wholePair } from "../../../../../../src/browser/review-layer/rail/tabs/edit-view.ts";
import { createFixtures } from "../../../../../support/data/record-fixtures.ts";

const fixtures = createFixtures({ seed: "3d-rows" });

test("an edit row is a before and an after", () => {
  const item = fixtures.edit();
  const pair = wholePair(item);
  assert.equal(pair.before, item.before);
  assert.equal(pair.after, item.after);
  assert.notEqual(pair.before, pair.after);
  assert.equal(editView(item).pair?.emptyAfter, false);
});

test("a delete row reads as a deletion, not as an edit into nothing (R27)", () => {
  const item = fixtures.deletion();
  const view = editView(item);
  assert.equal(wholePair(item).before, item.before);
  assert.equal(wholePair(item).after, "Deleted");
  assert.equal(view.pair?.after, "Deleted");
  assert.equal(view.pair.emptyAfter, true);
  assert.equal(view.kind, KIND.DELETE);
});

test("a formatting-only row shows the words once and names what changed (R31)", () => {
  const view = editView(fixtures.formatOnly());
  assert.equal(view.pair?.before, view.pair?.after);
  assert.match(view.structure, /added <strong>/);
});

test("the structural summary reads the structural view, so a wrapper the comparison ignores is not named", () => {
  assert.equal(structuralSummary("<p>Warm up for ten minutes.</p>", "<div><p>Warm up for ten minutes.</p></div>"), "the markup changed");
  assert.equal(
    structuralSummary("<p>Warm up <em>slowly</em>.</p>", "<p>Warm up <strong>slowly</strong>.</p>"),
    "added <strong>, removed <em>"
  );
  assert.equal(
    structuralSummary("<p>One <strong>a</strong> and <strong>b</strong>.</p>", "<p>One a and b.</p>"),
    "removed <strong> x2"
  );
});

test("taking a format off is said in words, because the reviewer never typed the tag", () => {
  assert.equal(structuralSummary("Runners come back too fast.", "Runners come back <not-bold>too fast</not-bold>."), "took the bold off");
  assert.equal(structuralSummary("Runners come back <not-bold>too fast</not-bold>.", "Runners come back too fast."), "put the bold back");
  assert.equal(
    structuralSummary("Warm up <em>slowly</em>.", "Warm up <not-italic>slowly</not-italic>."),
    "removed <em>, took the italic off"
  );
});

test("focusPair: a change at the end of a long paragraph shows the change, not the opening", () => {
  const before =
    "The two people to reach before lunch are Devon, who has missed two easy runs in a row, and Priya, who asked a real question and got a thumbs up instead of an answer.";
  const got = focusPair(before, before + " Call Devon first.");
  assert.equal(got.after.endsWith("instead of an answer. Call Devon first."), true);
  assert.equal(got.before.startsWith("..."), true, "the shared opening is cut, and says so");
  assert.notEqual(got.before, got.after);
});

test("focusPair: short text is left whole, and a change in the middle keeps both ends trimmed", () => {
  assert.deepEqual(focusPair("Short one.", "Short two."), { before: "Short one.", after: "Short two." });
  const long = (word: string): string =>
    "A long opening sentence that keeps on going for a while before the word " +
    word +
    " appears and then the sentence carries on for many more words after it until the end.";
  const got = focusPair(long("cat"), long("dog"));
  assert.match(got.before, /^\.\.\. .*cat.* \.\.\.$/);
  assert.match(got.after, /^\.\.\. .*dog.* \.\.\.$/);
});

test("an edit says its change sentence and its cut pair", () => {
  const item = { ...fixtures.edit(), change: "Changed a word." };
  const view = editView(item);
  assert.equal(view.said, "Changed a word.");
  assert.equal(view.run, null);
  assert.equal(view.structure, "");
});

test("a run leads with its two lines and shows the pair only when the anchor itself changed", () => {
  const run = fixtures.runFixtures().find((entry) => entry.name === "worked example");
  assert.ok(run);
  const view = editView(run.item);
  assert.ok(view.run);
  assert.equal(view.said, "", "the change sentence is written for the agent");
  assert.equal(view.structure, "");
  const untouched = editView({ ...run.item, anchor_after_html: run.item.before_html });
  assert.equal(untouched.pair, null);
  const changed = editView({ ...run.item, before_html: "<p>old words</p>", anchor_after_html: "<p>new words</p>" });
  assert.deepEqual(changed.pair, { before: "old words", after: "new words", emptyAfter: false });
});
