/*
 * read-when: Changing when the page scan a commit owes is run, or when the reviewer's own change is marked as the agent's after a reload.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { noteStableBlocks, selfChangingBlocks, stableBlocks } from "../../../../../../src/browser/review-layer/review/reload/changed-blocks.ts";
import { SCAN_QUIET_MS, createOwedScan } from "../../../../../../src/browser/review-layer/review/reload/owed-scan.ts";

function fakeClock(): {
  setTimeout: (run: () => void, ms: number) => number;
  clearTimeout: (timer: number) => void;
  advance: (ms: number) => void;
} {
  let now = 0;
  let next = 0;
  const timers = new Map<number, { readonly at: number; readonly run: () => void }>();
  return {
    setTimeout(run, ms) {
      next += 1;
      timers.set(next, { at: now + ms, run });
      return next;
    },
    clearTimeout(timer) {
      timers.delete(timer);
    },
    advance(ms) {
      now += ms;
      for (const [id, timer] of [...timers]) {
        if (timer.at > now) continue;
        timers.delete(id);
        timer.run();
      }
    }
  };
}

function counted(): { clock: ReturnType<typeof fakeClock>; scans: () => number; owed: ReturnType<typeof createOwedScan> } {
  const clock = fakeClock();
  let count = 0;
  const owed = createOwedScan({ clock, scan: () => (count += 1) });
  return { clock, scans: () => count, owed };
}

test("owing the scan runs nothing in the same task, and runs it once after the quiet time", () => {
  const { clock, scans, owed } = counted();
  owed.owe();
  assert.equal(scans(), 0);
  clock.advance(SCAN_QUIET_MS - 1);
  assert.equal(scans(), 0);
  clock.advance(1);
  assert.equal(scans(), 1);
  clock.advance(10 * SCAN_QUIET_MS);
  assert.equal(scans(), 1);
});

test("commits close together owe one scan, counted from the last", () => {
  const { clock, scans, owed } = counted();
  owed.owe();
  clock.advance(SCAN_QUIET_MS - 1);
  owed.owe();
  clock.advance(SCAN_QUIET_MS - 1);
  assert.equal(scans(), 0);
  clock.advance(1);
  assert.equal(scans(), 1);
});

test("a timer that comes very late on a slow machine still scans", () => {
  const { clock, scans, owed } = counted();
  owed.owe();
  clock.advance(60000);
  assert.equal(scans(), 1);
});

test("take runs a waiting scan now and only once, and does nothing when none is owed", () => {
  const { clock, scans, owed } = counted();
  assert.equal(owed.take(), false);
  assert.equal(scans(), 0);
  owed.owe();
  assert.equal(owed.take(), true);
  assert.equal(scans(), 1);
  clock.advance(SCAN_QUIET_MS);
  assert.equal(scans(), 1);
  assert.equal(owed.take(), false);
});

test("cancel drops a waiting scan", () => {
  const { clock, scans, owed } = counted();
  owed.owe();
  owed.cancel();
  clock.advance(SCAN_QUIET_MS);
  assert.equal(scans(), 0);
});

test("a reload before the timer, with the scan taken, leaves nothing out: it only marks too much", () => {
  const clock = fakeClock();
  const page = ["as the agent wrote it", "a clock: 10:01"];
  noteStableBlocks(page);
  const owed = createOwedScan({ clock, scan: () => noteStableBlocks(page) });
  page[0] = "the reviewer's words";
  page[1] = "a clock: 10:02";
  owed.owe();

  owed.take();

  assert.deepEqual(selfChangingBlocks(stableBlocks(), page).indexes, []);
});

test("a reload before the timer, with the scan not taken, would leave the reviewer's block unmarked", () => {
  const clock = fakeClock();
  const page = ["as the agent wrote it"];
  noteStableBlocks(page);
  const owed = createOwedScan({ clock, scan: () => noteStableBlocks(page) });
  page[0] = "the reviewer's words";
  owed.owe();

  assert.deepEqual(selfChangingBlocks(stableBlocks(), page).indexes, [0]);
});
