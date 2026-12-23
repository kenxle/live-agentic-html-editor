/*
 * read-when: After a reload the rail is on the wrong tab, at the wrong place, or takes the reader away from theirs.
 * not-for: The page's own scroll; see test/browser/start_and_stop.spec.js.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { putRailBack } from "../../../../../src/browser/review-layer/boot/reader-place.ts";
import { TAB } from "../../../../../src/browser/review-layer/rail/rail-names.ts";
import type { RailState } from "../../../../../src/browser/review-layer/rail/rail-types.ts";
import type { Item } from "../../../../../src/contract/record.ts";
import { createFixtures } from "../../../../support/data/record-fixtures.ts";

const fixtures = createFixtures({ seed: "reader-place" });
const KEPT: RailState = { collapsed: false, tab: TAB.DONE, scroll: 300, focused: "itm_1" };
const NOW: RailState = { collapsed: false, tab: TAB.DONE, scroll: 0, focused: null };

function world(coming: readonly Item[]) {
  const applied: unknown[] = [];
  const state = { hasActed: false };
  let whenIn: (() => void) | null = null;
  return {
    applied,
    state,
    allIn: () => whenIn?.(),
    on: {
      rail: {
        railState: () => NOW,
        applyRailState: (next: unknown) => {
          applied.push(next);
          return null;
        }
      },
      loading: {
        coming: () => coming,
        whenIn: (run: () => void) => {
          whenIn = run;
        }
      },
      hasActed: () => state.hasActed
    }
  };
}

test("with every card in, all of it comes back at once", () => {
  const { applied, on } = world([]);
  const railState = putRailBack(KEPT, on);
  assert.deepEqual(applied, [{ collapsed: false, tab: TAB.DONE }, { scroll: 300, focused: "itm_1" }]);
  assert.deepEqual(railState(), NOW);
});

test("with cards still to come, the tab is back at once and the place with the last card", () => {
  const { applied, on, allIn } = world([fixtures.comment({})]);
  const railState = putRailBack(KEPT, on);
  assert.deepEqual(applied, [{ collapsed: false, tab: TAB.DONE }]);
  assert.deepEqual(railState(), KEPT, "a reload in the middle keeps the place that is still owed");
  allIn();
  assert.deepEqual(applied.at(-1), { scroll: 300, focused: "itm_1" });
  assert.deepEqual(railState(), NOW);
});

test("a reader who did something since stays where they are, and that is what a reload keeps", () => {
  const { applied, state, on, allIn } = world([fixtures.comment({})]);
  const railState = putRailBack(KEPT, on);
  state.hasActed = true;
  assert.deepEqual(railState(), NOW);
  allIn();
  assert.equal(applied.length, 1);
});

test("with nothing kept, or no tab, nothing is made up", () => {
  const none = world([]);
  putRailBack(null, none.on);
  assert.deepEqual(none.applied, []);
  const noTab = world([]);
  putRailBack({ ...KEPT, tab: null }, noTab.on);
  assert.deepEqual(noTab.applied[0], { collapsed: false });
});
