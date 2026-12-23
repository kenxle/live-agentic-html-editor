/*
 * read-when: A test of a turn of a conversation fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { fillTurn, setTurnTime } from "../../../../../src/browser/review-layer/rail/turn.ts";
import type { MakeElement } from "../../../../../src/browser/review-layer/rail/turn.ts";

export function domTypesFit(doc: Document, host: HTMLElement): void {
  const make: MakeElement = (tag) => doc.createElement(tag);
  setTurnTime(fillTurn(host, make, { side: "agent" }).time, null);
}

test("a turn with no time node to rewrite is left alone", () => {
  assert.doesNotThrow(() => {
    setTurnTime(null, "2026-10-12T11:00:00.000Z");
    setTurnTime(undefined, null);
  });
});
