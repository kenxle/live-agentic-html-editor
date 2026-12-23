/*
 * read-when: Changing src/browser/library-page/list-reader.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import type { Library } from "../../../../src/browser/library-page/library.ts";
import { createListReader } from "../../../../src/browser/library-page/list-reader.ts";
import type { ListReader } from "../../../../src/browser/library-page/list-reader.ts";
import { bigList } from "./support/big-list.ts";

function tasks(): { count: number; readonly next: () => Promise<void> } {
  const made = {
    count: 0,
    next: (): Promise<void> => {
      made.count += 1;
      return Promise.resolve();
    }
  };
  return made;
}

test("the same text again is not parsed or read", async (t) => {
  const reader = createListReader(tasks().next);
  const text = JSON.stringify({ sessions: [{ id: "a", reviews: [{ id: "r1" }] }] });
  const first = await reader.read(text);
  assert.equal(first.kind, "new");
  const parse = t.mock.method(JSON, "parse");
  assert.deepEqual(await reader.read(text), { kind: "same" });
  assert.equal(parse.mock.callCount(), 0);
});

test("other text is read in slices of 500 reviews, a task between, and answers the whole library", async () => {
  const made = tasks();
  const reader = createListReader(made.next);
  const read = await reader.read(JSON.stringify(bigList({ reviews: 1700, sessions: 3, legacy: 0 })));
  assert.ok(read.kind === "new");
  assert.equal(read.library.byReview.size, 1700);
  assert.equal(made.count, 3);
});

test("text that is not JSON, or not a list, is unreadable, and the last good text is still remembered", async () => {
  const reader = createListReader(tasks().next);
  const good = '{"sessions":[]}';
  await reader.read(good);
  assert.deepEqual(await reader.read("{"), { kind: "unreadable" });
  assert.deepEqual(await reader.read('{"sessions":3}'), { kind: "unreadable" });
  assert.deepEqual(await reader.read(good), { kind: "same" });
});

const NONE = { attached: null, notice: null, state_dir: null, launch: { direct: false, host: null } };
const reviewIn = (id: string): object => ({ id, display_name: id, last: "2026-01-01T00:00:00.000Z" });
const sessionOf = (id: string, ids: readonly string[]): object => ({ id, projects: [], last: "2026-01-01T00:00:00.000Z", reviews: ids.map(reviewIn) });
const wholeText = (stamp: string, over: object = {}): string =>
  JSON.stringify({ ...NONE, stamp, sessions: [sessionOf("s_1", ["r_1"]), sessionOf("s_2", ["r_2"])], ...over });
const changeText = (since: string, stamp: string, sessions: readonly object[] = [], over: object = {}): string =>
  JSON.stringify({ ...NONE, stamp, since, sessions: sessions.map((one) => ({ ...one, gone_reviews: [] })), gone: [], ...over });

async function libraryOf(reader: ListReader, text: string): Promise<Library> {
  const read = await reader.read(text);
  assert.ok(read.kind === "new", read.kind);
  return read.library;
}

test("the stamp held is the last one a list or its changes carried, and none before", async () => {
  const reader = createListReader(tasks().next);
  assert.equal(reader.stamp(), null);
  await reader.read(wholeText("a.1"));
  assert.equal(reader.stamp(), "a.1");
  assert.deepEqual(await reader.read(changeText("a.1", "a.2")), { kind: "same" });
  assert.equal(reader.stamp(), "a.2");
  assert.deepEqual(await reader.read(changeText("a.1", "a.3")), { kind: "ask-whole" });
  assert.equal(reader.stamp(), "a.2");
  await reader.read('{"sessions":[]}');
  assert.equal(reader.stamp(), null);
});

test("changes make a new library, and the cards of a session that did not change are the ones already made", async () => {
  const reader = createListReader(tasks().next);
  const before = await libraryOf(reader, wholeText("a.1"));
  const after = await libraryOf(reader, changeText("a.1", "a.2", [sessionOf("s_2", ["r_3"])]));
  const card = (made: Library, id: string): unknown => made.cards.find((one) => one.id === id);
  assert.equal(card(after, "s_1"), card(before, "s_1"));
  assert.notEqual(card(after, "s_2"), card(before, "s_2"));
  assert.equal(after.byReview.get("r_1"), before.byReview.get("r_1"));
  assert.deepEqual([...after.byReview.keys()].sort(), ["r_1", "r_2", "r_3"]);
});

test("the cards are all made again when a live agent comes or goes", async () => {
  const reader = createListReader(tasks().next);
  const before = await libraryOf(reader, wholeText("a.1"));
  const attached = { session: "s_9", name: "indexer", watching: true, closed: false };
  const after = await libraryOf(reader, changeText("a.1", "a.2", [], { attached }));
  assert.notEqual(after.cards[0], before.cards[0]);
  const again = await libraryOf(reader, changeText("a.2", "a.3", [], { attached: { ...attached, name: "other" } }));
  assert.equal(again.cards[0], after.cards[0]);
});
