// read-when: Changing the page check on a handled hand edit whose words were reverted, or when its tests fail.

// The page check on a handled hand edit.
//
// Spec docs/features/20261011.01_stuck_replayed_blocks/01_spec_flag_dont_hold.md.
// After the agent answers handled, the page is the file. The check used to
// reopen a handled edit whose words were reverted, or whose bold or italic was
// lost, and replay then wrote the reviewer's old words back. Now neither
// reopens anything (requirement 2), and the one round left is the stamp round
// (requirement 5): the words landed and the data-lahe-id did not reach an HTML
// source. That round is between the tool and the agent.
//
// When the check asks is in test/unit/browser/review-layer/review/page-check.test.ts;
// this file holds the record and the note. The browser half is
// test/browser/reverted_edit.spec.js.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const record = Object.assign({}, require("../../src/contract/record.ts"), require("../../src/domain/stamp-source.ts"), require("../../src/domain/tool-round.ts"), require("../../src/domain/thread.ts"), require("../../src/domain/page-check.ts"));
const replay = require("../../src/browser/review-layer/review/page-check.ts");
const fixtures = require("../support/data/record-fixtures.ts").createFixtures({ seed: "3c-revert" });

function handledEdit(overrides) {
  const item = fixtures.edit(overrides || {});
  item[record.FIELD.STATE] = record.STATE.HANDLED;
  item[record.FIELD.REPLY] = { status: "handled", agent: "claude", at: "2026-08-19T00:00:00.000Z" };
  return item;
}

function stampedEdit(stamp, overrides) {
  return handledEdit(
    Object.assign(
      {
        region: { ref: { id: "ref_edit", probe: null, stamp: stamp }, label: "Stamped region", lost: null },
        page_path: "/doc.html"
      },
      overrides || {}
    )
  );
}

/** The agent answering the revision in front of it. */
function answeredHandled(item, at) {
  const next = Object.assign({}, item);
  next[record.FIELD.STATE] = record.STATE.HANDLED;
  next[record.FIELD.REPLY] = { status: "handled", agent: "claude", at: at };
  return next;
}

// ---------------------------------------------------------------------------
// The loop, and the things that stop it
// ---------------------------------------------------------------------------
//
// On 2026-09-10 the check and an agent answered each other thirteen times in
// thirty six minutes, each round appending another copy of the same sentence.

test("the sentence lands in the note exactly once, however many cycles run", () => {
  let item = stampedEdit("e-1a2b3c", { note: "Please split this into two paragraphs." });
  const at = Date.parse("2026-09-10T16:31:00.000Z");
  for (let cycle = 0; cycle < 13; cycle += 1) {
    const when = new Date(at + cycle * 180000).toISOString();
    item = answeredHandled(record.pageCheckReopenOf(item, replay.STAMP_LOST_NOTE, when, record.TOOL_ROUND.PAGE_CHECK_STAMP), when);
  }
  assert.equal(item[record.FIELD.NOTE].split(replay.STAMP_LOST_NOTE).length - 1, 1, "thirteen rounds, one sentence");
  assert.match(item[record.FIELD.NOTE], /^Please split this into two paragraphs\./, "the reviewer's own words are kept");
});

test("a stored note carrying an old sentence many times collapses to one copy when it is read", () => {
  const item = handledEdit({ note: "Split this in two." });
  const damaged = Object.assign({}, item);
  damaged[record.FIELD.NOTE] = "Split this in two.\n\n" + new Array(13).fill(record.LEGACY_PAGE_CHECK_NOTE).join("\n\n");
  const fixed = record.collapsePageCheckNote(damaged);
  assert.equal(fixed[record.FIELD.NOTE].split(record.LEGACY_PAGE_CHECK_NOTE).length - 1, 1);
  assert.match(fixed[record.FIELD.NOTE], /^Split this in two\./, "the reviewer's own words survive");
  assert.equal(record.collapsePageCheckNote(fixed), fixed, "nothing to collapse returns the same object");

  const many = new Array(5).fill(record.PAGE_CHECK_STAMP_NOTE).join("\n\n");
  const collapsed = record.collapsePageCheckNote({ [record.FIELD.NOTE]: many });
  assert.equal(collapsed[record.FIELD.NOTE].split(record.PAGE_CHECK_STAMP_NOTE).length - 1, 1);
});

