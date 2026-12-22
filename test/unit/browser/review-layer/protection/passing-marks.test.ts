/*
 * read-when: A test of how long a passing mark stays fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { createPaintedRanges } from "../../../../../src/browser/review-layer/protection/painted-ranges.ts";
import { CHANGED_MS, createPassingMarks } from "../../../../../src/browser/review-layer/protection/passing-marks.ts";
import { fakeClock, fakeRegistry } from "../support/fake-registry.ts";

function made(reduced = false) {
  const fake = fakeRegistry();
  const clock = fakeClock();
  const painted = createPaintedRanges<string>(fake.registry, () => fake.makeSet());
  return { fake, clock, painted, marks: createPassingMarks(painted, clock, () => reduced) };
}

test("an emphasis lasts 1,500 ms from the first frame, and a new one replaces the old", () => {
  const { fake, clock, marks } = made();
  marks.emphasize("first");
  clock.advance(60000);
  assert.equal(marks.emphasisRange(), "first", "no frame yet, so the clock has not started");
  clock.frame();
  clock.advance(1499);
  assert.equal(marks.emphasisRange(), "first");
  marks.emphasize("second");
  assert.deepEqual(fake.textsUnder("lahe-emphasis"), ["second"]);
  clock.advance(1);
  assert.equal(marks.emphasisRange(), "second", "the first one's timer is gone");
  clock.frame();
  clock.advance(1500);
  assert.equal(marks.emphasisRange(), null);
  assert.deepEqual(fake.textsUnder("lahe-emphasis"), []);
  assert.deepEqual(clock.waiting, { timers: 0, frames: 0 });
});

test("a cleared emphasis leaves nothing running", () => {
  const { clock, marks } = made();
  marks.emphasize("x");
  marks.clearEmphasis();
  assert.equal(marks.emphasisRange(), null);
  assert.deepEqual(clock.waiting, { timers: 0, frames: 0 });
});

test("a changed mark fades at 55% and 80% of 2,500 ms, then goes", () => {
  const { fake, clock, marks } = made();
  assert.equal(CHANGED_MS, 2500);
  marks.markChanged("k", "range");
  assert.deepEqual(marks.changedKeys(), ["k"]);
  clock.advance(10000);
  assert.deepEqual(fake.textsUnder("lahe-changed"), ["range"]);
  clock.frame();
  clock.advance(1374);
  assert.deepEqual(fake.textsUnder("lahe-changed"), ["range"]);
  clock.advance(1);
  assert.deepEqual(fake.textsUnder("lahe-changed-fading"), ["range"]);
  clock.advance(625);
  assert.deepEqual(fake.textsUnder("lahe-changed-faint"), ["range"]);
  clock.advance(499);
  assert.deepEqual(marks.changedKeys(), ["k"]);
  clock.advance(1);
  assert.deepEqual(marks.changedKeys(), []);
  assert.deepEqual(fake.textsUnder("lahe-changed-faint"), []);
});

test("with reduced motion a changed mark keeps its first look and then goes", () => {
  const { fake, clock, marks } = made(true);
  marks.markChanged("k", "range");
  clock.frame();
  clock.advance(2499);
  assert.deepEqual(fake.textsUnder("lahe-changed"), ["range"]);
  clock.advance(1);
  assert.deepEqual(marks.changedKeys(), []);
});

for (const count of [300, 3000]) {
  test(String(count) + " marks of one task share one frame and three timers, and move once a step", () => {
    const { fake, clock, marks } = made();
    for (let i = 0; i < count; i += 1) marks.markChanged("k" + String(i), "r" + String(i));
    assert.equal(clock.asked.frames, 1);
    clock.frame();
    assert.equal(clock.asked.timers, 3);
    clock.advance(2500);
    assert.equal(fake.calls.add, count * 3);
    assert.equal(fake.calls.delete, count * 3);
    assert.deepEqual(marks.changedKeys(), []);
  });
}

test("a key marked again leaves its old batch and starts over", () => {
  const { fake, clock, marks } = made();
  marks.markChanged("a", "a1");
  marks.markChanged("b", "b1");
  clock.frame();
  clock.advance(2000);
  marks.markChanged("a", "a2");
  assert.deepEqual(fake.textsUnder("lahe-changed"), ["a2"]);
  clock.frame();
  clock.advance(500);
  assert.deepEqual(marks.changedKeys(), ["a"], "b's time is up, a's started over");
  clock.advance(2000);
  assert.deepEqual(marks.changedKeys(), []);
});

test("a batch every key has left is not left running", () => {
  const { clock, marks } = made();
  marks.markChanged("a", "a1");
  clock.frame();
  marks.markChanged("a", "a2");
  assert.deepEqual(clock.waiting, { timers: 0, frames: 1 });
});

test("removing everything cancels the frame and every timer", () => {
  const { clock, marks, painted } = made();
  marks.markChanged("a", "a");
  clock.frame();
  marks.markChanged("b", "b");
  marks.emphasize("e");
  marks.removeAll();
  assert.deepEqual(clock.waiting, { timers: 0, frames: 0 });
  assert.deepEqual(painted.ids(), []);
  assert.deepEqual(marks.changedKeys(), []);
});
