/*
 * read-when: A test of when a swipe dismisses a toast fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  TOAST_FLING_MIN_PX,
  TOAST_FLING_SPEED,
  TOAST_SWIPE_MAX_PX,
  TOAST_SWIPE_SLOP,
  createSwipe,
  sampleSwipeVelocity,
  shouldDismissSwipe,
  toastSwipeThreshold
} from "../../../../../src/browser/review-layer/rail/toast-swipe.ts";
import type { PointerAt } from "../../../../../src/browser/review-layer/rail/toast-swipe.ts";

test("the throw is the shorter of a share of the toast and a flat ceiling", () => {
  assert.equal(TOAST_SWIPE_MAX_PX, 120);
  assert.equal(TOAST_SWIPE_SLOP, 6);
  assert.equal(toastSwipeThreshold(200), 80);
  assert.equal(toastSwipeThreshold(560), 120);
  assert.equal(toastSwipeThreshold(0), 6);
});

test("a patient drag most of the way across is a dismissal", () => {
  assert.equal(shouldDismissSwipe({ dx: 200, velocity: 0, width: 400 }), true);
  assert.equal(shouldDismissSwipe({ dx: 120, velocity: 0, width: 300 }), true, "exactly the threshold counts");
  assert.equal(shouldDismissSwipe({ dx: 60, velocity: 0, width: 400 }), false);
});

test("a quick flick counts even when it was let go early", () => {
  assert.equal(TOAST_FLING_SPEED, 0.5);
  assert.equal(TOAST_FLING_MIN_PX, 24);
  assert.equal(shouldDismissSwipe({ dx: 30, velocity: 0.5, width: 560 }), true);
  assert.equal(shouldDismissSwipe({ dx: 23, velocity: 9, width: 560 }), false, "a twitch is not a throw");
  assert.equal(shouldDismissSwipe({ dx: 24, velocity: 0.5, width: 560 }), true);
  assert.equal(shouldDismissSwipe({ dx: 30, velocity: 0.4, width: 560 }), false);
});

test("the speed of a swipe is read across a frame, not across whatever arrived", () => {
  const sampler = { lastX: 100, lastAt: 1000, velocity: 0 };
  assert.equal(sampleSwipeVelocity(sampler, 110, 1006), 0);
  assert.equal(sampleSwipeVelocity(sampler, 113, 1008), 0);
  assert.equal(sampleSwipeVelocity(sampler, 120, 1011), 0);
  assert.equal(shouldDismissSwipe({ dx: 20, velocity: sampler.velocity, width: 560 }), false);

  const flick = { lastX: 100, lastAt: 1000, velocity: 0 };
  assert.equal(sampleSwipeVelocity(flick, 140, 1020), 2);
  assert.equal(shouldDismissSwipe({ dx: 40, velocity: flick.velocity, width: 560 }), true);
  assert.equal(sampleSwipeVelocity(flick, 141, 1100), 0.0125);
  assert.equal(shouldDismissSwipe({ dx: 41, velocity: flick.velocity, width: 560 }), false);
});

test("a press, a shake, and a leftward drag are none of them dismissals", () => {
  assert.equal(shouldDismissSwipe({ dx: 0, velocity: 0, width: 400 }), false);
  assert.equal(shouldDismissSwipe({ dx: 6, velocity: 9, width: 400 }), false);
  assert.equal(shouldDismissSwipe({ dx: -300, velocity: -9, width: 400 }), false);
});

function at(clientX: number, timeStamp: number, clientY = 0): PointerAt {
  return { pointerId: 7, clientX, clientY, timeStamp };
}

test("speed is read from the events' own times, however late they are handled", () => {
  const slow = createSwipe(at(0, 1000));
  slow.move(at(20, 1200));
  slow.move(at(40, 1400));
  assert.equal(shouldDismissSwipe(slow.gesture(400)), false, "40 px in 400 ms is no throw, delivered together or not");
  const thrown = createSwipe(at(0, 1000));
  thrown.move(at(20, 1020));
  thrown.move(at(40, 1040));
  assert.equal(shouldDismissSwipe(thrown.gesture(400)), true);
});

test("a swipe begins past the dead zone, a mostly vertical drag is the page's, and leftward only gives", () => {
  const still = createSwipe(at(0, 0));
  assert.equal(still.move(at(TOAST_SWIPE_SLOP, 20)), "still");
  assert.equal(still.moved(), false);
  assert.equal(createSwipe(at(0, 0)).move(at(8, 20, 40)), "scroll");
  const left = createSwipe(at(100, 0));
  assert.equal(left.move(at(0, 20)), "drag");
  assert.equal(left.gesture(400).dx, -14);
  assert.equal(left.moved(), true);
});