// ---------------------------------------------------------------------------
// The source decides whether an id can be asked for at all
// ---------------------------------------------------------------------------
//
// FOUND BY DOGFOODING, 2026-09-14. Markdown has no place for a data-lahe-id,
// and without this rule every handled edit of every Markdown review reopened
// once.

test("which sources can hold a stamp, said once and read by everyone who asks", () => {
  ["page.html", "a/b/page.htm", "index.xhtml", "logo.svg", "App.vue", "Card.jsx", "Card.tsx",
   "home.html.erb", "list.ejs", "page.njk", "row.hbs", "block.liquid", "index.php", "x.mustache",
   "t.twig", "t.jinja", "t.j2", "App.svelte", "page.astro"].forEach((path) => {
    assert.equal(record.sourceCanCarryStamp(path), true, path + " holds markup with attributes");
  });
  ["scratch.md", "NOTES.markdown", "readme.txt", "guide.rst", "doc.adoc", "notes.org", "rows.csv",
   "data.json", "config.yaml", "/dashboard", "", null, undefined].forEach((path) => {
    assert.equal(record.sourceCanCarryStamp(path), false, String(path) + " has nowhere to put one");
  });
  assert.equal(record.sourceCanCarryStamp("/page.html?tab=2"), true);
  assert.equal(record.sourceCanCarryStamp("/page.md#top"), false);
  assert.equal(record.sourceCanCarryStamp("/PAGE.HTML"), true);
});

// ---------------------------------------------------------------------------
// The tool's sentence is the tool's, not the reviewer's
// ---------------------------------------------------------------------------

test("the reviewer's note is their own words, with the stamp sentence taken back out", () => {
  const asked = record.pageCheckReopenOf(
    handledEdit({ note: "shorten this heading" }),
    record.PAGE_CHECK_STAMP_NOTE,
    "2026-09-15T10:00:00.000Z",
    record.TOOL_ROUND.PAGE_CHECK_STAMP
  );
  assert.match(asked[record.FIELD.NOTE], /data-lahe-id/, "the agent still reads it in review.json");
  assert.equal(record.reviewerNote(asked), "shorten this heading", "and the card shows only theirs");
  assert.equal(record.toolRoundOf(asked), record.TOOL_ROUND.PAGE_CHECK_STAMP);

  const bare = record.pageCheckReopenOf(handledEdit({ note: null }), record.PAGE_CHECK_STAMP_NOTE, "2026-09-15T10:00:00.000Z", record.TOOL_ROUND.PAGE_CHECK_STAMP);
  assert.equal(record.reviewerNote(bare), null);
});

test("a stored card carrying an older check's sentence about the reviewer's words still shows it", () => {
  const stored = handledEdit({ note: "shorten this heading\n\n" + record.LEGACY_PAGE_CHECK_NOTE });
  assert.match(record.reviewerNote(stored), /no longer on the page/);
});

test("a tool round reads as handled to the reviewer and as ready to everyone else", () => {
  const asked = record.pageCheckReopenOf(handledEdit(), record.PAGE_CHECK_STAMP_NOTE, "2026-09-15T10:00:00.000Z", record.TOOL_ROUND.PAGE_CHECK_STAMP);
  assert.equal(asked[record.FIELD.STATE], record.STATE.READY, "the agent has work, and that is true");
  assert.equal(record.displayState(asked), record.STATE.HANDLED, "the reviewer decided this, and still has");

  const answered = answeredHandled(asked, "2026-09-15T10:02:00.000Z");
  const followed = record.followUp(answered, "one more thing");
  assert.equal(record.toolRoundOf(followed), null);
  assert.equal(record.displayState(followed), record.STATE.READY);
  assert.equal(record.isToolRound(record.threadOf(followed).pop()), true, "and the tool's round travels marked");
});
