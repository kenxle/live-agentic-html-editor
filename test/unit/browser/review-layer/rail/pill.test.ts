/*
 * read-when: A test of where the collapsed pill is kept fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { createPill, spotFromRect } from "../../../../../src/browser/review-layer/rail/pill.ts";
import type { Pill } from "../../../../../src/browser/review-layer/rail/pill.ts";

export function domTypesFit(doc: Document): Pill {
  return createPill(doc, { open: () => undefined, moved: () => undefined });
}

const VIEW = { width: 1000, height: 800 };

test("the pill is kept as the nearest corner and the distance to it", () => {
  assert.deepEqual(spotFromRect({ left: 24, right: 124, top: 700, bottom: 740 }, VIEW), { h: "left", x: 24, v: "bottom", y: 60 });
  assert.deepEqual(spotFromRect({ left: 880.4, right: 980.4, top: 10.6, bottom: 50.6 }, VIEW), { h: "right", x: 20, v: "top", y: 11 });
});

test("a pill past an edge is kept at no distance from it", () => {
  assert.deepEqual(spotFromRect({ left: -5, right: 95, top: 790, bottom: 830 }, VIEW), { h: "left", x: 0, v: "bottom", y: 0 });
});
