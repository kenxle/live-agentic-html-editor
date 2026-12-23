/*
 * read-when: Changing src/server/store/page-verdict.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { KIND, STATE, TOOL_ROUND, isRevert } from "../../../../src/contract/record.ts";
import type { Item } from "../../../../src/contract/record.ts";
import { newItem } from "../../../../src/domain/item-revisions.ts";
import { isUnansweredReady } from "../../../../src/domain/item-status.ts";
import { applyReply } from "../../../../src/domain/lifecycle.ts";
import { PAGE_CHECK_STAMP_NOTE, pageCheckReopenOf } from "../../../../src/domain/page-check.ts";
import { revertOf } from "../../../../src/domain/revert.ts";
import { toolRoundOf } from "../../../../src/domain/tool-round.ts";
import { render } from "../../../../src/server/rendering/markdown.ts";
import { readPage } from "../../../../src/server/store/page-reading.ts";
import { checkable, verdictFor } from "../../../../src/server/store/page-verdict.ts";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-verdict-"));
after(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

let pages = 0;

interface Review {
  readonly before: string;
  source: string;
}

function markdownReview(body: string): Review {
  return { before: body, source: body };
}

function editSource(review: Review, body: string): void {
  review.source = body;
}

function page(source: string): string {
  pages += 1;
  const file = path.join(root, "guide" + String(pages) + ".md");
  fs.writeFileSync(file, source);
  return render(file);
}

function verdict(html: string, item: Item, nothingWritten: boolean): boolean | null {
  return verdictFor([readPage(html)], item, nothingWritten);
}

let itemCounter = 0;
function anEdit(overrides: Partial<Parameters<typeof newItem>[0]> = {}): Item {
  itemCounter += 1;
  return newItem({
    id: "itm_edit_" + String(itemCounter),
    kind: KIND.EDIT,
    state: STATE.READY,
    change: "say it in the reviewer's words",
    before: "The first paragraph.",
    after: "The reviewer's own sentence.",
    page_origin: "http://127.0.0.1:4321",
    page_path: "/guide.html",
    ...overrides
  });
}

function foldHandled(review: Review, item: Item): Item {
  const shows = checkable(item) ? verdict(page(review.source), item, review.source === review.before) : null;
  const decision = applyReply(item, { rev: item.rev, status: "handled", ...(shows === false ? { page_shows_change: false } : {}) });
  assert.ok(decision.accepted);
  return { ...item, state: decision.state, handled_not_on_page: "not_on_page" in decision };
}

function foldAllHandled(review: Review, items: readonly Item[]): Item[] {
  return items.map((item) => foldHandled(review, item));
}

function at(items: readonly Item[], index: number): Item {
  const found = items[index];
  assert.ok(found);
  return found;
}

const BODY = "# Guide\n\n## One\n\nThe first paragraph.\n";

test("a handled edit whose words are on the page retires", () => {
  const setup = markdownReview(BODY);
  editSource(setup, "# Guide\n\n## One\n\nThe reviewer's own sentence.\n");
  const folded = foldHandled(setup, anEdit());
  assert.equal(folded.state, STATE.HANDLED);
  assert.equal(folded.handled_not_on_page, false);
  assert.ok(!isUnansweredReady(folded), "it is off the drain list");
});

test("a handled edit the page does not show stays open, and says why", () => {
  const folded = foldHandled(markdownReview(BODY), anEdit());
  assert.equal(folded.state, STATE.READY, "it did not retire");
  assert.equal(folded.handled_not_on_page, true);
  assert.ok(isUnansweredReady(folded), "the next drain lists it again");
});

test("a typography-only difference counts as the change having arrived", () => {
  const setup = markdownReview(BODY);
  const item = anEdit({ after: "The reviewer\u2019s own sentence \u2014 all of it." });
  editSource(setup, "# Guide\n\n## One\n\nThe reviewer's own sentence - all of it.\n");
  assert.equal(foldHandled(setup, item).state, STATE.HANDLED);
});

test("a comment is not checked against the page", () => {
  const item = newItem({
    id: "itm_comment_1",
    kind: KIND.COMMENT,
    state: STATE.READY,
    note: "this whole section reads cold",
    page_origin: "http://127.0.0.1:4321",
    page_path: "/guide.html"
  });
  const folded = foldHandled(markdownReview(BODY), item);
  assert.equal(folded.state, STATE.HANDLED, "a comment retires on the agent's word");
  assert.equal(folded.handled_not_on_page, false);
});

test("a revert is never checked: it asks for text to be taken OUT", () => {
  const setup = markdownReview("# Guide\n\n## One\n\nThe reviewer's own sentence.\n");
  const handled = anEdit({ state: STATE.HANDLED });
  const taken = revertOf(handled, {});
  assert.ok(isRevert(taken), "the fixture really is a take-back");
  assert.equal(checkable(taken), false);

  const folded = foldHandled(setup, taken);
  assert.equal(folded.state, STATE.HANDLED, "the agent's answer ends it");
  assert.equal(folded.handled_not_on_page, false);
});

test("a page-check reopen is never checked: two checks arguing means the item never closes", () => {
  const setup = markdownReview("# Guide\n\n## One\n\nThe first paragraph.\n");
  const handled = anEdit({ id: "itm_tool_round", state: STATE.HANDLED });
  handled.reply = {
    status: "handled",
    agent: "claude",
    at: "2026-09-23T12:00:00.000Z",
    reason: null,
    text: null,
    files: [],
    user_needs_to_see_reply: false
  };
  const reopened = pageCheckReopenOf(
    handled,
    PAGE_CHECK_STAMP_NOTE,
    "2026-09-23T12:01:00.000Z",
    TOOL_ROUND.PAGE_CHECK_STAMP
  );
  reopened.reply = null;
  assert.ok(toolRoundOf(reopened), "the fixture really is a tool round");
  assert.equal(checkable(reopened), false);

  const folded = foldHandled(setup, reopened);
  assert.equal(folded.state, STATE.HANDLED, "the agent's next handled reply ends it");
  assert.equal(folded.handled_not_on_page, false);
});

test("an empty after is never checked: there is nothing to look for", () => {
  assert.equal(checkable(anEdit({ after: "" })), false);
  assert.equal(checkable(anEdit({ after: "   \n  " })), false);
  assert.equal(checkable(anEdit({ after: null })), false);
});

test("a delete is never checked; a format-only record is, by its bold and italic (free writing, R14)", () => {
  const deleted = newItem({
    id: "itm_deleted",
    kind: KIND.DELETE,
    state: STATE.READY,
    before: "The first paragraph.",
    after: "",
    page_origin: "http://127.0.0.1:4321",
    page_path: "/guide.html"
  });
  assert.equal(checkable(deleted), false);

  const formatOnly = newItem({
    id: "itm_format_only",
    kind: KIND.FORMAT_ONLY,
    state: STATE.READY,
    before: "The first paragraph.",
    after: "The first paragraph.",
    after_html: "<strong>The first paragraph.</strong>",
    page_origin: "http://127.0.0.1:4321",
    page_path: "/guide.html"
  });
  assert.equal(checkable(formatOnly), true);
});

test("an ordinary edit IS checked, so the exemptions above are exemptions", () => {
  assert.equal(checkable(anEdit()), true);
});

test("cannot tell is treated as told: no page read never holds an item open", () => {
  assert.equal(verdictFor([], anEdit(), true), null);
});

test("only an explicit false changes what the lifecycle does", () => {
  const item = anEdit();
  const base = { rev: 1, status: "handled" };
  assert.equal(applyReply(item, base).state, STATE.HANDLED);
  assert.equal(applyReply(item, { ...base, page_shows_change: true }).state, STATE.HANDLED);
  const held = applyReply(item, { ...base, page_shows_change: false });
  assert.equal(held.accepted, true, "the agent's words are still folded");
  assert.equal(held.state, STATE.READY);
  assert.ok("not_on_page" in held);
});

test("an agent that rewrote the page in its own words is not second-guessed", () => {
  const setup = markdownReview(BODY);
  editSource(setup, "# Guide\n\n## One\n\nA sentence of the agent's own.\n");
  const folded = foldHandled(setup, anEdit());
  assert.equal(folded.state, STATE.HANDLED);
  assert.equal(folded.handled_not_on_page, false);
});

const FIVE: readonly [string, string, string, string, string] = [
  "The first point is short.",
  "The second point is vague.",
  "The third point is enough.",
  "The fourth point is long.",
  "The fifth point is late."
];

function fiveParagraphs(lines: readonly string[]): string {
  return "# Guide\n\n## One\n\n" + lines.join("\n\n") + "\n";
}

function fiveEdits(): Item[] {
  return FIVE.map(function (line, i) {
    return anEdit({
      id: "itm_five_" + String(i + 1),
      before: line,
      after: line.replace(/is \w+\.$/, "is now what the reviewer typed, number " + String(i + 1) + ".")
    });
  });
}

function assertHeldOpen(folded: Item, label: string): void {
  assert.equal(folded.state, STATE.READY, label + " did not retire");
  assert.equal(folded.handled_not_on_page, true, label + " says why");
}

function assertRetired(folded: Item, label: string): void {
  assert.equal(folded.state, STATE.HANDLED, label + " retired");
  assert.equal(folded.handled_not_on_page, false, label + " carries no finding");
}

test("five edits, one fixed, five handled replies: the four untouched stay open and the fixed one retires", () => {
  const setup = markdownReview(fiveParagraphs(FIVE));
  const items = fiveEdits();
  const fixed = FIVE.slice();
  fixed[2] = at(items, 2).after ?? "";
  editSource(setup, fiveParagraphs(fixed));

  const folded = foldAllHandled(setup, items);
  assertRetired(at(folded, 2), "the fixed third edit");
  [0, 1, 3, 4].forEach((i) => {
    assertHeldOpen(at(folded, i), "untouched edit " + String(i + 1));
    assert.ok(isUnansweredReady(at(folded, i)), "edit " + String(i + 1) + " is back on the drain list");
  });
});

test("an agent that rewords the passage in its own words retires, even with other edits held", () => {
  const setup = markdownReview(fiveParagraphs(FIVE));
  const items = fiveEdits();
  const reworded = FIVE.slice();
  reworded[2] = "The third point is plenty.";
  editSource(setup, fiveParagraphs(reworded));

  const folded = foldAllHandled(setup, items);
  assertRetired(at(folded, 2), "the reworded third edit");
  assertHeldOpen(at(folded, 0), "the untouched first edit");
});

test("an agent that kept the reviewer's old sentence and added its own is not held: the passage is whole blocks, not a substring", () => {
  const setup = markdownReview(fiveParagraphs(FIVE));
  const item = anEdit({ before: FIVE[2], after: "The third point is enough, and it is ready." });
  const expanded = FIVE.slice();
  expanded[2] = "The third point is enough. The agent says it is ready now.";
  editSource(setup, fiveParagraphs(expanded));

  assertRetired(foldHandled(setup, item), "the expanded passage");
});

test("a before found twice on the page is ambiguous and passes: the check never guesses", () => {
  const lines = ["To be decided.", "The middle paragraph.", "To be decided."];
  const setup = markdownReview(fiveParagraphs(lines));
  const item = anEdit({ before: "To be decided.", after: "Decided: we ship Tuesday." });
  const other = lines.slice();
  other[1] = "The middle paragraph, reworked.";
  editSource(setup, fiveParagraphs(other));

  assertRetired(foldHandled(setup, item), "the ambiguous edit");
});

test("a before that was on the page twice when the reviewer edited it passes, even once only one copy is left", () => {
  const lines = ["To be decided.", "The middle paragraph.", "To be decided."];
  const setup = markdownReview(fiveParagraphs(lines));
  const item = anEdit({ before: "To be decided.", after: "Decided: we ship Tuesday." });
  const twin = { kind: "block", text_unique: false };
  item.region = { ...item.region, ref: twin };
  const done = lines.slice();
  done[0] = "Settled: Tuesday.";
  editSource(setup, fiveParagraphs(done));

  assertRetired(foldHandled(setup, item), "the edit whose twin is left");
});

test("a short before is judged as a whole block: a unique heading left alone is held, one the agent expanded retires", () => {
  const body = "# Guide\n\n## Summary\n\nThe first paragraph.\n\n## Other\n\nA second paragraph.\n";
  const renamed = anEdit({ before: "Summary", after: "Overview" });

  const untouched = markdownReview(body);
  editSource(untouched, body.replace("A second paragraph.", "A second paragraph, reworked."));
  assertHeldOpen(foldHandled(untouched, renamed), "the untouched heading");

  const expanded = markdownReview(body);
  editSource(expanded, body.replace("## Summary", "## Summary of findings"));
  assertRetired(foldHandled(expanded, anEdit({ before: "Summary", after: "Overview" })), "the expanded heading");
});

test("a reviewer who trimmed words is held when the passage is untouched, though the trimmed words are on the page inside it", () => {
  const setup = markdownReview(fiveParagraphs(FIVE));
  const item = anEdit({ before: FIVE[2], after: "The third point" });
  const other = FIVE.slice();
  other[0] = "The first point, reworked by the agent.";
  editSource(setup, fiveParagraphs(other));

  assertHeldOpen(foldHandled(setup, item), "the untouched trim");
});

test("a reviewer who split a paragraph in two is not held once the agent made the split", () => {
  const setup = markdownReview(fiveParagraphs(FIVE));
  const item = anEdit({ before: FIVE[2], after: FIVE[2] + "\n\nA new paragraph the reviewer added." });
  const split = FIVE.slice();
  split[2] = FIVE[2] + "\n\nA new paragraph the reviewer added.";
  editSource(setup, fiveParagraphs(split));

  assertRetired(foldHandled(setup, item), "the applied split");
});

test("an edit whose before and after differ only in typography is never held on its passage", () => {
  const setup = markdownReview(fiveParagraphs(["It's the first point.", "The second point."]));
  const item = anEdit({ before: "It's the first point.", after: "It’s the first point." });
  editSource(setup, fiveParagraphs(["It's the first point.", "The second point, reworked."]));

  assertRetired(foldHandled(setup, item), "the typography-only edit");
});

test("an insertion has no passage to find, so only the review-level gate can hold it", () => {
  const item = function (): Item {
    return anEdit({ before: "", after: "A paragraph the reviewer added." });
  };

  const idle = markdownReview(fiveParagraphs(FIVE));
  assertHeldOpen(foldHandled(idle, item()), "the insertion with nothing written");

  const busy = markdownReview(fiveParagraphs(FIVE));
  const other = FIVE.slice();
  other[0] = "The first point, reworked by the agent.";
  editSource(busy, fiveParagraphs(other));
  assertRetired(foldHandled(busy, item()), "the insertion after a write");
});

test("a reviewer who only added words is not held when the agent kept the old block and added its own", () => {
  const lines = ["Warm up before every session.", "Stretch after."];
  const setup = markdownReview(fiveParagraphs(lines));
  const item = anEdit({
    before: "Warm up before every session.",
    after: "Warm up before every session. Five minutes of easy jogging is enough."
  });
  editSource(setup, fiveParagraphs(["Warm up before every session.", "Five minutes of easy jogging is plenty.", "Stretch after."]));

  assertRetired(foldHandled(setup, item), "the addition the agent made its own way");
});

test("a split nobody made is held", () => {
  const item = anEdit({ before: "Alpha beta gamma.", after: "Alpha beta\n\ngamma." });
  assert.equal(verdict("<p>Alpha beta gamma.</p>", item, true), false, "nothing written: held");
  assert.equal(verdict("<p>Alpha beta</p><p>gamma.</p>", item, true), true, "the split made: shown");

  const setup = markdownReview(fiveParagraphs(["Alpha beta gamma.", "The second point."]));
  assertHeldOpen(foldHandled(setup, anEdit({ before: "Alpha beta gamma.", after: "Alpha beta\n\ngamma." })), "the unmade split");
});
