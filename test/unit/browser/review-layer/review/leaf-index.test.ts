/*
 * read-when: A test of whether a block's words are already elsewhere on the page fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { createLeafIndex } from "../../../../../src/browser/review-layer/review/leaf-index.ts";

interface Leaf {
  words: string;
  isConnected: boolean;
}

function leaf(words: string): Leaf {
  return { words, isConnected: true };
}

function made(leaves: readonly Leaf[]) {
  let walks = 0;
  const index = createLeafIndex<Leaf>(
    () => {
      walks += 1;
      return leaves;
    },
    (one) => one.words
  );
  return { index, walks: () => walks };
}

const NONE: ReadonlySet<Leaf> = new Set<Leaf>();

test("the page is walked at the first question, and once", () => {
  const { index, walks } = made([leaf("one"), leaf("two")]);
  index.wrote(() => assert.fail("nothing is asked about a write before the walk"));
  assert.equal(walks(), 0);
  assert.equal(index.holds("one", NONE), true);
  assert.equal(index.holds("three", NONE), false);
  assert.equal(walks(), 1);
});

test("a leaf is believed only while it is on the page and still says the words", () => {
  const gone = leaf("gone");
  const changed = leaf("before");
  const { index } = made([gone, changed]);
  assert.equal(index.holds("gone", NONE), true);
  gone.isConnected = false;
  changed.words = "after";
  assert.equal(index.holds("gone", NONE), false);
  assert.equal(index.holds("before", NONE), false);
});

test("a written leaf is found by its new words, and an excepted one is not counted", () => {
  const first = leaf("same");
  const { index } = made([first]);
  assert.equal(index.holds("same", new Set([first])), false);
  const second = leaf("same");
  index.wrote(() => [second]);
  assert.equal(index.holds("same", new Set([first])), true);
});
