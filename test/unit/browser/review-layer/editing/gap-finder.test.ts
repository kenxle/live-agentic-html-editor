/*
 * read-when: Changing src/browser/review-layer/editing/gap-finder.ts, or when one of these tests fails.
 * not-for: Where "+ Write here" is drawn on a real page, and what a hover costs there; see test/browser/large_review.spec.js.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { gapAt } from "../../../../../src/browser/review-layer/editing/gap-finder.ts";
import { FakeDocument } from "../support/fake-page.ts";

const TOP = 100;
const HEIGHT = 30;
const GAP = 10;
const LEFT = 200;
const RIGHT = 600;
const BLOCKS = 6;
const LEFT_OF_THE_COLUMN = LEFT - 20;
const BELOW_THE_COLUMN = TOP + BLOCKS * (HEIGHT + GAP) + 100;

function isDocument(value: unknown): value is Document {
  return value instanceof FakeDocument;
}

interface Column {
  readonly page: Document;
  readonly reads: number[];
}

function column(): Column {
  const doc = new FakeDocument();
  const blocks = [...Array(BLOCKS).keys()].map((at) => doc.element("p", {}, "Block " + String(at)));
  doc.body.append(...blocks);
  const reads = blocks.map(() => 0);
  const placed = blocks.map((element, at) => {
    const top = TOP + at * (HEIGHT + GAP);
    return { element, box: { top, bottom: top + HEIGHT, left: LEFT, right: RIGHT } };
  });
  placed.forEach(({ element, box }, at) => {
    const words = element.innerHTML;
    Object.defineProperty(element, "innerHTML", {
      get: () => {
        reads[at] = (reads[at] ?? 0) + 1;
        return words;
      }
    });
    Object.assign(element, { getBoundingClientRect: () => box, getClientRects: () => [box] });
  });
  Object.assign(doc, {
    elementFromPoint: (x: number, y: number) =>
      placed.find(({ box }) => x >= box.left && x <= box.right && y >= box.top && y <= box.bottom)?.element ?? doc.body
  });
  const given: unknown = doc;
  assert.ok(isDocument(given));
  return { page: given, reads };
}

function move(page: Document): void {
  assert.equal(gapAt(page, LEFT_OF_THE_COLUMN, BELOW_THE_COLUMN, { strict: false }), null);
}

test("one call reads each block's markup once, however many of the blocks above it asks about", () => {
  const { page, reads } = column();
  move(page);
  assert.deepEqual(reads, Array.from({ length: BLOCKS }, () => 1));
});

test("nothing read is kept for the next call, so a page that changed between two moves is read again", () => {
  const { page, reads } = column();
  move(page);
  move(page);
  assert.deepEqual(reads, Array.from({ length: BLOCKS }, () => 2));
});
