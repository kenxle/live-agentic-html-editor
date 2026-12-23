/*
 * read-when: Changing how a drawing's own size is read, or when these tests fail.
 * not-for: The copy that is shown; see test/unit/zoom_picture.test.js.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { svgOwnSize } from "../../../../../src/browser/review-layer/rail/zoom-picture.ts";

function rectOf(width: number, height: number): DOMRect {
  return { x: 0, y: 0, width, height, top: 0, left: 0, right: width, bottom: height, toJSON: () => null };
}

function svg(attributes: Record<string, string>, box: { width: number; height: number }): Parameters<typeof svgOwnSize>[0] {
  const rect = rectOf(box.width, box.height);
  return { getAttribute: (name) => attributes[name] ?? null, viewBox: { baseVal: rect, animVal: rect } };
}

const NO_BOX = { width: 0, height: 0 };

test("an svg's own size is its width and height attributes in px, before its viewBox", () => {
  assert.deepEqual(svgOwnSize(svg({ width: "600", height: "600" }, { width: 24, height: 24 })), {
    width: 600,
    height: 600,
    viewBox: true
  });
  assert.deepEqual(svgOwnSize(svg({ width: "320px", height: "200px" }, NO_BOX)), {
    width: 320,
    height: 200,
    viewBox: false
  });
});

test("an svg sized in percent or other units falls back to its viewBox", () => {
  assert.deepEqual(svgOwnSize(svg({ width: "100%" }, { width: 2400, height: 300 })), {
    width: 2400,
    height: 300,
    viewBox: true
  });
  assert.deepEqual(svgOwnSize(svg({ width: "10em", height: "4em" }, { width: 100, height: 40 })), {
    width: 100,
    height: 40,
    viewBox: true
  });
  assert.equal(svgOwnSize(svg({}, NO_BOX)), null);
});

test("an element that has no viewBox to ask answers from its attributes", () => {
  const plain = svg({ width: "50", height: "60" }, NO_BOX);
  const broken: Parameters<typeof svgOwnSize>[0] = {
    getAttribute: (name) => plain.getAttribute(name),
    get viewBox(): SVGAnimatedRect {
      throw new TypeError("not an svg element");
    }
  };
  assert.deepEqual(svgOwnSize(broken), { width: 50, height: 60, viewBox: false });
});
