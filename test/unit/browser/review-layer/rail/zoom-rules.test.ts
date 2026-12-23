/*
 * read-when: Changing which graphs and images get the magnifier, where it stands or the zoom arithmetic, or when these tests fail.
 * not-for: The viewer in a browser; see test/browser/zoom_viewer.spec.js.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BUTTON_SIZE,
  MARGIN,
  MAX_SCALE,
  MIN_SCALE,
  buttonSpot,
  fitView,
  imgQualifies,
  percentLabel,
  svgQualifies,
  wheelFactor,
  zoomAbout
} from "../../../../../src/browser/review-layer/rail/zoom-rules.ts";
import type { Size } from "../../../../../src/browser/review-layer/rail/zoom-rules.ts";

const size = (width: number, height: number): Size => ({ width, height });

test("an svg qualifies when its shorter side is at least 120", () => {
  assert.equal(svgQualifies(size(400, 120), null, false), true);
  assert.equal(svgQualifies(size(400, 119), null, false), false);
});

test("a short svg still qualifies when it is shown smaller than its own size, or is Mermaid", () => {
  assert.equal(svgQualifies(size(680, 85), size(2400, 300), false), true);
  assert.equal(svgQualifies(size(300, 80), size(300, 80), true), true);
  assert.equal(svgQualifies(size(300, 80), size(300, 80), false), false);
});

test("nothing under 40 on a side qualifies, whatever else is true", () => {
  assert.equal(svgQualifies(size(600, 39), size(2400, 300), true), false);
  assert.equal(imgQualifies(size(39, 600), size(2000, 3000)), false);
});

test("an image qualifies when shown smaller than its natural size or large on screen", () => {
  assert.equal(imgQualifies(size(680, 425), size(1600, 1000)), true);
  assert.equal(imgQualifies(size(480, 320), size(480, 320)), true);
  assert.equal(imgQualifies(size(200, 150), size(200, 150)), false);
  assert.equal(imgQualifies(size(32, 32), size(32, 32)), false);
  assert.equal(imgQualifies(size(200, 150), size(0, 0)), false);
});

test("a small icon drawn from a large viewBox gets no button", () => {
  assert.equal(svgQualifies(size(64, 64), size(512, 512), false), false);
  assert.equal(svgQualifies(size(680, 85), size(2400, 300), false), true);
});

test("fit scales the content into the window with a margin, centred", () => {
  const view = fitView(size(1280, 720), size(1600, 1000));
  const want = Math.min((1280 - 96) / 1600, (720 - 96) / 1000);
  assert.equal(MARGIN, 48);
  assert.equal(view.scale, want);
  assert.equal(view.x, (1280 - 1600 * want) / 2);
  assert.equal(view.y, (720 - 1000 * want) / 2);
});

test("zooming about a point keeps the point under it still", () => {
  const view = { scale: 0.5, x: 100, y: 40 };
  const before = [(300 - view.x) / view.scale, (200 - view.y) / view.scale];
  const next = zoomAbout(view, 1.7, 300, 200);
  assert.equal(next.scale, 1.7);
  assert.deepEqual([(300 - next.x) / next.scale, (200 - next.y) / next.scale], before);
});

test("zoom is held between 10% and 2000%", () => {
  assert.equal(MIN_SCALE, 0.1);
  assert.equal(MAX_SCALE, 20);
  assert.equal(zoomAbout({ scale: 1, x: 0, y: 0 }, 1000, 0, 0).scale, 20);
  assert.equal(zoomAbout({ scale: 1, x: 0, y: 0 }, 0.0001, 0, 0).scale, 0.1);
});

test("the wheel zooms in on an upward scroll, harder for a pinch, and reads line and page deltas as pixels", () => {
  const factor = (deltaY: number, deltaMode: number, ctrlKey: boolean): number =>
    wheelFactor({ deltaY, deltaMode, ctrlKey }, 800);
  assert.ok(factor(-100, 0, false) > 1);
  assert.ok(factor(100, 0, false) < 1);
  assert.ok(factor(-10, 0, true) > factor(-10, 0, false));
  assert.equal(factor(-3, 1, false), factor(-48, 0, false));
  assert.equal(factor(-1, 2, false), factor(-800, 0, false));
});

test("the percent label is a whole number", () => {
  assert.equal(percentLabel(0.4567), "46%");
});

test("the button sits at the top right of the picture's visible part", () => {
  const window = size(1280, 800);
  assert.equal(BUTTON_SIZE, 30);
  assert.deepEqual(buttonSpot({ left: 300, top: 200, right: 980, bottom: 300 }, window, null), {
    left: 980 - 38,
    top: 208
  });
  assert.deepEqual(buttonSpot({ left: 128, top: 200, right: 1152, bottom: 600 }, window, 872), {
    left: 872 - 38,
    top: 208
  });
  assert.deepEqual(buttonSpot({ left: 300, top: -1500, right: 900, bottom: 900 }, window, null), {
    left: 900 - 38,
    top: 8
  });
});

test("no button when no visible part is big enough to hold one", () => {
  const window = size(1280, 800);
  assert.equal(buttonSpot({ left: 852, top: 200, right: 1200, bottom: 600 }, window, 872), null);
  assert.equal(buttonSpot({ left: 300, top: 790, right: 900, bottom: 1400 }, window, null), null);
});
