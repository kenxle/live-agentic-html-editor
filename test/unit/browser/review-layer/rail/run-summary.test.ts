/*
 * read-when: A test of how a card sums up free writing fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { runSummary } from "../../../../../src/browser/review-layer/rail/run-summary.ts";
import type { RunSummary } from "../../../../../src/browser/review-layer/rail/run-summary.ts";
import type { Item } from "../../../../../src/contract/record.ts";
import { createFixtures } from "../../../../support/data/record-fixtures.ts";

const fixtures = createFixtures({ seed: "rail-run-cards" });

function fixture(name: string): Item {
  const found = fixtures.runFixtures().find((each) => each.name === name);
  assert.ok(found, name);
  return found.item;
}

function summaryOf(item: Item): RunSummary {
  const summary = runSummary(item);
  assert.ok(summary);
  return summary;
}

test("a run after a paragraph reads as new text after the anchor's first words, and its shape by count", () => {
  const words = "Then I tried asking for one paragraph at a time, which kept the chat short.";
  const summary = summaryOf(
    fixtures.runItem({
      before: words,
      before_html: words,
      anchor_after_html: words,
      new_blocks: [
        { tag: "h2", html: "What the chat window cost me" },
        { tag: "p", html: "Every draft came back as a wall of text." },
        { tag: "p", html: "The draft also lost its shape." },
        { tag: "ul", html: "<li>Twenty minutes</li><li>A second round trip</li><li>No record</li>" }
      ]
    })
  );
  assert.equal(summary.first, "New text after 'Then I tried asking for one...'");
  assert.equal(summary.second, "A heading, 'What the chat window cost me', then 2 paragraphs and a 3-item list.");
});

test("each block is listed by the block menu's label, with its words", () => {
  const summary = summaryOf(fixture("worked example"));
  assert.deepEqual(
    summary.blocks.map((block) => [block.label, block.moved]),
    [
      ["Heading", false],
      ["Paragraph", false],
      ["Bulleted list", false]
    ]
  );
  assert.equal(summary.blocks[1]?.text, "I lost my place every time zqxcanary");
  assert.equal(summary.blocks[2]?.text, "scrolling\nre-asking zqxcanary", "a list reads one item to a line");
});

test("a split tail reads as moved, never as added", () => {
  const alone = summaryOf(fixture("split tail, no typing"));
  assert.equal(alone.first, "Edit of 'First half zqxcanary. Second half zqxcanary.'");
  assert.equal(alone.second, "A paragraph moved out of it.");
  assert.deepEqual(alone.blocks.map((block) => [block.label, block.moved]), [["Paragraph", true]]);
  const typed = summaryOf(fixture("split tail, with typing"));
  assert.equal(typed.first, "Edit of 'First half zqxcanary. Second half zqxcanary.' plus new text");
  assert.equal(typed.second, "A paragraph moved out of it, then a paragraph.");
});

test("a reworded anchor plus new blocks reads as an edit plus new text", () => {
  const summary = summaryOf(
    fixtures.runItem({
      before: "Old words here",
      before_html: "Old words here",
      anchor_after_html: "New words here",
      new_blocks: [{ tag: "p", html: "And more" }]
    })
  );
  assert.equal(summary.first, "Edit of 'Old words here' plus new text");
  assert.equal(summary.second, "A paragraph.");
});

test("a run at the start of an empty page says so", () => {
  const summary = summaryOf(fixture("start of container"));
  assert.equal(summary.first, "New text at the start of the page");
  assert.equal(summary.second, "A heading, 'Notes zqxcanary', then a paragraph.");
});

test("a numbered list, a subheading and a small heading are named as the menu names them", () => {
  const summary = summaryOf(
    fixtures.runItem({
      new_blocks: [
        { tag: "h3", html: "Sub" },
        { tag: "h4", html: "Small" },
        { tag: "ol", html: "<li>one</li>" }
      ]
    })
  );
  assert.equal(summary.second, "A subheading, 'Sub', then a small heading, 'Small' and a 1-item numbered list.");
  assert.deepEqual(summary.blocks.map((block) => block.label), ["Subheading", "Small heading", "Numbered list"]);
});

test("a record with no new blocks has no run summary, so its row stays as it was", () => {
  assert.equal(runSummary(fixture("tag-only change")), null);
  assert.equal(runSummary(fixture("take-back")), null);
  assert.equal(runSummary(fixtures.edit()), null);
  assert.equal(runSummary(null), null);
});
