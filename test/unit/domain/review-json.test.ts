/*
 * read-when: Changing src/domain/review-json.ts, what review.json says or its bytes, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { KIND, STATE, TOOL_ROUND, emptyContext, emptyRegion } from "../../../src/contract/record.ts";
import type { Item } from "../../../src/contract/record.ts";
import {
  FILE_NAMES,
  INTENT_FIELDS,
  PROOFREAD_MIN_WORDS,
  TEMP_SUFFIX,
  countItems,
  projectItem,
  projectReview,
  slideContext,
  stringifyReview
} from "../../../src/domain/review-json.ts";
import { DATA_FIELDS, PROJECTED, PROJECTED_FIELD_CLASS, SCHEMA } from "../../../src/domain/review-shape.ts";
import { createFixtures } from "../../support/data/record-fixtures.ts";
import { AT, aChoice, anItem, archived, folded } from "./support/items.ts";

const ITEM_KEYS = [
  "id", "rev", "kind", "state", "reverts", "note", "change", "thread", "quote", "before", "after_full", "context",
  "subject", "before_html", "after_html", "new_blocks", "anchor_after_html", "remove_blocks", "anchor_tag_after",
  "placement", "run_words", "proofread", "region_label", "region", "after_history", "lost", "reply",
  "handled_not_on_page", "closed_by_reviewer", "reviewer_last_changed_at", "card_first_created_at", "waiting_since"
];

const BOUNDED = " [... bounded here. 1 more characters of page text.]";

test("the named constants", () => {
  assert.equal(SCHEMA, "lahe.review/5");
  assert.deepEqual(FILE_NAMES, { json: "review.json", events: "events.jsonl", replies: "replies.jsonl" });
  assert.equal(TEMP_SUFFIX, ".tmp");
  assert.equal(PROOFREAD_MIN_WORDS, 150);
  assert.deepEqual(INTENT_FIELDS, ["note", "change"]);
  assert.equal(PROJECTED.AFTER_FULL, "after_full");
  assert.equal(Object.keys(PROJECTED).length, 21);
  assert.deepEqual(DATA_FIELDS, [
    "quote", "before", "after_full", "context", "before_html", "after_html", "region_label", "region", "subject",
    "after_history", "new_blocks", "anchor_after_html", "remove_blocks"
  ]);
});

test("the field classes are 48 names in this order, and only the first four are instructions", () => {
  const names = Object.keys(PROJECTED_FIELD_CLASS);
  assert.deepEqual(names, [
    "note", "change", "choice.group", "choice.answer", "quote", "before", "after_full", "context", "before_html",
    "after_html", "region_label", "region", "subject", "after_history", "new_blocks", "anchor_after_html",
    "remove_blocks", "anchor_tag_after", "placement", "run_words", "proofread", "title", "origin", "path",
    "reply.agent", "reply.reason", "reply.text", "reply.at", "reply.user_needs_to_see_reply", "handled_not_on_page",
    "closed_by_reviewer", "thread[].rev", "thread[].reviewer.note", "thread[].reviewer.change",
    "thread[].reviewer.at", "thread[].agent.status", "thread[].agent.agent", "thread[].agent.reason",
    "thread[].agent.text", "thread[].agent.files", "thread[].agent.at", "catalog_requests[].title",
    "catalog_requests[].path", "catalog_requests[].candidate", "catalog_requests[].folder",
    "catalog_requests[].handoff", "thread[].agent.proofread", "thread[].agent.suggestions"
  ]);
  assert.deepEqual(Object.values(PROJECTED_FIELD_CLASS), [...names.keys()].map((index) => (index < 4 ? "instruction" : "data")));
});

test("a projected item has these keys in this order, and a choice adds its press after the history", () => {
  assert.deepEqual(Object.keys(projectItem(anItem())), ITEM_KEYS);
  const at = ITEM_KEYS.indexOf("lost");
  assert.deepEqual(Object.keys(projectItem(aChoice())), [...ITEM_KEYS.slice(0, at), "choice", ...ITEM_KEYS.slice(at)]);
});

test("a choice carries its press and no region to rewrite", () => {
  const got = projectItem(aChoice({ before: "b", after: "a", context: { ...emptyContext(), quote: "Which?", subject: { tag: "img" } } }));
  assert.deepEqual(got.choice, { group: "lesson-css-counter", answer: "promote" });
  assert.deepEqual(
    [got.before, got.after_full, got.before_html, got.after_html, got.region_label, got.subject, got.region, got.after_history],
    [null, null, null, null, null, null, null, []]
  );
  assert.equal(got.quote, "Which?");
});

test("the reviewer's words go out whole, and page text is cut with the cut showing", () => {
  const long = "w".repeat(2001);
  const got = projectItem(anItem({ note: long, change: long, before: long, after: long, before_html: long, after_html: long }));
  assert.equal(got.note, long);
  assert.equal(got.change, long);
  const cut = "w".repeat(2000) + BOUNDED;
  assert.deepEqual([got.before, got.after_full, got.before_html, got.after_html], [cut, cut, cut, cut]);
});

test("a run record's sitting is never cut, and asks for a proofread only past 150 words and only once", () => {
  const words = (count: number): string => [...Array(count).keys()].map((index) => "w" + String(index)).join(" ");
  const fx = createFixtures({ seed: "json" });
  const long = fx.runItem({ new_blocks: [{ tag: "p", html: words(151) }], anchor_after_html: "a".repeat(3000) });
  const got = projectItem(long);
  assert.equal(got.run_words, 151);
  assert.equal(got.proofread, true);
  assert.equal(got.anchor_after_html, "a".repeat(3000));
  assert.ok(!String(got.after_full).includes("bounded here"));
  assert.equal(projectItem(long, null, { notes: true }).proofread, false);
  assert.equal(projectItem(fx.runItem({ new_blocks: [{ tag: "p", html: words(150) }] })).proofread, false);
  const asked = { rev: 1, reviewer: { note: null, change: null, at: AT }, agent: archived({ proofread: true }) };
  assert.equal(projectItem({ ...long, thread: [asked] }).proofread, false);
});

test("a proofread round keeps its fixes, and only that round grows the two keys", () => {
  const item = createFixtures().proofreadQuestion();
  const agent = item.reply;
  assert.ok(agent !== null);
  const round = { rev: 1, reviewer: { note: "n", change: null, at: AT }, agent };
  const [plain, asked] = projectItem({
    ...item,
    reply: null,
    thread: [{ ...round, agent: archived() }, { ...round, rev: 2 }]
  }).thread;
  assert.deepEqual(Object.keys(plain?.agent ?? {}), ["status", "agent", "reason", "text", "files", "at"]);
  assert.equal(asked?.agent.proofread, true);
  assert.deepEqual(asked.agent.suggestions, [
    { block: 1, from: "place", to: "spot" },
    { block: 0, from: "cost me", to: "cost us" }
  ]);
});

test("rounds stored out of order come out in time order", () => {
  const round = (rev: number, at: string) => ({ rev, reviewer: { note: "n", change: null, at }, agent: archived() });
  const thread = [round(2, "2026-08-18T12:02:00.000Z"), round(1, "2026-08-18T12:01:00.000Z")];
  assert.deepEqual(projectItem(anItem({ thread })).thread.map((one) => one.rev), [1, 2]);
});

test("two regions under one heading get the same label and are still two records", () => {
  const region = { ...emptyRegion(), label: "Introduction, p 2" };
  const items = [anItem({ id: "itm_a", region, note: "first" }), anItem({ id: "itm_b", region, note: "second" })];
  const { counts, pages } = projectReview({ id: "r1", items });
  assert.equal(counts.total, 2);
  assert.deepEqual(pages.map((page) => page.items.map((item) => [item.id, item.region_label, item.note])), [
    [["itm_a", "Introduction, p 2", "first"], ["itm_b", "Introduction, p 2", "second"]]
  ]);
});

test("the current reply's words are cut at the page-text limit and a round's at the reply limit", () => {
  const long = "r".repeat(2001);
  const round = { rev: 1, reviewer: { note: "n", change: null, at: AT }, agent: archived({ text: long }) };
  const got = projectItem(anItem({ reply: folded({ text: long, user_needs_to_see_reply: true }), thread: [round] }));
  assert.equal(got.reply?.text, "r".repeat(2000) + BOUNDED);
  assert.equal(got.reply.user_needs_to_see_reply, true);
  assert.equal(got.thread[0]?.agent.text, long);
});

test("the region says what an agent needs to edit the source, and the page source decides whether it can hold a stamp", () => {
  const region = {
    ...emptyRegion(),
    ref: { stamp: "s1", where: "main > p", ordinal: { index: 2 }, text_unique: false },
    label: "Intro",
    check_reopen: { rev: 1, at: AT, stamp: null, tool: TOOL_ROUND.PAGE_CHECK_STAMP }
  };
  const item = anItem({ region, page_path: "/notes.md" });
  assert.deepEqual(projectItem(item).region, {
    stamp: "s1",
    where: "main > p",
    ordinal: { index: 2, of: 1 },
    text_unique: false,
    stamp_carriable: false,
    stamp_missing: true
  });
  assert.equal(projectItem(item, { linked: false, hint: "page.html" }).region?.stamp_carriable, true);
  assert.equal(projectItem({ ...item, source_hint: "own.md" }, { linked: false, hint: "page.html" }).region?.stamp_carriable, false);
  assert.equal(projectItem({ ...item, source_hint: "own.html" }, { linked: true, hint: null }).region?.stamp_carriable, false);
});

test("a lost region is said for an outstanding item and not for a handled one", () => {
  const region = { ...emptyRegion(), lost: { code: "ANCHOR_NOT_FOUND", reason: null, at: AT } };
  assert.deepEqual(projectItem(anItem({ region })).lost, { code: "ANCHOR_NOT_FOUND", reason: null, at: AT });
  assert.equal(projectItem(anItem({ region, state: STATE.HANDLED })).lost, null);
});

test("waiting_since is the later of the reviewer's change and the helper receiving it", () => {
  const item = anItem({ created_at: "2026-01-01T00:00:00.000Z", updated_at: "2026-01-02T00:00:00.000Z" });
  assert.equal(projectItem(item).waiting_since, "2026-01-02T00:00:00.000Z");
  assert.equal(projectItem({ ...item, received_at: "2026-01-03T00:00:00.000Z" }).waiting_since, "2026-01-03T00:00:00.000Z");
  assert.equal(projectItem({ ...item, received_at: "" }).waiting_since, "2026-01-02T00:00:00.000Z");
});

test("slide context is carried only for a position that exists", () => {
  const slide = { index: 2, total: 3, uncounted: false, id: "s2", heading: "H", text: "T" };
  assert.deepEqual(slideContext(slide), slide);
  assert.deepEqual(slideContext({ total: 0, uncounted: true, index: null, id: 4 }), {
    index: null, total: 0, uncounted: true, id: null, heading: null, text: null
  });
  for (const bad of [null, "s", {}, { total: -1 }, { total: 3, index: 4 }, { total: 3, index: 0 }, { total: 3, uncounted: true, index: 1 }]) {
    assert.equal(slideContext(bad), null);
  }
});

test("the projection has these keys, fresh copies of the classes, and one page per group", () => {
  const review = { id: "r1", items: [anItem(), anItem({ state: STATE.DRAFT, kind: KIND.COMMENT })], generated_at: AT };
  const got = projectReview(review);
  assert.deepEqual(Object.keys(got), ["schema", "generated_at", "review", "field_classes", "intent_fields", "counts", "pages"]);
  assert.deepEqual(got.review, { id: "r1", agent_session_id: "legacy", started_at: null, ended_at: null, notes: false });
  assert.deepEqual(got.counts, { total: 2, draft: 1, ready: 1, handled: 0, not_handled: 0 });
  assert.deepEqual(countItems(review), got.counts);
  assert.deepEqual(Object.keys(got.pages[0] ?? {}), [
    "key", "origin", "path", "title", "source_hint", "linked_file", "file_origin_seen", "items"
  ]);
  assert.notEqual(got.field_classes, PROJECTED_FIELD_CLASS);
  assert.notEqual(got.intent_fields, INTENT_FIELDS);
  assert.equal(stringifyReview(got), JSON.stringify(got, null, 2) + "\n");
  assert.match(projectReview({ id: "r1", items: [] }).generated_at, /^\d{4}-\d\d-\d\dT/);
});

test("an item in no known state counts only in the total", () => {
  const odd: Item = { ...anItem() };
  Reflect.set(odd, "state", "total");
  assert.deepEqual(countItems({ items: [odd] }), { total: 1, draft: 0, ready: 0, handled: 0, not_handled: 0 });
});

test("a linked page names its mapped file and never the page's own claim", () => {
  const item = anItem({ page_path: "/.lahe-source/a.md", source_hint: "claimed.md" });
  const [page] = projectReview({ id: "r", items: [item], linked_files: { "/.lahe-source/a.md": "/repo/a.md" } }).pages;
  assert.deepEqual(page?.source_hint, { known: true, path: "/repo/a.md" });
  assert.equal(page.linked_file, "/repo/a.md");
  const [unmapped] = projectReview({ id: "r", items: [item], source_hint: "review.md" }).pages;
  assert.deepEqual(unmapped?.source_hint, { known: false, path: null });
  assert.equal(unmapped.linked_file, null);
});

test("a partly malformed stored record still projects and still copies", () => {
  const odd: Item = { ...anItem() };
  const stored: Record<string, unknown> = {
    context: { quote: 7, subject: "not an object", slide: { total: "2" } },
    region: { ref: { ordinal: "first", stamp: 4 }, label: ["a"] },
    after_history: [null, "x", { rev: "1", after: 3 }],
    thread: [{ rev: 1 }],
    reply: { files: "a.md" },
    new_blocks: "none",
    choice: null,
    source_hint: 12
  };
  for (const [key, value] of Object.entries(stored)) Reflect.set(odd, key, value);
  const got = projectItem(odd);
  assert.equal(got.quote, "7");
  assert.deepEqual(got.region?.ordinal, { index: 1, of: 1 });
  assert.deepEqual(got.after_history, [{ rev: null, after: "3", after_html: null, at: null }]);
  assert.deepEqual(got.reply?.files, []);
  assert.equal(got.new_blocks, null);
  assert.equal(projectReview({ id: "r", items: [odd] }).counts.total, 1);
});
