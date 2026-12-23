/*
 * read-when: Changing where the selection pill stands or what keys it shows, or when these tests fail.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { POPOVER_KEYS, spotFor } from "../../../../../src/browser/review-layer/review/selection-pill.ts";
import type { PillSpot } from "../../../../../src/browser/review-layer/review/selection-pill.ts";

const END = { top: 300, right: 500, bottom: 320, left: 100 };

function spot(extra: Partial<Parameters<typeof spotFor>[0]>): PillSpot {
  return spotFor({
    end: END,
    upward: false,
    size: { width: 140, height: 36 },
    railRoom: 340,
    viewport: { width: 1280, height: 800 },
    ...extra
  });
}

test("the pill stands above the last line, centred on its right end", () => {
  assert.deepEqual(spot({}), { top: 256, left: 430, placement: "above" });
});

test("after an upward drag it is centred on the left end of the first line", () => {
  assert.equal(spot({ upward: true }).left, 30);
});

test("with no room above it goes below", () => {
  assert.deepEqual(spot({ end: { ...END, top: 20, bottom: 40 } }), { top: 48, left: 430, placement: "below" });
});

test("it keeps 8px from the window's edges and from the rail", () => {
  assert.equal(spot({ end: { ...END, right: 1270 } }).left, 1280 - 340 - 140 - 8);
  assert.equal(spot({ end: { ...END, right: 10 } }).left, 8);
  assert.equal(spot({ end: { ...END, right: 1270 }, railRoom: 1200 }).left, 1280 - 140 - 8);
  assert.equal(spot({ end: { ...END, top: 900, bottom: 920 } }).top, 800 - 36 - 8);
});

test("each button's keys are its gesture's", () => {
  assert.equal(POPOVER_KEYS.comment.at(-1), "C");
  assert.equal(POPOVER_KEYS.edit.at(-1), "E");
  assert.equal(POPOVER_KEYS.comment.length, 3);
});
