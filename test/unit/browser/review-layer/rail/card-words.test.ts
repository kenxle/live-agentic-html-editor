/*
 * read-when: A test of the folded line, a quiet draft or the empty page lines fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  COLLAPSED_LINE_MAX,
  clipAtWord,
  collapsedLineText,
  emptyPageLines,
  isQuietDraft,
  isUnchangedDraft
} from "../../../../../src/browser/review-layer/rail/card-words.ts";
import { KIND, STATE, emptyContext } from "../../../../../src/contract/record.ts";
import type { Item } from "../../../../../src/contract/record.ts";
import { newItem } from "../../../../../src/domain/item-revisions.ts";
import type { NewItemInput } from "../../../../../src/domain/item-revisions.ts";
import { createFixtures } from "../../../../support/data/record-fixtures.ts";

const fixtures = createFixtures({ seed: "card-words" });

function itemOf(overrides: Partial<NewItemInput> = {}): Item {
  return newItem({
    kind: KIND.COMMENT,
    state: STATE.READY,
    note: "shorten this heading",
    page_origin: "http://127.0.0.1:4321",
    page_path: "/",
    ...overrides
  });
}

const quoted = (quote: string): Item => itemOf({ context: { ...emptyContext(), quote } });

test("a card of a kind this rail does not know still folds to its words", () => {
  const later = Object.defineProperty({ ...quoted("the passage it is about") }, "kind", { value: "sketch" });
  assert.equal(collapsedLineText(later), "the passage it is about");
});

test("a folded card says what it is about, and which words those are depends on the kind", () => {
  const comment = itemOf({ note: "cut this", context: { ...emptyContext(), quote: "The lede runs long" } });
  assert.equal(collapsedLineText(comment), "The lede runs long");
  const edit = itemOf({
    kind: KIND.EDIT,
    change: "made the heading sentence case",
    context: { ...emptyContext(), quote: "Our Mission Statement" },
    before: "Our Mission Statement",
    after: "Our mission statement"
  });
  assert.equal(collapsedLineText(edit), "made the heading sentence case");
  assert.equal(collapsedLineText(itemOf({ kind: KIND.NOTE, note: "the whole page needs a pass" })), "the whole page needs a pass");
});

test("a card with nothing in its usual place falls through rather than showing a blank line", () => {
  assert.equal(collapsedLineText(itemOf({ note: "no quote came with this one" })), "no quote came with this one");
  const edit = itemOf({ kind: KIND.EDIT, change: "", context: { ...emptyContext(), quote: "the passage that was edited" } });
  assert.equal(collapsedLineText(edit), "the passage that was edited");
});

test("the folded line is cut at a word, never mid-word", () => {
  assert.equal(COLLAPSED_LINE_MAX, 60);
  const long = "The quick brown fox jumps over the lazy dog and then keeps running";
  assert.equal(collapsedLineText(quoted(long)), "The quick brown fox jumps over the lazy dog and then keeps…");
  assert.equal(collapsedLineText(quoted("short enough")), "short enough");
  assert.equal(collapsedLineText(quoted("two\n\nlines   and   spaces")), "two lines and spaces");
  assert.equal(collapsedLineText(quoted("x".repeat(120))), "x".repeat(60) + "…");
  assert.equal(clipAtWord("one two, three", 8), "one two…");
  assert.equal(clipAtWord(null), "");
  assert.equal(collapsedLineText(null), "");
});

test("a folded run card shows the summary's first line, not the agent-facing change text", () => {
  const worked = fixtures.runFixtures().find((each) => each.name === "worked example");
  assert.ok(worked);
  assert.equal(collapsedLineText(worked.item, 200), "New text after 'What changed'");
});

test("the empty-page lines name the file when the page has a file-name title", () => {
  assert.deepEqual(emptyPageLines("2026-09-28.md"), [
    "Nothing written yet",
    "Start typing. Your notes go to 2026-09-28.md.",
    "Each time you stop writing, everything you wrote in that sitting becomes one thread here, and the agent places it in the file.",
    "The agent only places your words. It organizes the notes when you ask it to."
  ]);
  assert.equal(emptyPageLines(null)[1], "Start typing.");
  assert.equal(emptyPageLines("")[1], "Start typing.");
});

test("a draft whose words and bold are unchanged is quiet; a typed letter, a new block or a tag change is not", () => {
  const base = itemOf({
    state: STATE.DRAFT,
    kind: KIND.EDIT,
    before: "Plain words",
    after: "Plain words",
    before_html: "Plain <strong>words</strong>",
    after_html: "Plain <strong>words</strong>"
  });
  assert.equal(isUnchangedDraft(base), true);
  assert.equal(isUnchangedDraft({ ...base, after: null, after_html: null }), true, "opened, nothing typed yet");
  assert.equal(isQuietDraft(base), true);
  assert.equal(isUnchangedDraft({ ...base, after: "Plain words!", after_html: "Plain <strong>words</strong>!" }), false);
  assert.equal(isUnchangedDraft({ ...base, after_html: "Plain words" }), false, "bold taken off is a change");
  assert.equal(isUnchangedDraft({ ...base, anchor_tag_after: "h2" }), false);
  assert.equal(isUnchangedDraft({ ...base, new_blocks: [{ tag: "p", html: "New" }] }), false);
  assert.equal(isUnchangedDraft({ ...base, state: STATE.READY }), false, "only a draft");
  const run = fixtures.runItem({ new_blocks: [{ tag: "p", html: "" }] });
  assert.equal(isUnchangedDraft({ ...run, state: STATE.DRAFT }), true, "a run whose one new block is still empty");
});

test("a draft at the start of an empty page with no words is quiet until the reviewer types", () => {
  const blank = fixtures.runItem({ before: "", before_html: "", anchor_after_html: "", placement: "start_of_container", new_blocks: [{ tag: "p", html: "" }] });
  assert.equal(isQuietDraft({ ...blank, state: STATE.DRAFT }), true);
  const typed = fixtures.runItem({ before: "", before_html: "", anchor_after_html: "", placement: "start_of_container", new_blocks: [{ tag: "p", html: "Hi" }] });
  assert.equal(isQuietDraft({ ...typed, state: STATE.DRAFT }), false);
});
