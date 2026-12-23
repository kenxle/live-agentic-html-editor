/*
 * read-when: Changing where a comment box opens, or when these tests fail.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { RAIL_ROOM_DEFAULT, cornerFor, railRoomOf } from "../../../../../src/browser/review-layer/review/box-place.ts";
import type { PlaceFacts } from "../../../../../src/browser/review-layer/review/box-place.ts";

const PASSAGE = { top: 100, right: 260, bottom: 120, left: 60 };

function corner(extra: Partial<PlaceFacts>): { top: number; left: number } {
  return cornerFor({
    passage: PASSAGE,
    columnRight: 600,
    editBar: null,
    railRoom: RAIL_ROOM_DEFAULT,
    viewport: { width: 1280, height: 800 },
    ...extra
  });
}

test("the box opens in the gutter beside the passage's block when it fits before the rail", () => {
  assert.deepEqual(corner({}), { top: 100, left: 614 });
});

test("with no room beside, it opens under the passage, and above it near the foot of the window", () => {
  assert.deepEqual(corner({ columnRight: 900 }), { top: 130, left: 60 });
  const low = { top: 700, right: 260, bottom: 720, left: 60 };
  assert.deepEqual(corner({ passage: low, columnRight: 900 }), { top: 520, left: 60 });
});

test("it stays clear of the rail and inside the window, with or without a passage", () => {
  assert.equal(corner({ passage: { ...PASSAGE, left: 1200 }, columnRight: 1250 }).left, 1280 - 288 - 16 - 340);
  assert.equal(corner({ passage: { ...PASSAGE, left: -40, top: -300, bottom: -280 }, columnRight: null }).left, 16);
  assert.equal(corner({ passage: { ...PASSAGE, top: -300, bottom: -280 }, columnRight: null }).top, 16);
  assert.deepEqual(corner({ passage: null, columnRight: null }), { top: 24, left: 24 });
});

test("a box that would land on the edit bar moves below it", () => {
  const bar = { top: 90, right: 800, bottom: 130, left: 600 };
  assert.equal(corner({ editBar: bar }).top, 140);
  assert.equal(corner({ editBar: { ...bar, left: 1000, right: 1100 } }).top, 100);
});

test("with no page the rail takes its old room", () => {
  assert.equal(railRoomOf(null, null), RAIL_ROOM_DEFAULT);
});
