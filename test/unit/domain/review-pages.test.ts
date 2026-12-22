/*
 * read-when: Changing src/domain/review-pages.ts, page grouping or the source a page names, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  LINKED_PAGE_PREFIX,
  isLinkedPage,
  movedHint,
  pageGroups,
  pageSourceFor,
  requireReview
} from "../../../src/domain/review-pages.ts";
import type { Item } from "../../../src/contract/record.ts";
import { anItem } from "./support/items.ts";

function at(origin: string, path: string, seq: number, overrides: Partial<Item> = {}): Item {
  return { ...anItem({ id: "i" + String(seq) }), page_origin: origin, page_path: path, page_seq: seq, ...overrides };
}

const FORMS = ["http://brief.docs.lahe.localhost:1483", "http://brief.docs.lahe.localhost", "http://brief.docs.lahe"];

test("review.json groups every spelling of one page into one group", () => {
  const groups = pageGroups(FORMS.map((origin, index) => at(origin, "/page.html", index + 1)), {});
  assert.equal(groups.length, 1);
  assert.equal(groups[0]?.items.length, 3);
});

test("an old port origin aliased to one spelling joins items made at another, and the group shows the new one", () => {
  const items = [at("http://127.0.0.1:61234", "/page.html", 1), at("http://brief.docs.lahe.localhost", "/page.html", 2)];
  const groups = pageGroups(items, { "http://127.0.0.1:61234": "http://brief.docs.lahe.localhost:1483" });
  assert.equal(groups.length, 1);
  assert.equal(groups[0]?.origin, "http://brief.docs.lahe.localhost:1483");
  assert.equal(groups[0].items[0]?.page_origin, "http://127.0.0.1:61234");
});

test("two dev servers serving one path are two groups", () => {
  assert.equal(pageGroups([at("http://localhost:3000", "/d", 1), at("http://localhost:4000", "/d", 2)]).length, 2);
});

test("a file visit joins the served visit, in either order, and the group shows the served address", () => {
  const file = at("file", "site/page.html", 1);
  const served = at("http://localhost:3000", "/site/page.html", 2);
  for (const items of [[file, served], [served, file]]) {
    const [group, extra] = pageGroups(items);
    assert.equal(extra, undefined);
    assert.equal(group?.origin, "http://localhost:3000");
    assert.equal(group.path, "/site/page.html");
    assert.equal(group.key, "http://localhost:3000|/site/page.html");
    assert.equal(group.file_origin_seen, true);
  }
});

test("a new group starts with these keys, and a known hint never loses to an unknown one", () => {
  const known = { known: true, path: "src/page.md" };
  const [group] = pageGroups([
    at("http://localhost:3000", "/p", 3, { page_title: null, source_hint: "a string hint" }),
    at("http://localhost:3000", "/p", 2, { page_title: "Second", source_hint: known }),
    at("http://localhost:3000", "/p", 4, { page_title: "Third", source_hint: { known: false } })
  ]);
  assert.deepEqual(Object.keys(group ?? {}), [
    "key",
    "origin",
    "path",
    "title",
    "first_seq",
    "arrival",
    "hint",
    "file_origin_seen",
    "items"
  ]);
  assert.equal(group?.title, "Second");
  assert.equal(group.first_seq, 2);
  assert.deepEqual(group.hint, known);
  assert.equal(group.file_origin_seen, false);
});

test("groups sort by first visit, and pages with no visit number come last in arrival order", () => {
  const groups = pageGroups([
    at("http://l", "/none", 1, { page_seq: null }),
    at("http://l", "/late", 9),
    at("http://l", "/early", 2),
    at("http://l", "/none-2", 1, { page_seq: null }),
    at("http://l", "/early-tie", 2)
  ]);
  assert.deepEqual(groups.map((group) => group.path), ["/early", "/early-tie", "/late", "/none", "/none-2"]);
});

test("a review that cannot be grouped is refused", () => {
  for (const value of [null, undefined, "r", 3]) {
    assert.throws(() => { requireReview(value); }, { name: "TypeError", message: "expected a review object" });
  }
  assert.throws(() => { requireReview({ items: [] }); }, { message: "review.id is required" });
  assert.throws(() => { requireReview({ id: "", items: [] }); }, { message: "review.id is required" });
  assert.throws(() => { requireReview({ id: "r", items: "nope" }); }, {
    message: "review.items must be an array; the projection groups items by page itself"
  });
  requireReview({ id: "r", items: [] });
});

test("any spelling that decodes under the linked prefix is a linked page", () => {
  assert.equal(LINKED_PAGE_PREFIX, "/.lahe-source/");
  assert.equal(isLinkedPage("/.lahe-source/a/b.md"), true);
  assert.equal(isLinkedPage("/%2Elahe-source/a"), true);
  assert.equal(isLinkedPage("/a/.lahe-source/"), false);
  assert.equal(isLinkedPage("/%E0%A4%A"), false);
  assert.equal(isLinkedPage(null), false);
});

test("a hint naming a moved file reads as its new place", () => {
  const review = { moved_hints: { "old.md": "new.md" } };
  assert.equal(movedHint(review, "old.md"), "new.md");
  assert.deepEqual(movedHint(review, { known: true, path: "old.md" }), { known: true, path: "new.md" });
  const other = { known: true, path: "kept.md" };
  assert.equal(movedHint(review, other), other);
  assert.equal(movedHint(review, null), null);
  assert.equal(movedHint({}, "old.md"), "old.md");
});

test("a linked page's source is the mapped file and nothing else; any other page falls back to the review's", () => {
  const hint = { known: true, path: "page-claim.md" };
  const review = { source_hint: "review.md", linked_files: { "/.lahe-source/a.md": "/repo/a.md", "/.lahe-source/e.md": "" } };
  assert.deepEqual(pageSourceFor(review, { path: "/.lahe-source/a.md", hint }), {
    linked: true,
    hint: { known: true, path: "/repo/a.md" }
  });
  assert.deepEqual(pageSourceFor(review, { path: "/.lahe-source/e.md", hint }), { linked: true, hint: null });
  assert.deepEqual(pageSourceFor(review, { path: "/.lahe-source/none.md", hint }), { linked: true, hint: null });
  assert.deepEqual(pageSourceFor(review, { path: "/p", hint }), { linked: false, hint });
  assert.deepEqual(pageSourceFor(review, { path: "/p", hint: null }), { linked: false, hint: "review.md" });
  assert.deepEqual(pageSourceFor({}, { path: "/p", hint: null }), { linked: false, hint: null });
  assert.deepEqual(pageSourceFor({ source_hint: "old.md", moved_hints: { "old.md": "new.md" } }, { path: "/p", hint: null }), {
    linked: false,
    hint: "new.md"
  });
});
