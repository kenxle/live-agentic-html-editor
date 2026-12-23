/*
 * read-when: Changing what one load of a page keeps for the next, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { createTabMemory, isBackForward } from "../../../../../src/browser/review-layer/review/reload/tab-memory.ts";
import { fakeTab } from "./fake-tab.ts";

interface Note {
  readonly words: string;
}

const memory = createTabMemory<Note>({
  key: "lahe.test.v1",
  version: 2,
  parse: (stored) => (typeof stored["words"] === "string" ? { words: stored["words"] } : null)
});

test("what is saved is stored in one shape and read once", () => {
  const win = fakeTab();
  assert.equal(memory.save(win, "review-1", { words: "hello" }), true);
  assert.equal(
    win.sessionStorage.getItem("lahe.test.v1"),
    JSON.stringify({ version: 2, exactHref: "http://a.test/doc.html", review: "review-1", words: "hello" })
  );
  assert.equal(memory.has(win), true);
  assert.deepEqual(memory.take(win, "review-1"), { words: "hello" });
  assert.equal(memory.has(win), false);
  assert.equal(memory.take(win, "review-1"), null);
});

test("another review, another address, another version and a back or forward give nothing", () => {
  const review = fakeTab();
  memory.save(review, "review-1", { words: "a" });
  assert.equal(memory.take(review, "review-2"), null);
  assert.equal(memory.has(review), false);

  const address = fakeTab();
  memory.save(address, "review-1", { words: "a" });
  address.location.href += "?x=1";
  assert.equal(memory.take(address, "review-1"), null);

  const version = fakeTab();
  version.sessionStorage.setItem(
    "lahe.test.v1",
    JSON.stringify({ version: 1, exactHref: version.location.href, review: "review-1", words: "a" })
  );
  assert.equal(memory.take(version, "review-1"), null);

  const back = fakeTab({ navigationType: "back_forward" });
  memory.save(back, "review-1", { words: "a" });
  assert.equal(isBackForward(back), true);
  assert.equal(memory.take(back, "review-1"), null);
});

test("a stored value that is not the shape asked for gives nothing", () => {
  for (const raw of ["{not json", "null", "3", '"text"', "[]", "{}"]) {
    const win = fakeTab();
    win.sessionStorage.setItem("lahe.test.v1", raw);
    assert.equal(memory.take(win, "review-1"), null, raw);
    assert.equal(memory.has(win), false, raw);
  }
});

test("a storage that refuses costs only the marker, and no window is quiet", () => {
  const win = fakeTab({ refuse: true });
  assert.equal(memory.save(win, "review-1", { words: "a" }), false);
  assert.equal(memory.take(win, "review-1"), null);
  assert.equal(memory.has(win), false);
  assert.doesNotThrow(() => {
    memory.forget(win);
  });
  assert.equal(memory.save({}, "review-1", { words: "a" }), false);
  assert.equal(memory.take({}, "review-1"), null);
  assert.equal(memory.save(fakeTab(), "", { words: "a" }), false);
});

test("a value longer than the limit is not stored, and takes the older one with it", () => {
  const small = createTabMemory<Note>({ key: "lahe.small.v1", version: 1, maxLength: 120, parse: () => ({ words: "" }) });
  const win = fakeTab();
  assert.equal(small.save(win, "review-1", { words: "a" }), true);
  assert.equal(small.save(win, "review-1", { words: "a".repeat(200) }), false);
  assert.equal(small.has(win), false);
});
