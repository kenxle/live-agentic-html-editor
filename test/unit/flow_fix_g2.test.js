// read-when: Changing how replay places an agent's run and handles a later record on one of its blocks, or when its tests fail.
// not-for: The browser halves of these fixes; see test/browser/free_writing_flow_fix.spec.js.

// The flow walk's replay-side failures, the pure halves (reviews_impl/flow_walk.md,
// fix builder G2). The browser halves are in free_writing_flow_fix.spec.js.
//
// Fail 2: once the agent placed a run, a later record of the reviewer's on one
// of its blocks takes that block over (record.handedOverBlocks). The page check
// on the placed run then reads the block's new words as the later record's,
// not as its own going missing. Since spec 20261011.01 the page check does not
// reopen a handled run at all; replay still reads the takeover (laterRun).

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const record = Object.assign({}, require("../../src/contract/record.ts"), require("../../src/domain/run-record.ts"));
const replay = require("../../src/browser/review-layer/review/page-check.ts");
const fixtures = require("../support/data/record-fixtures.ts");
const overlay = Object.assign({}, require("../../src/browser/review-layer/rail/rail.ts"), require("../../src/browser/review-layer/rail/rail-names.ts"), require("../../src/browser/review-layer/rail/status-words.ts"), require("../../src/browser/review-layer/rail/card-words.ts"), require("../../src/browser/review-layer/rail/run-summary.ts"), require("../../src/browser/review-layer/rail/choice-answer.ts"), require("../../src/browser/review-layer/rail/time-words.ts"), require("../../src/browser/review-layer/rail/card-place.ts"), require("../../src/browser/review-layer/rail/turn.ts"), require("../../src/browser/review-layer/rail/head-words.ts"), require("../../src/browser/review-layer/rail/icons.ts"), require("../../src/browser/review-layer/rail/end-review-words.ts"), require("../../src/browser/review-layer/rail/rail-width.ts"), require("../../src/browser/review-layer/rail/toast-swipe.ts"), require("../../src/browser/review-layer/rail/pane-search.ts"), require("../../src/browser/review-layer/rail/send-button.ts"), require("../../src/browser/review-layer/rail/locked-controls.ts"));

function fx() {
  return fixtures.createFixtures({ seed: "g2-unit" });
}

const HEAD = '<div class="sheet-head"><h2>What changed</h2><span class="n">Section 1</span></div>';

// The agent placed a heading, a paragraph and a two-item list after the anchor.
function placedRun(f) {
  const item = f.runItem({
    new_blocks: [
      { tag: "h2", html: "Plan for the week" },
      { tag: "p", html: "Two things today." },
      { tag: "ol", html: "<li>First item</li><li>Second item</li>" }
    ]
  });
  item.state = record.STATE.HANDLED;
  item.created_at = "2026-09-30T01:00:00.000Z";
  return item;
}

// The reviewer's later sitting on the placed list: a third item.
function laterListEdit(f, extra) {
  const item = f.runItem(
    Object.assign(
      {
        before: "First item\n\nSecond item",
        before_html: "<li>First item</li><li>Second item</li>",
        anchor_after_html: "<li>First item</li><li>Second item</li><li>Third item</li>",
        new_blocks: [{ tag: "p", html: "A paragraph after the list." }]
      },
      extra || {}
    )
  );
  item.created_at = "2026-09-30T01:05:00.000Z";
  return item;
}

function check(item, pageHtml, items) {
  const text = pageHtml.replace(/<[^>]+>/g, " ");
  const options = { pageHtml: pageHtml };
  if (items) options.items = items;
  return replay.pageCheckReasonFor(item, text, options);
}

test("a later record whose anchor is a placed block takes that block over", () => {
  const f = fx();
  const placed = placedRun(f);
  const later = laterListEdit(f);
  const handed = record.handedOverBlocks(placed, [placed, later]);
  assert.deepEqual(Object.keys(handed), ["2"]);
  assert.equal(handed[2].id, later.id);
  assert.equal(handed[2].html, "<li>First item</li><li>Second item</li><li>Third item</li>");
});

test("a take-back, an older record and a comment take nothing over", () => {
  const f = fx();
  const placed = placedRun(f);
  const older = laterListEdit(f);
  older.created_at = "2026-09-30T00:59:00.000Z";
  const takeBack = laterListEdit(f);
  takeBack.reverts = "itm_someone";
  const comment = f.comment ? f.comment({ before: "First item\n\nSecond item" }) : null;
  const list = [placed, older, takeBack].concat(comment ? [comment] : []);
  assert.deepEqual(record.handedOverBlocks(placed, list), {});
});

test("a later record that rewords the run's own reworded anchor takes the anchor over", () => {
  const f = fx();
  const placed = f.runItem({
    before: "What changed",
    before_html: "What changed",
    anchor_after_html: "What changed this week",
    new_blocks: [{ tag: "p", html: "Two things today." }]
  });
  placed.state = record.STATE.HANDLED;
  const later = f.runItem({
    before: "What changed this week",
    before_html: "What changed this week",
    anchor_after_html: "What changed today",
    new_blocks: null,
    anchor_tag_after: "h3"
  });
  assert.equal(record.handedOverBlocks(placed, [placed, later]).anchor.id, later.id);
  const page = "<main>" + HEAD + "<p>What changed today</p><p>Two things today.</p></main>";
  // The old words back on the page are no reason to reopen it either.
  assert.equal(check(placed, page), null);
  assert.equal(check(placed, page, [placed, later]), null);
});

// Flow walk, design problem 6: a draft that changes nothing draws no card.
