/*
 * read-when: Changing src/domain/library-changes.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import type { ChangedSession, ListedReview, ListedSession } from "../../../src/contract/library-list.ts";
import { applyChanges, reviewOrder, sessionOrder } from "../../../src/domain/library-changes.ts";

function review(id: string, last: string | null, over: Partial<ListedReview> = {}): ListedReview {
  return {
    id,
    title: id,
    display_name: id,
    file: null,
    folder: null,
    path_hint: null,
    project_path: null,
    fold_kind: null,
    project: null,
    last,
    waiting: 0,
    total: 0,
    counts_as_of: null,
    ended: false,
    retired: false,
    served_url: null,
    openable: "yes",
    kind: "static",
    starred: false,
    custom_name: null,
    unreadable: false,
    request: null,
    pages: [],
    folded_from: [],
    address: null,
    moved: false,
    ...over
  };
}

function session(id: string, last: string | null, reviews: ListedReview[]): ListedSession {
  return { id, name: id, name_from_page: false, custom_name: null, projects: [], watching: null, away: null, last, reviews };
}

function change(id: string, last: string | null, reviews: ListedReview[], gone: string[] = []): ChangedSession {
  return { ...session(id, last, reviews), gone_reviews: gone };
}

const ids = (list: readonly { readonly id: string }[]): string[] => list.map((one) => one.id);

test("reviews are newest first, then the higher id, and one with no time is last", () => {
  const made = [review("r_a", "2026-01-01"), review("r_c", null), review("r_b", "2026-02-01"), review("r_d", "2026-02-01")];
  assert.deepEqual(ids(made.sort(reviewOrder)), ["r_d", "r_b", "r_a", "r_c"]);
});

test("sessions are newest first, then the lower id", () => {
  const made = [session("s_b", "2026-01-01", []), session("s_c", null, []), session("s_a", "2026-01-01", []), session("s_d", "2026-02-01", [])];
  assert.deepEqual(ids(made.sort(sessionOrder)), ["s_d", "s_a", "s_b", "s_c"]);
});

test("a changed review is replaced, a new one added, a gone one dropped, and the order kept", () => {
  const held = [session("s_1", "2026-03-01", [review("r_3", "2026-03-01"), review("r_2", "2026-02-01"), review("r_1", "2026-01-01")])];
  const changed = change("s_1", "2026-04-01", [review("r_1", "2026-04-01", { waiting: 1 }), review("r_4", "2026-02-15")], ["r_3"]);
  const [after] = applyChanges(held, { sessions: [changed], gone: [] });
  assert.ok(after);
  assert.deepEqual(ids(after.reviews), ["r_1", "r_4", "r_2"]);
  assert.equal(after.reviews[0]?.waiting, 1);
  assert.equal(after.reviews[2], held[0]?.reviews[1]);
  assert.equal("gone_reviews" in after, false);
});

test("a session with only its own fields changed keeps its reviews, the same array", () => {
  const held = [session("s_1", "2026-03-01", [review("r_1", "2026-03-01")])];
  const changed = { ...change("s_1", "2026-03-01", []), name: "Renamed" };
  const [after] = applyChanges(held, { sessions: [changed], gone: [] });
  assert.equal(after?.name, "Renamed");
  assert.equal(after.reviews, held[0]?.reviews);
});

test("a session that did not change is the same object, and the sessions are put back in order", () => {
  const held = [session("s_1", "2026-03-01", []), session("s_2", "2026-02-01", [])];
  const after = applyChanges(held, { sessions: [change("s_3", "2026-05-01", []), change("s_2", "2026-04-01", [])], gone: [] });
  assert.deepEqual(ids(after), ["s_3", "s_2", "s_1"]);
  assert.equal(after[2], held[0]);
});

test("a session that left and came back is taken out first, so its old reviews do not stay", () => {
  const held = [session("s_1", "2026-03-01", [review("r_old", "2026-03-01")])];
  const [after] = applyChanges(held, { sessions: [change("s_1", "2026-04-01", [review("r_new", "2026-04-01")])], gone: ["s_1"] });
  assert.deepEqual(ids(after?.reviews ?? []), ["r_new"]);
});

test("a session that left is gone", () => {
  const held = [session("s_1", "2026-03-01", []), session("s_2", "2026-02-01", [])];
  assert.deepEqual(ids(applyChanges(held, { sessions: [], gone: ["s_1"] })), ["s_2"]);
});
