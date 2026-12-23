/*
 * read-when: Changing what a new block is stored as, or what counts as a change in an edit, or when these tests fail.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { compareVersions, isSameSitting, shapeOf, sittingIn, storedBlock, verdictOf, versionOfMarkup } from "../../../../../src/browser/review-layer/editing/run-fields.ts";
import type { BlockVersion, Sitting, SittingStart } from "../../../../../src/browser/review-layer/editing/run-fields.ts";
import { KIND, PLACEMENT } from "../../../../../src/contract/record.ts";
import { BREAK_ADDED_LINE, BREAK_ADDED_PARAGRAPH, editChangeText } from "../../../../../src/domain/change-text.ts";
import { createFixtures } from "../../../../support/data/record-fixtures.ts";

const WORDS = "Runners come back too fast after a layoff.";
const HEAD = "Runners come back too fast after a layoff. ";
const TAIL = "Most of them know it while they are doing it.";
const fixtures = createFixtures({ seed: "fields" });

function sitting(html: string, more: Partial<Sitting> = {}): Sitting {
  return { anchor: versionOfMarkup(html), anchorTagAfter: null, blocks: [], placement: PLACEMENT.AFTER_ANCHOR, ...more };
}

function start(more: Partial<SittingStart> = {}): SittingStart {
  return { before: versionOfMarkup(WORDS), anchorTag: "p", isContainer: false, hadRunFields: false, hasUnseenRun: false, ...more };
}

function kindOf(before: BlockVersion, after: BlockVersion): string | null {
  return compareVersions(before, after).kind;
}

test("a block is read as it shows, and nothing Lahe added stays", () => {
  const read = versionOfMarkup('Warm up  for <span data-lahe="wrap">ten</span> minutes.');
  assert.equal(read.text, "Warm up for ten minutes.");
  assert.equal(read.html, "Warm up for ten minutes.");
});

test("changed words are an edit, changed markup alone is a format change", () => {
  assert.equal(kindOf(versionOfMarkup("Too fast."), versionOfMarkup("Too fast, mostly.")), KIND.EDIT);
  assert.equal(kindOf(versionOfMarkup("For ten minutes."), versionOfMarkup("For <strong>ten</strong> minutes.")), KIND.FORMAT_ONLY);
});

test("rewrapped lines are no change", () => {
  assert.deepEqual(compareVersions(versionOfMarkup("Warm up for ten minutes."), versionOfMarkup("Warm up   for ten\n  minutes.")), {
    changed: false,
    kind: null
  });
  assert.equal(compareVersions({ text: null, html: null }, { text: "", html: "" }).changed, false);
});

test("bold taken off words the page's style makes bold is a format change, in Lahe's spelling and the browser's", () => {
  const lahe = versionOfMarkup("Runners come back <not-bold>too fast</not-bold> after a layoff.");
  const browser = versionOfMarkup('Runners come back <span style="font-weight: normal;">too fast</span> after a layoff.');
  assert.equal(lahe.text, WORDS);
  assert.deepEqual(browser, lahe);
  assert.equal(kindOf(versionOfMarkup(WORDS), lahe), KIND.FORMAT_ONLY);
});

test("a typed break is a change, and the change line names it", () => {
  const before = versionOfMarkup("<p>" + HEAD + TAIL + "</p>");
  const paragraph = versionOfMarkup("<p>" + HEAD + "<p>" + TAIL + "</p></p>");
  const line = versionOfMarkup("<p>" + HEAD + "<br>" + TAIL + "</p>");
  assert.equal(paragraph.text, HEAD.trim() + "\n\n" + TAIL);
  assert.equal(line.text, HEAD.trim() + "\n" + TAIL);
  assert.equal(kindOf(before, paragraph), KIND.EDIT);
  assert.equal(kindOf(before, line), KIND.EDIT);
  assert.equal(editChangeText(KIND.EDIT, before.text, paragraph.text), BREAK_ADDED_PARAGRAPH);
  assert.equal(editChangeText(KIND.EDIT, before.text, line.text), BREAK_ADDED_LINE);
});

test("a break with nothing after it is no change", () => {
  const before = versionOfMarkup("<p>" + WORDS + "</p>");
  assert.equal(compareVersions(before, versionOfMarkup("<p>" + WORDS + "<p><br></p></p>")).changed, false);
  assert.equal(compareVersions(before, versionOfMarkup("<p>" + WORDS + "<br><br></p>")).changed, false);
});

test("a new block is stored cleaned, with its tag", () => {
  assert.deepEqual(storedBlock({ tag: "h2", markup: "What it <b>cost</b><br>", words: "What it cost", moved: null }), {
    tag: "h2",
    html: "What it <strong>cost</strong>"
  });
});

test("a block with no words is not stored", () => {
  for (const words of ["", " \u00a0\n", "\u200b"]) {
    assert.equal(storedBlock({ tag: "p", markup: "<br>", words, moved: null }), null);
    assert.equal(storedBlock({ tag: "blockquote", markup: words, words, moved: null }), null);
  }
});

test("a block of the page's own moved words is marked, until a word is typed in it", () => {
  const block = { tag: "p", markup: "after a layoff", words: " after a  layoff", moved: "after a layoff" };
  assert.deepEqual(storedBlock(block), { tag: "p", html: "after a layoff", from_anchor: true });
  assert.deepEqual(storedBlock({ ...block, markup: "after a long layoff", words: "after a long layoff" }), {
    tag: "p",
    html: "after a long layoff"
  });
});

test("a block that is refused is stored as a paragraph of its words, a line for each inner block", () => {
  const nested = { tag: "p", markup: "Tuesday <li>Easy miles</li><li>Strides</li>", words: "Tuesday \nEasy miles\n\nStrides" };
  assert.deepEqual(storedBlock({ ...nested, moved: null }), { tag: "p", html: "Tuesday<br>Easy miles<br>Strides" });
  assert.deepEqual(storedBlock({ ...nested, moved: "Tuesday Easy milesStrides" }), {
    tag: "p",
    html: "Tuesday<br>Easy miles<br>Strides",
    from_anchor: true
  });
  assert.deepEqual(storedBlock({ tag: "h1", markup: "after a layoff", words: "after a layoff", moved: null }), {
    tag: "p",
    html: "after a layoff"
  });
});

test("the refused markup never reaches the record, only its words as text", () => {
  const stored = storedBlock({
    tag: "p",
    markup: '<script>steal()</script><img src=x onerror="steal()"><li onclick="steal()">A &amp; B</li>',
    words: "A & B\n<img src=x onerror=steal()>",
    moved: null
  });
  assert.deepEqual(stored, { tag: "p", html: "A &amp; B<br>&lt;img src=x onerror=steal()&gt;" });
});

test("the shape is a run for a new block, a new tag, a list, the page's start or blocks not found", () => {
  assert.equal(shapeOf(sitting(WORDS), start()), "plain");
  assert.equal(shapeOf(sitting(WORDS, { blocks: [{ tag: "p", html: "New." }] }), start()), "run");
  assert.equal(shapeOf(sitting(WORDS, { anchorTagAfter: "h2" }), start()), "run");
  assert.equal(shapeOf(sitting("<li>One</li>"), start({ anchorTag: "ul" })), "run");
  assert.equal(shapeOf(sitting(""), start({ isContainer: true, anchorTag: "main" })), "run");
  assert.equal(shapeOf(sitting(WORDS), start({ hasUnseenRun: true, hadRunFields: true })), "run");
  assert.equal(shapeOf(sitting(WORDS), start({ hadRunFields: true })), "cleared");
});

test("a sitting is judged against the words from before the edit", () => {
  const before = versionOfMarkup(WORDS);
  assert.deepEqual(verdictOf(sitting(WORDS), before), { changed: false, kind: null });
  assert.equal(verdictOf(sitting(WORDS, { anchorTagAfter: "h3" }), before).kind, KIND.FORMAT_ONLY);
  assert.equal(verdictOf(sitting(WORDS, { blocks: [{ tag: "p", html: "New." }] }), before).kind, KIND.EDIT);
  assert.equal(verdictOf(sitting("Fewer words."), before).kind, KIND.EDIT);
  assert.equal(verdictOf(sitting("<strong>Runners</strong> come back too fast after a layoff."), before).kind, KIND.FORMAT_ONLY);
});

test("two sittings are the same only when anchor, tag and every block are", () => {
  const one = sitting(WORDS, { blocks: [{ tag: "p", html: "New.", from_anchor: true }] });
  assert.equal(isSameSitting(one, sitting(WORDS, { blocks: [{ from_anchor: true, html: "New.", tag: "p" }] })), true);
  assert.equal(isSameSitting(one, sitting(WORDS, { blocks: [{ tag: "p", html: "New." }] })), false);
  assert.equal(isSameSitting(one, sitting(WORDS, { blocks: [{ tag: "h2", html: "New.", from_anchor: true }] })), false);
  assert.equal(isSameSitting(one, sitting(WORDS)), false);
  assert.equal(isSameSitting(sitting(WORDS), sitting(WORDS + " Or not.")), false);
  assert.equal(isSameSitting(sitting(WORDS), sitting(WORDS, { anchorTagAfter: "h2" })), false);
});

test("a stored edit gives its sitting back, with new blocks and without", () => {
  const run = fixtures.runItem();
  assert.deepEqual(sittingIn(run), {
    anchor: { text: "What changed", html: "What changed" },
    anchorTagAfter: null,
    blocks: [{ tag: "p", html: "A new paragraph zqxcanary" }],
    placement: PLACEMENT.AFTER_ANCHOR
  });
  const plain = fixtures.edit();
  assert.deepEqual(sittingIn(plain), {
    anchor: { text: plain.after, html: plain.after_html },
    anchorTagAfter: null,
    blocks: [],
    placement: PLACEMENT.AFTER_ANCHOR
  });
});
