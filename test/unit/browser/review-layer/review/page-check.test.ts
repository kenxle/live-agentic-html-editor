/*
 * read-when: A test of when a handled edit is asked for its id again fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { emptyRegion } from "../../../../../src/contract/record.ts";
import type { Item } from "../../../../../src/contract/record.ts";
import { bumpRev } from "../../../../../src/domain/item-revisions.ts";
import { pageCheckReopenOf } from "../../../../../src/domain/page-check.ts";
import { revertOf } from "../../../../../src/domain/revert.ts";
import {
  CHECK_REOPEN_COOLDOWN_MS,
  PAGE_CHECK_REASON,
  STAMP_LOST_NOTE,
  pageCheckIds,
  pageCheckOptions,
  pageCheckReasonFor,
  pageTextOf
} from "../../../../../src/browser/review-layer/review/page-check.ts";
import type { PageCheckOptions } from "../../../../../src/browser/review-layer/review/page-check.ts";
import { createFixtures } from "../../../../support/data/record-fixtures.ts";
import type { ItemOverrides } from "../../../../support/data/record-fixtures.ts";
import { FakeDocument } from "../support/fake-page.ts";

const fixtures = createFixtures({ seed: "page-check" });
const BEFORE = "The trainer writes the plan every week.";
const AFTER = "The trainer writes the plan each week.";
const ASKED_AT = Date.parse("2026-09-10T16:31:00.000Z");
const STAMP = "e-1a2b3c";

function page(passage: string): string {
  return "A heading above it. " + passage + " And a paragraph below it.";
}

function handled(item: Item): Item {
  const reply = { status: "handled", agent: "agent", reason: null, text: null, files: [], at: "2026-09-10T16:30:00.000Z" } as const;
  return { ...item, state: "handled", reply };
}

function stamped(stamp: string | null, overrides: ItemOverrides = {}): Item {
  return handled(fixtures.edit({ region: { ...emptyRegion(), ref: { stamp } }, page_path: "/doc.html", ...overrides }));
}

function rebuilt(stamps: readonly string[] | null, stampCarriable: boolean | null = true, now = ASKED_AT): PageCheckOptions {
  return { stamps: stamps && new Set(stamps), stampCarriable, now };
}

function runNamed(name: string): Item {
  const found = fixtures.runFixtures().find((fixture) => fixture.name === name);
  assert.ok(found, name);
  return handled({ ...found.item, region: { ...found.item.region, ref: { ...found.item.region.ref, stamp: STAMP } } });
}

test("words with an ampersand or a tag's name are known on the page by what they say", () => {
  const item = stamped(STAMP, { after: "Q &amp; A about &lt;b&gt;", after_html: "Q &amp; A about &lt;b&gt;" });
  assert.equal(pageCheckReasonFor(item, page("Q & A about <b>"), rebuilt([])), PAGE_CHECK_REASON.STAMP);
  assert.equal(pageCheckReasonFor(item, page("Q &amp; A about &lt;b&gt;"), rebuilt([])), null);
});

test("the words are on the page and the id is not: the id is asked for", () => {
  const item = stamped(STAMP);
  assert.equal(pageCheckReasonFor(item, page(AFTER), rebuilt(["e-something-else"])), PAGE_CHECK_REASON.STAMP);
  assert.deepEqual(pageCheckIds([item], page(AFTER), rebuilt([])), [item.id]);
  assert.equal(pageCheckReasonFor(item, "A heading.\n\n   The trainer\n   writes the plan\n   each week.\n", rebuilt([])), "stamp");
});

test("the id is on the page: nothing to ask", () => {
  assert.equal(pageCheckReasonFor(stamped(STAMP), page(AFTER), rebuilt([STAMP])), null);
});

test("words put back, rewritten, or never there: nothing to ask, for no element is left to carry an id", () => {
  assert.equal(pageCheckReasonFor(stamped(STAMP), page(BEFORE), rebuilt([])), null);
  assert.equal(pageCheckReasonFor(stamped(STAMP), page("The coach drafts a new plan every Sunday."), rebuilt([])), null);
  assert.equal(pageCheckReasonFor(stamped(STAMP, { after: "" }), page(BEFORE), rebuilt([])), null);
  assert.equal(pageCheckReasonFor(handled(fixtures.deletion()), page(BEFORE), rebuilt([])), null);
});

test("bold or italic the page lost asks for nothing of its own", () => {
  const html = "<p>The trainer writes the plan <em>each</em> week.</p>";
  assert.equal(pageCheckReasonFor(stamped(STAMP, { after_html: html }), page(AFTER), rebuilt([STAMP])), null);
  assert.equal(pageCheckReasonFor(stamped(STAMP, { after_html: html }), page(AFTER), rebuilt([])), "stamp", "and does not stop the id");
});

test("only a handled hand edit is asked about", () => {
  assert.equal(pageCheckReasonFor({ ...stamped(STAMP), state: "ready" }, page(AFTER), rebuilt([])), null);
  assert.equal(pageCheckReasonFor({ ...stamped(STAMP), kind: "comment" }, page(AFTER), rebuilt([])), null);
});

test("a record with no id has none to lose", () => {
  for (const stamp of [null, ""]) assert.equal(pageCheckReasonFor(stamped(stamp), page(AFTER), rebuilt([])), null);
});

test("no list of ids, no answer about the source, or a source that holds none: no evidence", () => {
  assert.equal(pageCheckReasonFor(stamped(STAMP), page(AFTER), rebuilt(null)), null);
  assert.equal(pageCheckReasonFor(stamped(STAMP), page(AFTER), rebuilt([], null)), null);
  assert.equal(pageCheckReasonFor(stamped(STAMP), page(AFTER), rebuilt([], false)), null);
});

test("the helper's answer outranks what the record says about its source", () => {
  const fromMarkdown = stamped(STAMP, { source_hint: { known: true, path: "docs/drafts/scratch.md" } });
  assert.equal(pageCheckReasonFor(fromMarkdown, page(AFTER), rebuilt([], true)), "stamp");
  const fromTemplate = stamped(STAMP, { source_hint: { known: true, path: "app/views/home.html.erb" } });
  assert.equal(pageCheckReasonFor(fromTemplate, page(AFTER), rebuilt([], false)), null);
});

test("an edit the reviewer took back is not asked about", () => {
  const takenBack = stamped(STAMP);
  const other = stamped("e-other");
  assert.deepEqual(pageCheckIds([takenBack, revertOf(takenBack), other], page(AFTER), rebuilt([])), [other.id]);
});

function reopened(item: Item): Item {
  return pageCheckReopenOf(item, STAMP_LOST_NOTE, new Date(ASKED_AT).toISOString(), "page_check_stamp");
}

test("the agent's next handled reply ends it, however the page reads", () => {
  assert.equal(pageCheckReasonFor(handled(reopened(stamped(STAMP))), page(AFTER), rebuilt([], true, ASKED_AT + 3600000)), null);
});

test("no second question within a minute, even at a new revision", () => {
  const moved = handled(bumpRev(reopened(stamped(STAMP)), {}));
  assert.equal(pageCheckReasonFor(moved, page(AFTER), rebuilt([], true, ASKED_AT + 30000)), null);
  assert.equal(CHECK_REOPEN_COOLDOWN_MS, 60000);
  assert.equal(pageCheckReasonFor(moved, page(AFTER), rebuilt([], true, ASKED_AT + CHECK_REOPEN_COOLDOWN_MS + 1)), "stamp");
});

test("the sentence asks for the id and carries no page text", () => {
  assert.equal(
    STAMP_LOST_NOTE,
    "Reopened by the page check: the change landed but the data-lahe-id stamp did not reach the source. " +
      "Write the stamp onto that element so the next build reproduces it, or reply not_handled saying why."
  );
});

const LANDED = "What changed. What the chat window cost me zqxcanary I lost my place every time zqxcanary scrolling re-asking zqxcanary";

test("a run whose blocks all landed is asked for its id, read block by block", () => {
  const item = runNamed("worked example");
  assert.equal(pageCheckReasonFor(item, LANDED.replace(" I lost", " Section 2 I lost"), rebuilt([])), "stamp");
  assert.equal(pageCheckReasonFor(item, LANDED, rebuilt([STAMP])), null);
});

test("a run with a block missing or reworded on the page is left alone", () => {
  const item = runNamed("worked example");
  assert.equal(pageCheckReasonFor(item, LANDED.replace("scrolling re-asking zqxcanary", ""), rebuilt([])), null);
  assert.equal(pageCheckReasonFor(item, LANDED.replace("every time", "each time"), rebuilt([])), null);
  assert.equal(pageCheckReasonFor({ ...item, state: "ready" }, LANDED, rebuilt([])), null);
});

test("a run whose earlier punctuation is back on the page is left alone", () => {
  const item: Item = { ...runNamed("worked example"), new_blocks: [{ tag: "p", html: "A well-known fact about builds" }] };
  assert.equal(pageCheckReasonFor(item, "What changed. A well--known fact about builds", rebuilt([])), null);
});

test("the page's text leaves Lahe's own nodes out and joins text nodes as they are", () => {
  const doc = new FakeDocument();
  doc.body.append(doc.element("p", {}, "Ada", " Lovelace"), doc.element("div", { "data-lahe": "chrome" }, "Reopen issue " + AFTER));
  assert.equal(pageTextOf(doc.body), "Ada Lovelace");
  assert.equal(pageTextOf(null), "");
});

test("the options read the page's ids once, without the empty ones", () => {
  const carriers = [STAMP, "", null].map((stamp) => ({ getAttribute: () => stamp }));
  let asked = 0;
  const root = {
    querySelectorAll: () => {
      asked += 1;
      return carriers;
    }
  };
  const options = pageCheckOptions(root, { stampCarriable: true, now: 5 });
  assert.deepEqual([...(options.stamps ?? [])], [STAMP]);
  assert.deepEqual([options.stampCarriable, options.now, asked], [true, 5, 1]);
  assert.equal(pageCheckOptions(null).stamps, null);
  assert.equal(pageCheckOptions(root, { stampCarriable: null }).stampCarriable, null);
});
