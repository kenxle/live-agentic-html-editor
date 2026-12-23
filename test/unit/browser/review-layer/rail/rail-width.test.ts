/*
 * read-when: A test of how wide the rail may be fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  RAIL_DEFAULT_CSS_WIDTH,
  RAIL_MIN_WIDTH,
  clampRailWidth,
  defaultRailWidth
} from "../../../../../src/browser/review-layer/rail/rail-width.ts";

test("the rail's width is clamped to a readable panel that is not the whole window", () => {
  assert.equal(clampRailWidth(600, 1280), 600);
  assert.equal(RAIL_MIN_WIDTH, 280);
  assert.equal(clampRailWidth(120, 1280), 280);
  assert.equal(clampRailWidth(5000, 1280), 896);
  assert.equal(clampRailWidth(5000, 1600), 1120);
  assert.equal(clampRailWidth(900, 360), 280, "the minimum wins on a phone");
  assert.equal(clampRailWidth(451.6, 1280), 452);
});

test("a width with no viewport to measure against is still bounded below", () => {
  assert.equal(clampRailWidth(600), 600);
  assert.equal(clampRailWidth(10), 280);
  assert.equal(clampRailWidth(600, 0), 600);
  assert.equal(clampRailWidth(600, null), 600);
});

test("anything that is not a width reads as no width, which means the default", () => {
  for (const value of [null, undefined, 0, -40, NaN, Infinity, "wide", {}]) {
    assert.equal(clampRailWidth(value, 1280), null, typeof value);
  }
});

test("the untouched width follows the stylesheet's clamp", () => {
  assert.equal(RAIL_DEFAULT_CSS_WIDTH, "clamp(320px,26vw,392px)");
  assert.equal(defaultRailWidth(null), 392);
  assert.equal(defaultRailWidth(0), 392);
  assert.equal(defaultRailWidth(1000), 320);
  assert.equal(defaultRailWidth(1400), 364);
  assert.equal(defaultRailWidth(3000), 392);
});
