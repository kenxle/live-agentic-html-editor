/*
 * read-when: Changing how big the comment box gets or where its corner may be, or when these tests fail.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  BOX_EDGE,
  BOX_MAX_VIEWPORT_SHARE,
  BOX_WIDTH,
  BOX_WIDTH_CAP,
  INPUT_MIN_HEIGHT,
  SHRINK_BAND,
  dragTo,
  sizeFor
} from "../../../../../src/browser/review-layer/review/box-size.ts";
import type { BoxMeasure, BoxSize } from "../../../../../src/browser/review-layer/review/box-size.ts";

const VIEWPORT = { width: 1280, height: 800 };
const CHROME = 60;

function grow(extra: Partial<BoxMeasure>): BoxSize {
  return sizeFor({
    contentHeight: 40,
    restHeight: INPUT_MIN_HEIGHT,
    lineHeight: 20,
    chromeHeight: CHROME,
    heldLines: 1,
    heldHeight: 0,
    mayShrink: true,
    corner: { top: 100, left: 100 },
    viewport: VIEWPORT,
    ...extra
  });
}

test("a fresh box is exactly the size it has always been", () => {
  const size = grow({});
  assert.equal(size.inputHeight, INPUT_MIN_HEIGHT);
  assert.equal(size.width, BOX_WIDTH);
  assert.equal(size.capped, false);
});

test("the box follows the words: taller with the content, wider once it wraps, and back", () => {
  const short = grow({});
  const longer = grow({ contentHeight: 140 });
  assert.equal(longer.inputHeight, 140);
  assert.ok(longer.width > short.width);
  assert.deepEqual(grow({ heldLines: longer.lines, heldHeight: longer.inputHeight }), short);
});

test("both caps hold: 40% of the window tall, 1.5 times the starting width", () => {
  const huge = grow({ contentHeight: 4000 });
  assert.equal(huge.inputHeight + CHROME, Math.round(VIEWPORT.height * BOX_MAX_VIEWPORT_SHARE));
  assert.equal(huge.capped, true);
  const cap = Math.min(Math.round(BOX_WIDTH * 1.5), BOX_WIDTH_CAP);
  assert.equal(cap, 432);
  assert.equal(huge.width, cap);
  const held = grow({ contentHeight: 4000, heldLines: 40, heldHeight: 4000, mayShrink: false });
  assert.equal(held.width, cap);
  assert.equal(held.inputHeight, huge.inputHeight);
});

test("the same words give the same size, whatever step the box stands on", () => {
  const sizes = [1, 2, 3, 5, 9].map((heldLines) => grow({ contentHeight: 146, heldLines }));
  assert.equal(new Set(sizes.map((size) => [size.width, size.inputHeight].join("x"))).size, 1);
});

test("a value on the threshold cannot flip the box between two sizes", () => {
  const grown = grow({ contentHeight: 146 });
  assert.ok(grown.lines > 1);
  assert.equal(grow({ contentHeight: 146, heldLines: grown.lines }).width, grown.width);
  assert.equal(grow({ contentHeight: 140, heldLines: grown.lines }).width, grown.width);
  assert.ok(grow({ contentHeight: 146 - SHRINK_BAND - 20, heldLines: grown.lines }).width < grown.width);
});

test("typing forward never makes the box smaller, deleting does", () => {
  const wide = grow({ contentHeight: 300 });
  const held = { contentHeight: 80, heldLines: wide.lines, heldHeight: wide.inputHeight };
  const typing = grow({ ...held, mayShrink: false });
  assert.equal(typing.width, wide.width);
  assert.equal(typing.inputHeight, wide.inputHeight);
  const deleted = grow(held);
  assert.ok(deleted.width < wide.width);
  assert.equal(deleted.inputHeight, 80);
});

test("growth never leaves the window: the box grows the other way instead", () => {
  const low = grow({ contentHeight: 300, corner: { top: 700, left: 100 } });
  assert.equal(low.top + low.inputHeight + CHROME, VIEWPORT.height - BOX_EDGE);
  const right = grow({ contentHeight: 300, corner: { top: 100, left: 1250 } });
  assert.equal(right.left + right.width, VIEWPORT.width - BOX_EDGE);
  const roomy = grow({ contentHeight: 300 });
  assert.deepEqual([roomy.top, roomy.left], [100, 100]);
});

test("a dragged box is kept whole on screen", () => {
  const box = { width: 300, height: 200 };
  assert.deepEqual(dragTo({ left: 400, top: 300 }, box, VIEWPORT), { left: 400, top: 300 });
  assert.deepEqual(dragTo({ left: -80, top: -80 }, box, VIEWPORT), { left: BOX_EDGE, top: BOX_EDGE });
  assert.deepEqual(dragTo({ left: 5000, top: 5000 }, box, VIEWPORT), {
    left: VIEWPORT.width - BOX_EDGE - box.width,
    top: VIEWPORT.height - BOX_EDGE - box.height
  });
});
