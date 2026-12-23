/*
 * read-when: A test of how replay reads an edit that added blocks fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import type { Item } from "../../../../../src/contract/record.ts";
import { bumpRev, priorAfters } from "../../../../../src/domain/item-revisions.ts";
import {
  anchorUntouched,
  laterRun,
  laterRunsAmong,
  runAnchorView,
  runBlocksWritable,
  runConflictLine,
  runTagHint,
  showsEarlierRevision
} from "../../../../../src/browser/review-layer/review/run-view.ts";
import { createFixtures } from "../../../../support/data/record-fixtures.ts";

function named(name: string): Item {
  const found = createFixtures({ seed: "run-view" }).runFixtures().find((fixture) => fixture.name === name);
  assert.ok(found, name);
  return found.item;
}

test("the anchor view reads the anchor's own after, never the whole sitting", () => {
  const view = runAnchorView(named("worked example"));
  assert.deepEqual([view.before, view.after, view.after_html], ["What changed", "What changed", "What changed"]);
});

test("the anchor view's history gives each revision's anchor, so an earlier sitting never matches", () => {
  const view = runAnchorView(named("with an earlier run in history"));
  assert.deepEqual(view.after_history.map((entry) => entry.after), ["What changed", "What changed"]);
  assert.deepEqual(priorAfters(view, "after"), []);
});

test("a trimmed history entry with no anchor markup gives no earlier after", () => {
  const item = named("worked example");
  item.after_history = [{ rev: 0, after: "What changed\n\nold sitting", after_html: null, at: item.created_at }, ...item.after_history];
  assert.equal(runAnchorView(item).after_history[0]?.after, null);
});

test("a take-back's anchor view has the before with the removed blocks cut off", () => {
  const view = runAnchorView(named("take-back"));
  assert.deepEqual([view.before_html, view.before, view.after_html], ["What changed", "What changed", "What changed"]);
});

test("the view never changes the record", () => {
  const item = named("worked example");
  const copy = structuredClone(item);
  runAnchorView(item);
  assert.deepEqual(item, copy);
});

test("an anchor is untouched only when no revision changed its words, its markup or its tag", () => {
  const item = named("worked example");
  assert.equal(anchorUntouched(item, runAnchorView(item)), true);
  const reworded = bumpRev(item, { anchor_after_html: "What changed today", after_html: "What changed today" });
  assert.equal(anchorUntouched(reworded, runAnchorView(reworded)), false);
  const back = bumpRev(reworded, { anchor_after_html: item.anchor_after_html ?? null, after_html: item.after_html });
  assert.equal(anchorUntouched(back, runAnchorView(back)), false, "it was changed and changed back");
  assert.equal(anchorUntouched({ ...item, anchor_tag_after: "h2" }, runAnchorView(item)), false);
});

test("one block Lahe does not write refuses the whole record", () => {
  const item = named("worked example");
  assert.equal(runBlocksWritable(item), true);
  assert.equal(runBlocksWritable({ ...item, new_blocks: [{ tag: "script", html: "x" }] }), false);
  assert.equal(runBlocksWritable({ ...item, new_blocks: [{ tag: "p", html: '<img src="x">' }] }), false);
  assert.equal(runBlocksWritable({ ...item, anchor_tag_after: "table" }), false);
});

test("a take-back is found by the tag of the edit it undoes", () => {
  const tagged = { ...named("worked example"), anchor_tag_after: "h2" };
  const undo = { ...named("take-back"), anchor_tag_after: "p" };
  assert.equal(runTagHint(undo, tagged), "h2");
  assert.equal(runTagHint(undo, null), "p");
  assert.equal(runTagHint(named("worked example"), null), null);
});

test("a block an earlier revision left on the page is told by its exact punctuation", () => {
  const first: Item = { ...named("worked example"), new_blocks: [{ tag: "p", html: "A well--known fact" }] };
  first.after_history = [{ rev: first.rev, after: "x", after_html: null, at: first.created_at, new_blocks: first.new_blocks ?? [] }];
  const item: Item = { ...first, rev: first.rev + 1, new_blocks: [{ tag: "p", html: "A well-known fact" }] };
  assert.equal(showsEarlierRevision(item, 0, "A well--known <em>fact</em>"), true);
  assert.equal(showsEarlierRevision(item, 0, "A well-known fact"), false);
  assert.equal(showsEarlierRevision(item, 0, "Another fact"), false);
});

test("the later owner of a block is the same whether the whole list is asked or the one lookup of the pass", () => {
  const run: Item = { ...named("worked example"), id: "run", created_at: "2026-09-30T01:00:00.000Z" };
  const later = (id: string, before: string, after: string): Item => ({
    ...createFixtures({ seed: id }).edit(),
    id,
    before,
    after,
    before_html: null,
    after_html: after,
    created_at: "2026-09-30T02:00:00.000Z"
  });
  const words = run.new_blocks?.map((block) => block.html) ?? [];
  const items = [run, later("a", words[1] ?? "", "first owner"), later("b", words[1] ?? "", "second owner"), later("c", "elsewhere", "x")];
  assert.deepEqual(laterRunsAmong(items)(run), laterRun(run, items));
  assert.equal(laterRunsAmong(items)(run).handed[1]?.id, "a");
  assert.equal(laterRunsAmong(items)(run).item.new_blocks?.[1]?.html, "first owner");
  assert.equal(laterRunsAmong([run])(run).item, run, "nothing taken over: the record itself");
});

test("the card's line counts the blocks, names the anchor and says where they are", () => {
  assert.equal(
    runConflictLine(named("worked example"), false),
    "Your 3 new blocks after this paragraph are waiting on this choice. Either answer keeps them."
  );
  assert.equal(
    runConflictLine(named("special characters"), false),
    "Your 1 new block after this paragraph is waiting on this choice. Either answer keeps it."
  );
  assert.equal(
    runConflictLine(named("worked example"), true),
    "Your 3 new blocks are on the page after this paragraph. Either answer keeps them."
  );
  assert.equal(
    runConflictLine(named("special characters"), true),
    "Your 1 new block is on the page after this paragraph. Either answer keeps it."
  );
});
