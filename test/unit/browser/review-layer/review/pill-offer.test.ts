/*
 * read-when: Changing when the selection pill shows or goes away, or when these tests fail.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { POPOVER_DELAY_MS, createPillOffer } from "../../../../../src/browser/review-layer/review/pill-offer.ts";
import type { OfferedSelection, PillOffer } from "../../../../../src/browser/review-layer/review/pill-offer.ts";

function isRange(value: unknown): value is Range {
  return typeof value === "object" && value !== null;
}

interface Rig {
  readonly offer: PillOffer;
  readonly page: { selected: boolean; busy: boolean; reads: number };
  readonly pill: { shown: boolean; dragging: boolean; hides: number };
  readonly waits: () => readonly number[];
  run: () => void;
}

function rig(): Rig {
  const range: unknown = {};
  assert.ok(isRange(range));
  const found: OfferedSelection = { range, upward: false };
  const page = { selected: true, busy: false, reads: 0 };
  const pill = { shown: false, dragging: false, hides: 0 };
  const timers = new Map<number, { readonly run: () => void; readonly ms: number }>();
  let next = 0;
  const offer = createPillOffer({
    clock: {
      setTimeout: (run, ms) => {
        next += 1;
        timers.set(next, { run, ms });
        return next;
      },
      clearTimeout: (timer) => {
        timers.delete(timer);
      }
    },
    pill: {
      show: () => {
        pill.shown = true;
      },
      hide: () => {
        pill.shown = false;
        pill.hides += 1;
      },
      isShown: () => pill.shown,
      setDragging: (dragging) => {
        pill.dragging = dragging;
      }
    },
    isSelected: () => page.selected,
    offered: () => {
      page.reads += 1;
      return found;
    },
    isBusy: () => page.busy
  });
  return {
    offer,
    page,
    pill,
    waits: () => [...timers.values()].map((timer) => timer.ms),
    run: () => {
      for (const [id, timer] of [...timers]) {
        timers.delete(id);
        timer.run();
      }
    }
  };
}

test("the pill comes once, 150ms after the last selection change, and only then is the selection read", () => {
  const r = rig();
  r.offer.selectionMoved();
  r.offer.selectionMoved();
  assert.deepEqual(r.waits(), [POPOVER_DELAY_MS]);
  assert.equal(r.page.reads, 0);
  r.run();
  assert.equal(r.pill.shown, true);
  assert.equal(r.page.reads, 1);
});

test("a held button hides the pill and reads nothing until the release", () => {
  const r = rig();
  r.offer.selectionMoved();
  r.run();
  r.offer.pressed();
  assert.equal(r.pill.shown, false);
  assert.equal(r.pill.dragging, true);
  for (let i = 0; i < 20; i += 1) r.offer.selectionMoved();
  assert.deepEqual(r.waits(), []);
  assert.equal(r.page.reads, 1);
  r.offer.released();
  assert.equal(r.pill.dragging, false);
  r.run();
  assert.equal(r.pill.shown, true);
});

test("only a move with no button down stands for a release that was not heard", () => {
  const r = rig();
  r.offer.pressed();
  r.offer.pointerMoved(1);
  assert.deepEqual(r.waits(), []);
  r.offer.pointerMoved(0);
  assert.deepEqual(r.waits(), [POPOVER_DELAY_MS]);
  r.run();
  r.offer.pointerMoved(0);
  assert.deepEqual(r.waits(), []);
});

test("it goes at once when the selection goes, when a box or pick mode takes over, and when withdrawn", () => {
  const r = rig();
  const shown = (): void => {
    r.page.selected = true;
    r.page.busy = false;
    r.offer.selectionMoved();
    r.run();
    assert.equal(r.pill.shown, true);
  };
  shown();
  r.page.selected = false;
  r.offer.selectionMoved();
  assert.equal(r.pill.shown, false);
  shown();
  r.page.busy = true;
  r.offer.selectionMoved();
  assert.equal(r.pill.shown, false);
  shown();
  r.offer.withdraw();
  assert.equal(r.pill.shown, false);
});

test("reset forgets a held button, and a pill that is not up is not hidden again", () => {
  const r = rig();
  r.offer.pressed();
  r.offer.reset();
  assert.equal(r.pill.dragging, false);
  r.offer.selectionMoved();
  assert.deepEqual(r.waits(), [POPOVER_DELAY_MS]);
  r.offer.withdraw();
  r.offer.withdraw();
  assert.deepEqual(r.waits(), []);
  assert.equal(r.pill.hides, 0);
});
