/*
 * read-when: A test of writing to a node of the rail fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { boxOf, maker, setAttribute, setHidden, setText } from "../../../../../src/browser/review-layer/rail/elements.ts";
import { fakeElement } from "./support/fake-element.ts";

export function domTypesFit(doc: Document, node: HTMLElement): void {
  maker(doc)("div");
  setText(node, "x");
  setAttribute(node, "a", null);
  setHidden(node, true);
  boxOf(node);
}

test("a write that changes nothing writes nothing", () => {
  const node = fakeElement();
  assert.equal(setText(node, "Open"), true);
  assert.equal(setAttribute(node, "data-state", "ready"), true);
  assert.equal(setHidden(node, true), true);
  assert.equal(node.writes(), 3);
  assert.equal(setText(node, "Open"), false);
  assert.equal(setAttribute(node, "data-state", "ready"), false);
  assert.equal(setHidden(node, true), false);
  assert.equal(node.writes(), 3);
});

test("a null attribute is taken off, and taken off only when it is there", () => {
  const node = fakeElement();
  assert.equal(setAttribute(node, "title", null), false);
  setAttribute(node, "title", "");
  assert.equal(node.getAttribute("title"), "");
  assert.equal(setAttribute(node, "title", null), true);
  assert.equal(node.getAttribute("title"), null);
});

test("a box is the four numbers of the node's rectangle", () => {
  assert.deepEqual(boxOf(fakeElement()), { x: 1, y: 2, width: 3, height: 4 });
});
