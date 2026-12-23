/*
 * read-when: Changing how the Library reads, searches or builds its list, or when its work grows with the number of reviews.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { createListReader } from "../../../../src/browser/library-page/list-reader.ts";
import { initialState, withFetch, withQuery } from "../../../../src/browser/library-page/state.ts";
import type { Library } from "../../../../src/browser/library-page/library.ts";
import { build, searchLibrary } from "../../../../src/browser/library-page/view-model.ts";
import type { LibraryView, SearchHits } from "../../../../src/browser/library-page/view-model.ts";
import { BIG_NOW, bigList } from "./support/big-list.ts";
import type { BigOptions } from "./support/big-list.ts";

const SHAPES: readonly (readonly [string, BigOptions])[] = [
  ["171 sessions", { reviews: 7200, sessions: 171, legacy: 1800 }],
  ["one session", { reviews: 7200, sessions: 1, legacy: 0 }],
  ["7,200 sessions of one", { reviews: 7200, sessions: 7200, legacy: 0 }]
];

async function library(text: string, nextTask: () => Promise<void> = () => Promise.resolve()): Promise<Library> {
  const read = await createListReader(nextTask).read(text);
  assert.ok(read.kind === "new");
  return read.library;
}

const pieces = (view: LibraryView): number => view.sections.flatMap((s) => s.cards).reduce((sum, c) => sum + 1 + c.rows.length, 0);

function search(t: TestContext, made: Library, query: string, earlier: SearchHits | null): { readonly hits: SearchHits; readonly tests: number } {
  const includes = t.mock.method(String.prototype, "includes");
  const hits = searchLibrary(made, query, earlier);
  const tests = includes.mock.callCount();
  includes.mock.restore();
  return { hits, tests };
}

for (const [name, shape] of SHAPES) {
  const text = JSON.stringify(bigList(shape));

  test(name + ": the list is read in slices, and the same text is not parsed again", async (t) => {
    let tasks = 0;
    const reader = createListReader(() => {
      tasks += 1;
      return Promise.resolve();
    });
    await reader.read(text);
    assert.ok(tasks >= 14, String(tasks));
    const parse = t.mock.method(JSON, "parse");
    assert.deepEqual(await reader.read(text), { kind: "same" });
    assert.equal(parse.mock.callCount(), 0);
  });

  test(name + ": a build at rest makes at most 60 pieces, one date formatter and 3 times a piece", async (t) => {
    const made = await library(text);
    const state = withFetch(initialState(), { ok: true });
    const formatters = t.mock.method(Intl, "DateTimeFormat");
    const worded = t.mock.method(Intl.DateTimeFormat.prototype, "formatToParts");
    const view = build(made, state, BIG_NOW, { timeZone: "Europe/Paris" });
    assert.ok(pieces(view) <= 60 && pieces(view) > 0, String(pieces(view)));
    assert.equal(view.unfinished, true);
    assert.ok(formatters.mock.callCount() <= 1, String(formatters.mock.callCount()));
    assert.ok(worded.mock.callCount() <= 3 * pieces(view), String(worded.mock.callCount()));
  });

  test(name + ": a search letter tests each review and card once per word, then only the hits", async (t) => {
    const made = await library(text);
    const first = search(t, made, "b", null);
    assert.ok(first.tests <= made.byReview.size + made.cards.length, String(first.tests));
    const view = build(made, withQuery(withFetch(initialState(), { ok: true }), "b"), BIG_NOW, { timeZone: "UTC" }, first.hits);
    assert.ok(pieces(view) <= 60, String(pieces(view)));
    const hits = [...first.hits.byCard.values()].reduce((sum, reviews) => sum + reviews.length, 0);
    const second = search(t, made, "br", first.hits);
    assert.ok(second.tests <= hits + first.hits.byCard.size, String(second.tests) + " tests for " + String(hits) + " hits");
  });
}

test("one agent's time moving reads one session's reviews, whatever the size of the list", async (t) => {
  const list = bigList();
  const reader = createListReader(() => Promise.resolve());
  await reader.read(JSON.stringify({ ...list, stamp: "a.1" }));
  const one = list.sessions[0];
  assert.ok(one);
  const watching = { session: one.id, name: "worker", state: "working", last_active: new Date(BIG_NOW).toISOString() };
  const changed = { ...one, watching, reviews: [], gone_reviews: [] };
  const lowered = t.mock.method(String.prototype, "toLowerCase");
  const read = await reader.read(JSON.stringify({ ...list, stamp: "a.2", since: "a.1", sessions: [changed], gone: [] }));
  const calls = lowered.mock.callCount();
  lowered.mock.restore();
  assert.ok(read.kind === "new");
  assert.equal(read.library.byReview.size, 7200);
  assert.ok(calls <= one.reviews.length + 1, String(calls) + " for " + String(one.reviews.length) + " reviews");
});

test("the generated list is the size it says, with 1,800 reviews from before sessions", () => {
  const made = bigList();
  assert.equal(made.sessions.length, 171);
  assert.equal(made.sessions.reduce((sum, s) => sum + s.reviews.length, 0), 7200);
  assert.equal(made.sessions.at(-1)?.reviews.length, 1800);
});
