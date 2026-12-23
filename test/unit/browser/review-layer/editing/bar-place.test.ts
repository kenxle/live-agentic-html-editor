/*
 * read-when: Changing where the edit bar goes, or when its test fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { BAR_GAP, BAR_ROOM, barSpotFor, roomWanted, scrollToReveal } from "../../../../../src/browser/review-layer/editing/bar-place.ts";
import type { BarFacts } from "../../../../../src/browser/review-layer/editing/bar-place.ts";

const facts = (more: Partial<BarFacts> = {}): BarFacts => ({
  viewport: { width: 1200, height: 800 },
  frame: { top: 200, bottom: 300, left: 100, right: 700 },
  barHeight: 30,
  textAbove: null,
  textBelow: null,
  caretLine: null,
  ...more
});

test("above the frame, pinned by its bottom edge, when the gap holds it", () => {
  assert.deepEqual(barSpotFor(facts({ textAbove: 162 })), { side: "above", left: 100, top: null, bottom: 800 - (200 - BAR_GAP) });
});

test("below the frame when the gap above is a pixel too short", () => {
  assert.equal(barSpotFor(facts({ textAbove: 200 - 30 - BAR_GAP * 2 + 1 })).side, "below");
});

test("below, one line further down when there is room for Write here", () => {
  const open = facts({ textAbove: 190 });
  assert.equal(barSpotFor(open).top, 300 + BAR_GAP + 32);
  assert.equal(barSpotFor({ ...open, textBelow: 330 }).top, 300 + BAR_GAP);
  assert.equal(barSpotFor({ ...open, textBelow: 370 }).top, 300 + BAR_GAP + 32);
});

test("never off the window, on the left or below", () => {
  const got = barSpotFor(facts({ frame: { top: 4, bottom: 900, left: -30, right: 700 } }));
  assert.deepEqual({ left: got.left, top: got.top }, { left: 8, top: 800 - 30 - BAR_GAP });
});

test("never over the caret's line: to the top of the window, or under a line at the top", () => {
  const long = facts({ frame: { top: 0, bottom: 2000, left: 100, right: 700 } });
  assert.equal(barSpotFor({ ...long, caretLine: { top: 770, bottom: 790 } }).top, BAR_GAP);
  assert.equal(barSpotFor({ ...long, barHeight: 790, caretLine: { top: 20, bottom: 40 } }).top, 40 + BAR_GAP);
});

test("the caret's line is scrolled above the bar, or down into the window", () => {
  const limit = 800 - 30 - BAR_GAP * 2 - 24;
  assert.equal(scrollToReveal({ top: 780, bottom: 800 }, 800, 30), 800 - limit);
  assert.equal(scrollToReveal({ top: -10, bottom: 10 }, 800, 30), -34);
  assert.equal(scrollToReveal({ top: 100, bottom: 120 }, 800, 30), 0);
});

test("the room is a share of the window, never less than the bar needs", () => {
  assert.equal(roomWanted(800), 360);
  assert.equal(roomWanted(100), BAR_ROOM + BAR_GAP * 2 + 72);
});
