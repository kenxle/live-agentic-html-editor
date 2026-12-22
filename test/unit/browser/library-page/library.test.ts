/*
 * read-when: Changing src/browser/library-page/library.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { NOTICE, readInSlices, readLibrary, splitReviews } from "../../../../src/browser/library-page/library.ts";
import type { Library, LibraryCard } from "../../../../src/browser/library-page/library.ts";
import { DAY, NOW, freshList, read, reviewIn, sessionIn } from "./support/list.ts";
import type { RawList } from "./support/list.ts";

function cardOf(library: Library, id: string): LibraryCard {
  const card = library.cards.find((c) => c.id === id);
  assert.ok(card, "no card " + id);
  return card;
}

test("only an object with a sessions array is a list", () => {
  for (const value of [null, undefined, 3, "x", [], {}, { sessions: {} }, { sessions: null }]) {
    assert.equal(readLibrary(value), null, JSON.stringify(value));
  }
  assert.deepEqual(readLibrary({ sessions: [] })?.cards, []);
});

test("a session or review with no id, or an id already read, is left out", () => {
  const library = read({
    sessions: [
      null,
      7,
      { name: "no id" },
      { id: "", reviews: [{ id: "r_lost" }] },
      { id: "a", reviews: [null, {}, { id: "" }, { id: "r1" }, { id: "r1" }] },
      { id: "a", reviews: [{ id: "r_twice" }] },
      { id: "b", reviews: [{ id: "r1" }, { id: "r2" }] },
      { id: "c" }
    ]
  });
  assert.deepEqual(library.cards.map((c) => c.id), ["a", "b", "c"]);
  assert.deepEqual(library.cards.map((c) => c.reviews.map((r) => r.review.id)), [["r1"], ["r2"], []]);
  assert.deepEqual([...library.byReview.keys()], ["r1", "r2"]);
});

test("a missing or wrongly typed field reads as empty, and never throws", () => {
  const library = read({
    attached: 5,
    launch: "yes",
    sessions: [
      {
        id: "a",
        name: 4,
        projects: "x",
        watching: "y",
        away: [],
        reviews: [
          { id: "r1", title: 3, waiting: "2", total: null, starred: "yes", pages: {}, folded_from: 1, request: [], openable: "later", kind: "new", fold_kind: "x" }
        ]
      }
    ]
  });
  const entry = library.byReview.get("r1");
  assert.ok(entry);
  const review = entry.review;
  assert.deepEqual(
    [review.title, review.waiting, review.total, review.starred, review.pages, review.folded_from, review.request, review.openable, review.kind, review.fold_kind],
    [null, 0, 0, false, [], [], null, "yes", "static", null]
  );
  assert.equal(entry.session.watching, null);
  assert.equal(entry.session.away, null);
  assert.equal(library.attached, null);
  assert.equal(library.launchesDirectly, false);
});

test("an unknown request state is no request, and an unknown expiry reason is none", () => {
  const library = read({
    sessions: [{ id: "a", reviews: [{ id: "r1", request: { id: "q", state: "lost" } }, { id: "r2", request: { id: "q", state: "expired", reason: "moon" } }] }]
  });
  assert.equal(library.byReview.get("r1")?.review.request, null);
  assert.equal(library.byReview.get("r2")?.review.request?.reason, null);
});

test("one card per session, in the list's order, and legacy gives one per project", () => {
  const list: RawList = freshList();
  const legacy = sessionIn(list, "legacy");
  const base = reviewIn(list, "r_legacy");
  legacy.reviews = [
    { ...base, id: "r_lbeta", project: "beta", last: new Date(NOW - 1000).toISOString() },
    { ...base, id: "r_lalpha1", project: "alpha", last: new Date(NOW - 2 * DAY).toISOString() },
    { ...base, id: "r_lalpha2", project: "alpha", last: new Date(NOW - DAY).toISOString() },
    { ...base, project: null }
  ];
  const library = read(list);
  const ids = library.cards.map((c) => c.id);
  assert.deepEqual(ids.slice(ids.indexOf("legacy:beta")), ["legacy:beta", "legacy:alpha", "legacy"]);
  assert.deepEqual(cardOf(library, "legacy:alpha").projects, ["alpha"]);
  assert.deepEqual(cardOf(library, "legacy").projects, []);
  assert.equal(cardOf(library, "legacy:alpha").last, new Date(NOW - DAY).toISOString(), "a legacy card's last is its reviews' newest");
});

test("pre-session reviews get one card per project, each saying it is from before sessions", () => {
  const list = freshList();
  const legacy = sessionIn(list, "legacy");
  legacy.reviews = [{ ...reviewIn(list, "r_legacy"), id: "r_lalpha", project: "alpha" }, reviewIn(list, "r_legacy")];
  const library = read(list);
  assert.equal(cardOf(library, "legacy:alpha").title, "alpha, from before sessions");
  assert.equal(cardOf(library, "legacy").title, "Reviews from before sessions", "no project keeps the plain title");
  assert.deepEqual(cardOf(library, "legacy:alpha").reviews.map((r) => r.review.id), ["r_lalpha"]);
  assert.equal(cardOf(library, "legacy:alpha").session.title, "Reviews from before sessions", "the undivided session keeps its own");
});

test("an unnamed card is named after the review it started on", () => {
  assert.equal(cardOf(read(freshList()), "s_old3").title, 'Unnamed session, started on "Page Five"');
  assert.equal(cardOf(read({ sessions: [{ id: "a", reviews: [] }] }), "a").title, 'Unnamed session, started on "a"');
});

test("the legacy card is not called a session", () => {
  const card = cardOf(read(freshList()), "legacy");
  assert.equal(card.title, "Reviews from before sessions");
  assert.equal(card.session.legacy, true);
  assert.equal(cardOf(read(freshList()), "s_coach").session.legacy, false);
});

test("the notices of a review come from the review and the list alone", () => {
  const list = freshList();
  const bits = (id: string): number => read(list).byReview.get(id)?.notices ?? -1;
  assert.equal(bits("r_mounted"), 0);
  assert.equal(bits("r_badsession"), NOTICE.UNREADABLE);
  assert.equal(bits("r_deleted"), NOTICE.MISSING);
  assert.equal(bits("r_wt_gone"), NOTICE.WORKTREE);
  assert.equal(bits("r_legacy"), NOTICE.LEGACY_PICKUP);
  assert.equal(bits("r_dev"), NOTICE.DEV_SERVER);
  reviewIn(list, "r_wt_gone")["openable"] = "yes";
  reviewIn(list, "r_wt_gone")["moved"] = true;
  assert.equal(bits("r_wt_gone"), NOTICE.WORKTREE_READONLY | NOTICE.MOVED);
  list.attached = null;
  assert.equal(bits("r_dev"), NOTICE.NEEDS_AGENT | NOTICE.DEV_SERVER);
  Object.assign(reviewIn(list, "r_dev"), { openable: "missing", unreadable: true, moved: true });
  assert.equal(bits("r_dev"), NOTICE.UNREADABLE | NOTICE.MISSING);
});

test("search text is made when the list is read: the review's and the card's", () => {
  const list = freshList();
  Object.assign(reviewIn(list, "r_brief"), { custom_name: "Zebra" });
  const library = read(list);
  assert.equal(library.byReview.get("r_brief")?.searchText, "zebra\nfeature brief: coach activity\nfeature brief: coach activity\nbrief.html\ndocs\n~/projects/alpha/docs\nalpha");
  assert.equal(cardOf(library, "s_coach").searchText, "coach activity\ncoach activity");
});

test("splitReviews puts each review in one group and keeps the order", () => {
  const library = read(freshList());
  const card = cardOf(library, "s_coach");
  assert.deepEqual(card.split.needsYou?.reviews.map((r) => r.review.id), ["r_brief"]);
  assert.deepEqual(card.split.others?.reviews.map((r) => r.review.id), ["r_spec", "r_notes", "r_mounted"]);
  assert.deepEqual(card.split.missing.map((r) => r.review.id), ["r_deleted"]);
  assert.equal(card.split.needsYou.waiting, 3);
  const starred = splitReviews(card.reviews, (r) => r.id === "r_mounted");
  assert.deepEqual(starred.needsYou?.reviews.map((r) => r.review.id), ["r_brief", "r_mounted"]);
  const none = splitReviews([], () => true);
  assert.deepEqual([none.needsYou, none.others, none.missing], [null, null, []]);
});

test("a group carries its newest time and the notices every one of its reviews has", () => {
  const library = read({
    sessions: [
      {
        id: "a",
        reviews: [
          { id: "r1", last: "2026-09-01T00:00:00Z", unreadable: true, moved: true },
          { id: "r2", last: "2026-09-03T00:00:00Z", moved: true }
        ]
      }
    ]
  });
  const group = library.cards[0]?.split.others;
  assert.equal(group?.newest, "2026-09-03T00:00:00Z");
  assert.equal(group.newestMs, Date.parse("2026-09-03T00:00:00Z"));
  assert.equal(group.sharedNotices, NOTICE.MOVED);
});

test("projects is every project any session names, once, sorted", () => {
  const library = read({ sessions: [{ id: "a", projects: ["zeta", "beta"] }, { id: "b", projects: ["beta", "alpha", 4] }] });
  assert.deepEqual(library.projects, ["alpha", "beta", "zeta"]);
});

test("reading in slices yields after every n reviews at most, wherever that falls, and gives the same library", () => {
  const touched = new Set<string>();
  const review = (id: string): object => ({
    get id() {
      touched.add(id);
      return id;
    }
  });
  const sessions = [
    { id: "a", reviews: [1, 2, 3, 4, 5].map((n) => review("a" + String(n))) },
    { id: "b", reviews: [1, 2, 3, 4].map((n) => review("b" + String(n))) }
  ];
  const slices = readInSlices({ sessions }, 2);
  const sizes: number[] = [];
  let seen = 0;
  let step = slices.next();
  while (step.done !== true) {
    sizes.push(touched.size - seen);
    seen = touched.size;
    step = slices.next();
  }
  sizes.push(touched.size - seen);
  assert.ok(sizes.every((size) => size <= 2), sizes.join(","));
  assert.ok(sizes.length >= 5, sizes.join(","));
  assert.deepEqual(step.value, readLibrary({ sessions }));
  assert.equal(readInSlices(7, 2).next().done, true);
});
