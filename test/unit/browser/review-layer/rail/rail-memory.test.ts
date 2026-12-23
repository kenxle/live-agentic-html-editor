/*
 * read-when: A test of what the rail remembers for a review fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { createRailMemory } from "../../../../../src/browser/review-layer/rail/rail-memory.ts";
import { createPreferences } from "../../../../../src/browser/review-layer/storage/preferences.ts";
import type { RailPreferences } from "../../../../../src/browser/review-layer/storage/preferences.ts";
import { deniedStorage, fakeStorage } from "../support/fake-storage.ts";

const REVIEW = "review-a";
const KEY = "lahe.ui.v1:" + REVIEW;
const FRESH: RailPreferences = { collapsed: false, pill: null, width: null, present: false, cards: {}, filter: "all" };

test("a new review starts with everything at its default, and another review's choices are its own", () => {
  const storage = fakeStorage();
  const memory = createRailMemory(createPreferences(storage), REVIEW);
  assert.deepEqual(memory.read(), FRESH);
  memory.change({ collapsed: true });
  assert.deepEqual(JSON.parse(storage.values.get(KEY) ?? ""), { ...FRESH, collapsed: true });
  assert.equal(createRailMemory(createPreferences(storage), REVIEW).read().collapsed, true);
  assert.equal(createRailMemory(createPreferences(storage), "review-b").read().collapsed, false);
});

test("a change to one setting keeps every other one, the pill's corner among them", () => {
  const storage = fakeStorage();
  const pill = { h: "left", x: 40, v: "top", y: 60 } as const;
  createPreferences(storage).writeUiPreferences(REVIEW, { ...FRESH, pill, width: 520, filter: "edits", cards: { itm_a: true } });
  createRailMemory(createPreferences(storage), REVIEW).change({ present: true });
  assert.deepEqual(JSON.parse(storage.values.get(KEY) ?? ""), {
    ...FRESH,
    pill,
    width: 520,
    filter: "edits",
    cards: { itm_a: true },
    present: true
  });
});

test("the stored choices are read once, and one change is one write", () => {
  const storage = fakeStorage();
  const memory = createRailMemory(createPreferences(storage), REVIEW);
  memory.read();
  memory.read();
  memory.change({ width: 400 });
  memory.change({ width: 500 });
  assert.equal(storage.reads.length, 1);
  assert.equal(storage.writes.length, 2);
  assert.equal(memory.read().width, 500);
});

test("storage that refuses, or holds junk, costs the memory and never the rail", () => {
  const denied = createRailMemory(createPreferences(deniedStorage()), REVIEW);
  assert.deepEqual(denied.read(), FRESH);
  denied.change({ collapsed: true });
  assert.equal(denied.read().collapsed, true, "the choice still holds in this window");
  assert.deepEqual(createRailMemory(createPreferences(fakeStorage({ [KEY]: "{not json" })), REVIEW).read(), FRESH);
});

test("a rail with no store or no review remembers for as long as it lives", () => {
  const storage = fakeStorage();
  for (const memory of [createRailMemory(null, REVIEW), createRailMemory(createPreferences(storage), null)]) {
    memory.change({ filter: "comments" });
    assert.equal(memory.read().filter, "comments");
  }
  assert.deepEqual([storage.reads, storage.writes], [[], []]);
});
