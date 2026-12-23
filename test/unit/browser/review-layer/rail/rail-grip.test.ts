/*
 * read-when: A test of the grip that widens the rail fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { createDoublePress, createRailGrip } from "../../../../../src/browser/review-layer/rail/rail-grip.ts";
import type { RailGrip, WidthPort } from "../../../../../src/browser/review-layer/rail/rail-grip.ts";

export function domTypesFit(doc: Document, shadow: ShadowRoot, rail: HTMLElement, width: WidthPort): RailGrip {
  return createRailGrip(doc, shadow, rail, width);
}

test("two presses within 400 ms of each other, by their own times, are a double press", () => {
  const doubled = createDoublePress();
  assert.equal(doubled({ timeStamp: 10 }), false, "the first press of a page is no second press");
  assert.equal(doubled({ timeStamp: 409 }), true);
  assert.equal(doubled({ timeStamp: 809 }), false);
  assert.equal(doubled({ timeStamp: 3000 }), false);
});
