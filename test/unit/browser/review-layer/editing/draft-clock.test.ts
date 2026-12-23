/*
 * read-when: Changing how often a long edit's draft is saved, or when these tests fail.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { DRAFT_DEFER_BYTES, DRAFT_IDLE_MS, DRAFT_MAX_WAIT_MS, createDraftClock } from "../../../../../src/browser/review-layer/editing/draft-clock.ts";
import type { DraftClock } from "../../../../../src/browser/review-layer/editing/draft-clock.ts";

interface Rig {
  readonly draft: DraftClock;
  readonly saves: number[];
  pass: (ms: number) => void;
}

function rig(): Rig {
  const saves: number[] = [];
  const timers = new Map<number, { readonly at: number; readonly run: () => void }>();
  let now = 0;
  let made = 0;
  const draft = createDraftClock(
    {
      now: () => now,
      setTimeout: (run, ms) => {
        made += 1;
        timers.set(made, { at: now + ms, run });
        return made;
      },
      clearTimeout: (timer) => {
        timers.delete(timer);
      }
    },
    () => {
      saves.push(now);
    }
  );
  return {
    draft,
    saves,
    pass: (ms) => {
      now += ms;
      for (const [id, timer] of [...timers]) {
        if (timer.at > now) continue;
        timers.delete(id);
        timer.run();
      }
    }
  };
}

test("a short edit saves every key at once", () => {
  const { draft, saves } = rig();
  draft.key(DRAFT_DEFER_BYTES - 1, false);
  draft.key(DRAFT_DEFER_BYTES - 1, false);
  assert.deepEqual(saves, [0, 0]);
  assert.equal(draft.isWaiting(), false);
});

test("a long edit saves once the keys stop", () => {
  const { draft, saves, pass } = rig();
  draft.key(DRAFT_DEFER_BYTES, false);
  pass(DRAFT_IDLE_MS - 1);
  draft.key(DRAFT_DEFER_BYTES, false);
  pass(DRAFT_IDLE_MS - 1);
  assert.deepEqual(saves, []);
  assert.equal(draft.isWaiting(), true);
  pass(1);
  assert.deepEqual(saves, [2 * DRAFT_IDLE_MS - 1]);
  assert.equal(draft.isWaiting(), false);
});

test("keys that never stop are saved once the first has waited long enough", () => {
  const { draft, saves, pass } = rig();
  const step = DRAFT_IDLE_MS / 3;
  for (let at = 0; at < DRAFT_MAX_WAIT_MS; at += step) {
    draft.key(DRAFT_DEFER_BYTES, false);
    pass(step);
  }
  assert.deepEqual(saves, []);
  draft.key(DRAFT_DEFER_BYTES, false);
  assert.deepEqual(saves, [DRAFT_MAX_WAIT_MS]);
  pass(DRAFT_IDLE_MS);
  assert.equal(saves.length, 1, "and the timer went with it");
});

test("a key that must be saved now is, and takes the waiting one with it", () => {
  const { draft, saves, pass } = rig();
  draft.key(DRAFT_DEFER_BYTES, false);
  draft.key(DRAFT_DEFER_BYTES, true);
  assert.deepEqual(saves, [0]);
  pass(DRAFT_IDLE_MS);
  assert.equal(saves.length, 1);
});

test("flush saves only what waits, and cancel saves nothing", () => {
  const { draft, saves, pass } = rig();
  draft.flush();
  assert.deepEqual(saves, []);
  draft.key(DRAFT_DEFER_BYTES, false);
  draft.flush();
  assert.equal(saves.length, 1);
  draft.key(DRAFT_DEFER_BYTES, false);
  draft.cancel();
  pass(DRAFT_IDLE_MS);
  assert.equal(saves.length, 1);
});
