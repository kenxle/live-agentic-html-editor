/*
 * read-when: A test of when a replay pass runs, or of the rest between passes, fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { createPassSchedule } from "../../../../../src/browser/review-layer/review/pass-schedule.ts";
import { fakeClock } from "../support/fake-registry.ts";

function made(passLength = 0) {
  const clock = fakeClock();
  const ranAt: number[] = [];
  const schedule = createPassSchedule(clock, () => {
    const startedAt = clock.now();
    ranAt.push(startedAt);
    if (passLength > 0) clock.advance(passLength);
    schedule.ran(startedAt, clock.now());
  });
  return { clock, ranAt, schedule };
}

test("requests before the frame are one pass, on the frame, and nothing is left running", () => {
  const { clock, ranAt, schedule } = made();
  schedule.request(true);
  schedule.request(false);
  schedule.request(true);
  assert.deepEqual(ranAt, []);
  clock.frame();
  clock.advance(1000);
  assert.deepEqual(ranAt, [0]);
  assert.deepEqual(clock.waiting, { timers: 0, frames: 0 });
});

test("a page that does not paint gets its pass from the timer, once", () => {
  const { clock, ranAt, schedule } = made();
  schedule.request(false);
  clock.advance(49);
  assert.deepEqual(ranAt, []);
  clock.advance(1);
  clock.frame();
  assert.deepEqual(ranAt, [50]);
});

test("a page with no frames at all runs the pass on the next task", () => {
  const clock = fakeClock();
  let ran = 0;
  createPassSchedule({ ...clock, requestAnimationFrame: null }, () => { ran += 1; }).request(false);
  clock.advance(0);
  assert.equal(ran, 1);
});

test("a hundred changes during a pass of 100 ms are one pass, 400 ms after it ended", () => {
  const clock = fakeClock();
  const ranAt: number[] = [];
  const schedule = createPassSchedule(clock, () => { ranAt.push(clock.now()); });
  schedule.ran(0, 100);
  clock.advance(100);
  for (let i = 0; i < 100; i += 1) schedule.request(true);
  clock.advance(399);
  clock.frame();
  assert.deepEqual(ranAt, []);
  assert.equal(schedule.restLeft(), 1);
  clock.advance(1);
  clock.frame();
  assert.deepEqual(ranAt, [500]);
});

test("a very long pass rests two seconds, not four times its length", () => {
  const { clock, schedule } = made();
  schedule.ran(0, 3000);
  clock.advance(3000);
  assert.equal(schedule.restLeft(), 2000);
});

test("a page that changes all the time spends at most a fifth of it in passes", () => {
  const { clock, ranAt, schedule } = made(100);
  for (let i = 0; i < 1000; i += 1) {
    schedule.request(true);
    clock.frame();
    clock.advance(10);
  }
  assert.ok(ranAt.length * 100 <= clock.now() / 5 + 100, String(ranAt.length) + " passes in " + String(clock.now()) + " ms");
  assert.ok(ranAt.length > 10, "and every change still gets its pass");
});

test("a pass for another reason does not wait for the rest", () => {
  const { clock, ranAt, schedule } = made();
  schedule.ran(0, 100);
  clock.advance(100);
  schedule.request(true);
  schedule.request(false);
  clock.frame();
  assert.deepEqual(ranAt, [100]);
  clock.advance(5000);
  assert.deepEqual(ranAt, [100], "and it took the resting pass with it");
});

test("a dropped pass does not run, resting or not", () => {
  const { clock, ranAt, schedule } = made();
  schedule.request(false);
  schedule.cancel();
  schedule.ran(0, 100);
  schedule.request(true);
  schedule.cancel();
  clock.frame();
  clock.advance(5000);
  assert.deepEqual(ranAt, []);
  assert.deepEqual(clock.waiting, { timers: 0, frames: 0 });
});
