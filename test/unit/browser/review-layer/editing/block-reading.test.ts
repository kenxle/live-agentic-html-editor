/*
 * read-when: Changing what an edit reads off a block, or when these tests fail.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { hasWords, versionOf } from "../../../../../src/browser/review-layer/editing/block-reading.ts";

test("a block is read the way it renders, without anything Lahe added", () => {
  const read = versionOf({ innerHTML: 'Warm up  for <span data-lahe="wrap">ten</span> minutes.' });
  assert.equal(read.text, "Warm up for ten minutes.");
  assert.equal(read.html, "Warm up for ten minutes.");
});

test("a break the reviewer typed is read in every shape an engine writes it", () => {
  assert.equal(versionOf({ innerHTML: "Hello<p>&nbsp;world.</p>" }).text, "Hello\n\nworld.");
  assert.equal(versionOf({ innerHTML: "Hello<br>&nbsp;world." }).text, "Hello\nworld.");
  assert.equal(versionOf({ innerHTML: "Hello world.<p>Second para.</p>" }).text, "Hello world.\n\nSecond para.");
});

test("a source's own line wrapping is no break", () => {
  assert.equal(versionOf({ innerHTML: "Hello\n      world." }).text, "Hello world.");
});

test("an empty block has empty words, not none", () => {
  assert.deepEqual(versionOf({ innerHTML: "" }), { text: "", html: "" });
});

test("spaces of any kind are not words", () => {
  for (const textContent of ["", " \n\t", "\u00a0", "\u200b"]) assert.equal(hasWords({ textContent }), false);
  assert.equal(hasWords({ textContent: "\u00a0a" }), true);
});
