/*
 * read-when: Changing src/browser/review-layer/storage/merge.ts, how browser storage and the store reconcile, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { CONTENT_FIELDS, REASON, mergeItem, mergeLists } from "../../../../../src/browser/review-layer/storage/merge.ts";
import { KIND, STATE } from "../../../../../src/contract/record.ts";
import type { Item } from "../../../../../src/contract/record.ts";
import { bumpRev } from "../../../../../src/domain/item-revisions.ts";
import { isClosedByReviewer } from "../../../../../src/domain/item-status.ts";
import { closeItem } from "../../../../../src/domain/lifecycle.ts";
import { createFixtures } from "../../../../support/data/record-fixtures.ts";
import { anItem, folded } from "../../../domain/support/items.ts";

const RUN_KEYS = ["new_blocks", "anchor_after_html", "anchor_tag_after", "placement"] as const;

function comment(overrides: Partial<Item> = {}): Item {
  return { ...anItem({ id: "itm_1", kind: KIND.COMMENT, note: "tighten this paragraph" }), ...overrides };
}

test("the reasons and the content fields", () => {
  assert.deepEqual(REASON, {
    ONLY_BROWSER: "only_browser",
    ONLY_STORE: "only_store",
    BROWSER_NEWER_REV: "browser_newer_rev",
    STORE_NEWER_REV: "store_newer_rev",
    SAME_REV_ACKED: "same_rev_acknowledged",
    SAME_REV_UNACKED: "same_rev_unacknowledged"
  });
  assert.deepEqual(CONTENT_FIELDS, [
    "kind", "note", "change", "before", "after", "before_html", "after_html", "after_history", "region", "context",
    "page_origin", "page_path", "page_title", "page_seq", "source_hint", "thread", "updated_at", "new_blocks",
    "anchor_after_html", "anchor_tag_after", "placement", "choice"
  ]);
});

test("the browser wins on content for anything the helper has not acknowledged", () => {
  const stored = comment({ note: "what the helper has", after: "helper's copy" });
  const got = mergeItem({ ...stored, note: "what the reviewer just typed", after: "browser's copy" }, stored, false);
  assert.equal(got.item.note, "what the reviewer just typed");
  assert.equal(got.item.after, "browser's copy");
  assert.equal(got.reason, REASON.SAME_REV_UNACKED);
});

test("the store wins on lifecycle at the same revision", () => {
  const stored = comment({ state: STATE.HANDLED });
  const got = mergeItem({ ...stored, state: STATE.READY, note: "local words" }, stored, false);
  assert.equal(got.item.state, "handled");
  assert.equal(got.item.note, "local words");
});

test("a stale revision cannot retire a current one: the reword-offline case", () => {
  const stored = comment({ state: STATE.HANDLED, after: "the agent's version" });
  const browser = bumpRev(comment({ after: "the agent's version" }), { after: "the reviewer's rewording" });
  const got = mergeItem(browser, stored, false);
  assert.equal(got.item, browser);
  assert.equal(got.reason, REASON.BROWSER_NEWER_REV);
});

test("an acknowledged browser copy does not overwrite the store's content", () => {
  const stored = comment({ state: STATE.HANDLED, note: "the words the helper stored" });
  const got = mergeItem({ ...stored, note: "a stale local copy" }, stored, true);
  assert.equal(got.item.note, "the words the helper stored");
  assert.equal(got.reason, REASON.SAME_REV_ACKED);
});

test("a store revision ahead of the browser wins outright, acknowledged or not", () => {
  const browser = comment();
  const stored = bumpRev(browser, { after: "another window moved it on" });
  for (const acknowledged of [true, false]) {
    const got = mergeItem(browser, stored, acknowledged);
    assert.equal(got.item, stored);
    assert.equal(got.reason, REASON.STORE_NEWER_REV);
  }
});

test("an item only one side has comes back untouched, and two nothings are an error", () => {
  const only = comment();
  assert.deepEqual(mergeItem(only, null, false), { item: only, reason: REASON.ONLY_BROWSER });
  assert.deepEqual(mergeItem(null, only, false), { item: only, reason: REASON.ONLY_STORE });
  assert.throws(() => mergeItem(null, null, false), { name: "TypeError", message: "mergeItem: at least one side must be an item" });
});

test("merging two different items is a loud error", () => {
  assert.throws(() => mergeItem(comment({ id: "itm_a" }), comment({ id: "itm_b" }), false), {
    message: "mergeItem: two different items (itm_a and itm_b)"
  });
});

test("a close at the same revision beats the store's older answer", () => {
  const answered = comment({
    state: STATE.NOT_HANDLED,
    reply: folded({ status: "not_handled", reason: "unclear" }),
    handled_not_on_page: true
  });
  for (const acknowledged of [true, false]) {
    const got = mergeItem(closeItem(answered), answered, acknowledged);
    assert.equal(got.item.state, "handled");
    assert.equal(got.item.closed_by, "reviewer");
    assert.equal(got.item.handled_not_on_page, false);
    assert.deepEqual(got.item.reply, answered.reply);
  }
});

test("a close survives a reload when both sides hold it", () => {
  const closed = closeItem(comment());
  assert.ok(isClosedByReviewer(mergeItem({ ...closed }, closed, true).item));
});

test("a store ahead of the close wins, because the close named an older wording", () => {
  const got = mergeItem(closeItem(comment()), bumpRev(comment(), { note: "actually, cut it" }), false);
  assert.equal(got.reason, REASON.STORE_NEWER_REV);
  assert.equal(got.item.state, "ready");
});

test("a list keeps the browser's order, then what only the store has, and asks which browser items are acknowledged", () => {
  const a = comment({ id: "itm_a" });
  const b = comment({ id: "itm_b", note: "local" });
  const c = comment({ id: "itm_c" });
  const got = mergeLists([a, b], [{ ...b, note: "stored" }, c], (item) => item === b);
  assert.deepEqual(got.items.map((item) => item.id), ["itm_a", "itm_b", "itm_c"]);
  assert.deepEqual(got.reasons, { itm_a: REASON.ONLY_BROWSER, itm_b: REASON.SAME_REV_ACKED, itm_c: REASON.ONLY_STORE });
  assert.equal(got.items[1]?.note, "stored");
  assert.ok(got.items.every((item) => !("acknowledged" in item)));
});

function run(browserBlocks: Item["new_blocks"], storeBlocks: Item["new_blocks"]): { readonly browser: Item; readonly store: Item } {
  const base = createFixtures({ seed: "merge" }).runItem();
  return {
    browser: { ...base, ...(browserBlocks === undefined ? {} : { new_blocks: browserBlocks }) },
    store: { ...base, ...(storeBlocks === undefined ? {} : { new_blocks: storeBlocks }) }
  };
}

const THREE = [{ tag: "p", html: "One" }, { tag: "p", html: "Two" }, { tag: "p", html: "Three" }];

test("at the same revision, unacknowledged, the browser's run wins whether it grew or shrank", () => {
  for (const [mine, theirs] of [[THREE, THREE.slice(0, 1)], [THREE.slice(0, 1), THREE]]) {
    const { browser, store } = run(mine, theirs);
    const got = mergeItem(browser, store, false);
    assert.equal(got.reason, REASON.SAME_REV_UNACKED);
    assert.deepEqual(got.item.new_blocks, mine);
  }
});

test("the browser's tag change and anchor markup win too", () => {
  const { browser, store } = run(THREE, THREE);
  const got = mergeItem(
    { ...browser, anchor_tag_after: "h2", anchor_after_html: "Browser words" },
    { ...store, anchor_tag_after: null, anchor_after_html: "Store words" },
    false
  ).item;
  assert.equal(got.anchor_tag_after, "h2");
  assert.equal(got.anchor_after_html, "Browser words");
});

test("a browser copy with no run fields leaves none behind from the store", () => {
  const { browser, store } = run(THREE, THREE);
  const bare: Item = { ...browser };
  for (const key of RUN_KEYS) Reflect.deleteProperty(bare, key);
  const got = mergeItem(bare, store, false).item;
  for (const key of RUN_KEYS) assert.equal(Object.hasOwn(got, key), false, key);
});

test("a later helper revision wins over an acknowledged browser copy", () => {
  const { browser, store } = run([{ tag: "p", html: "Browser" }], [{ tag: "p", html: "Helper" }]);
  const later = bumpRev(store, { new_blocks: [{ tag: "p", html: "Helper later" }] });
  const got = mergeItem(browser, later, true);
  assert.equal(got.reason, REASON.STORE_NEWER_REV);
  assert.deepEqual(got.item.new_blocks, [{ tag: "p", html: "Helper later" }]);
});
