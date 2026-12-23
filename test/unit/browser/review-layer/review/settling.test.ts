/*
 * read-when: A test of how long a missing passage is not called lost fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { createSettling } from "../../../../../src/browser/review-layer/review/settling.ts";
import { fakeClock } from "../support/fake-registry.ts";

function made() {
  const clock = fakeClock();
  const seen: string[] = [];
  const settling = createSettling(clock, () => { seen.push("check at " + String(clock.now())); });
  return { clock, seen, settling };
}

test("a first pass that ends five seconds late still leaves two seconds", () => {
  const { clock, settling } = made();
  settling.open();
  clock.advance(5000);
  assert.equal(settling.isSettling(), true, "the page was not read once yet");
  settling.passEnded();
  clock.advance(1999);
  assert.equal(settling.isSettling(), true);
  clock.advance(1);
  assert.equal(settling.isSettling(), false);
});

test("a later pass does not move the end", () => {
  const { clock, settling } = made();
  settling.open();
  settling.passEnded();
  clock.advance(1500);
  settling.passEnded();
  clock.advance(500);
  assert.equal(settling.isSettling(), false);
});

test("a page still drawing keeps the window open, to ten seconds after the first pass and no further", () => {
  const { clock, settling } = made();
  settling.open();
  settling.passEnded();
  clock.advance(1900);
  settling.pageChanged();
  clock.advance(499);
  assert.equal(settling.isSettling(), true);
  for (let at = clock.now(); at < 9900; at += 100) {
    settling.pageChanged();
    clock.advance(100);
  }
  settling.pageChanged();
  clock.advance(9999 - clock.now());
  assert.equal(settling.isSettling(), true);
  clock.advance(1);
  assert.equal(settling.isSettling(), false);
});

test("a change early in the window does not shorten it", () => {
  const { clock, settling } = made();
  settling.open();
  settling.passEnded();
  settling.pageChanged();
  clock.advance(1999);
  assert.equal(settling.isSettling(), true);
});

test("a remount starts the window again, and a page that remounts for ever still reaches the limit", () => {
  const { clock, settling } = made();
  settling.open();
  settling.passEnded();
  clock.advance(1500);
  settling.open();
  settling.passEnded();
  clock.advance(1999);
  assert.equal(settling.isSettling(), true);
  const endedAt: number[] = [];
  settling.onSettled(() => { endedAt.push(clock.now()); });
  for (let i = 0; i < 100; i += 1) {
    settling.open();
    clock.advance(10);
    settling.passEnded();
    clock.advance(240);
  }
  assert.ok(endedAt.length === 1 && Number(endedAt[0]) <= 10250, "ended at " + String(endedAt[0]));
});

test("the owed check runs before the listeners, and each runs once", () => {
  const { clock, seen, settling } = made();
  settling.onSettled(() => { seen.push("listener, settling: " + String(settling.isSettling())); });
  settling.open();
  settling.passEnded();
  settling.owe();
  settling.owe();
  clock.advance(2000);
  assert.deepEqual(seen, ["check at 2000", "listener, settling: false"]);
  settling.open();
  settling.passEnded();
  clock.advance(5000);
  assert.equal(seen.length, 2, "nothing was owed the second time");
});

test("a listener that comes with no window open waits for the next one, and one taken back never runs", () => {
  const { clock, seen, settling } = made();
  settling.onSettled(() => { seen.push("ran"); });
  settling.onSettled(() => { seen.push("never"); })();
  clock.advance(60000);
  assert.deepEqual(seen, []);
  settling.noteSettling(300);
  clock.advance(300);
  assert.deepEqual(seen, ["ran"]);
});

test("noteSettling only makes the window longer, and zero closes it now", () => {
  const { clock, seen, settling } = made();
  settling.noteSettling(3000);
  settling.noteSettling(100);
  clock.advance(2999);
  assert.equal(settling.isSettling(), true);
  settling.owe();
  settling.noteSettling(0);
  assert.equal(settling.isSettling(), false);
  assert.deepEqual(seen, ["check at 2999"]);
  settling.open();
  settling.noteSettling(4000);
  settling.passEnded();
  clock.advance(3999);
  assert.equal(settling.isSettling(), true, "asked for before the first pass, and kept");
});

test("a teardown leaves no timer, no check and no listener", () => {
  const { clock, seen, settling } = made();
  settling.onSettled(() => { seen.push("ran"); });
  settling.open();
  settling.passEnded();
  settling.owe();
  settling.cancel();
  assert.deepEqual(clock.waiting, { timers: 0, frames: 0 });
  settling.noteSettling(10);
  clock.advance(10);
  assert.deepEqual(seen, []);
});
