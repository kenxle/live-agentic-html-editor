/*
 * read-when: Changing src/browser/library-page/list-reader.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { createListReader } from "../../../../src/browser/library-page/list-reader.ts";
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
