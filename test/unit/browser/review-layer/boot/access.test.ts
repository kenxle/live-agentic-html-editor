/*
 * read-when: Comment or edit keys work when they should not, or are dead when they should work.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { createAccess, mayWrite } from "../../../../../src/browser/review-layer/boot/access.ts";
import type { Access, AccessFacts } from "../../../../../src/browser/review-layer/boot/access.ts";

const REFUSED = { reason: "another window has it" };

function world() {
  const calls: string[] = [];
  const page = { bound: false, presenting: false };
  const note = (what: string) => (): void => {
    calls.push(what);
  };
  const access: Access = createAccess({
    isPresenting: () => page.presenting,
    armGestures: () => {
      calls.push("arm");
      page.bound = true;
    },
    disarmGestures: () => {
      calls.push("disarm");
      page.bound = false;
    },
    lockCards: () => {
      calls.push(access.isReadOnly() ? "lock" : "unlock");
    },
    showRefusal: (info) => {
      calls.push("panel: " + String(info.reason));
    },
    hideRefusal: note("panel away"),
    heldAgain: note("held again")
  });
  const present = (presenting: boolean): void => {
    page.presenting = presenting;
    access.present(presenting);
  };
  return { access, calls, page, present };
}

type Turn = readonly [AccessFacts, (it: ReturnType<typeof world>) => void];

const YES_NO = [true, false];
const STATES: readonly AccessFacts[] = YES_NO.flatMap((isPlaced) =>
  YES_NO.flatMap((isReadOnly) => YES_NO.map((isPresenting) => ({ isPlaced, isReadOnly, isPresenting })))
);

function reach(facts: AccessFacts) {
  const it = world();
  if (facts.isPlaced) it.access.placed();
  if (facts.isReadOnly) it.access.lost(REFUSED);
  if (facts.isPresenting) it.present(true);
  return it;
}

test("a window may write when the page is placed, it holds the review, and nobody is presenting", () => {
  for (const facts of STATES) {
    const only = facts.isPlaced && !facts.isReadOnly && !facts.isPresenting;
    assert.equal(mayWrite(facts), only, JSON.stringify(facts));
  }
});

test("in every state, and after every change from it, keys are bound exactly when the window may write", () => {
  assert.equal(STATES.length, 8);
  let changes = 0;
  for (const facts of STATES) {
    const start = reach(facts);
    assert.equal(start.page.bound, mayWrite(facts), "reached " + JSON.stringify(facts));
    const place: Turn = [{ ...facts, isPlaced: true }, (it) => { it.access.placed(); }];
    const turned: readonly Turn[] = [
      ...(facts.isPlaced ? [] : [place]),
      [
        { ...facts, isReadOnly: !facts.isReadOnly },
        (it) => {
          if (facts.isReadOnly) it.access.held();
          else it.access.lost(REFUSED);
        }
      ],
      [{ ...facts, isPresenting: !facts.isPresenting }, (it) => { it.present(!facts.isPresenting); }]
    ];
    for (const [next, turn] of turned) {
      const it = reach(facts);
      turn(it);
      changes += 1;
      assert.equal(it.page.bound, mayWrite(next), JSON.stringify(facts) + " to " + JSON.stringify(next));
      assert.equal(it.access.mayWrite(), mayWrite(next));
      assert.equal(it.access.isReadOnly(), next.isReadOnly);
    }
  }
  assert.equal(changes, 20, "24, less the four that would take the page's saved edits off again");
});

test("a remount binds again when it may, and does nothing at all when it may not", () => {
  for (const facts of STATES) {
    const { access, calls } = reach(facts);
    calls.length = 0;
    access.arm();
    assert.deepEqual(calls, mayWrite(facts) ? ["arm"] : [], JSON.stringify(facts));
  }
});

test("losing the review unbinds, locks and shows the panel, in that order", () => {
  const { access, calls } = reach({ isPlaced: true, isReadOnly: false, isPresenting: false });
  calls.length = 0;
  access.lost(REFUSED);
  assert.deepEqual(calls, ["disarm", "lock", "panel: another window has it"]);
});

test("a second refusal only draws the panel again", () => {
  const { access, calls } = reach({ isPlaced: true, isReadOnly: true, isPresenting: false });
  calls.length = 0;
  access.lost({ reason: "still there" });
  assert.deepEqual(calls, ["panel: still there"]);
});

test("getting the review back: keys, controls, the panel, and last what waited for it", () => {
  const { access, calls } = reach({ isPlaced: true, isReadOnly: true, isPresenting: false });
  calls.length = 0;
  access.held();
  assert.deepEqual(calls, ["arm", "unlock", "panel away", "held again"]);
  calls.length = 0;
  access.held();
  assert.deepEqual(calls, [], "a window that holds the review is not given it again");
});

test("what waited for the review asks a window that is no longer read-only", () => {
  let asked: boolean | null = null;
  const access: Access = createAccess({
    isPresenting: () => false,
    armGestures: () => undefined,
    disarmGestures: () => undefined,
    lockCards: () => undefined,
    showRefusal: () => undefined,
    hideRefusal: () => undefined,
    heldAgain: () => {
      asked = access.isReadOnly();
    }
  });
  access.lost(REFUSED);
  access.held();
  assert.equal(asked, false);
});

test("getting the review back while presenting unlocks the controls and binds no key", () => {
  const { access, calls, page } = reach({ isPlaced: true, isReadOnly: true, isPresenting: true });
  calls.length = 0;
  access.held();
  assert.deepEqual(calls, ["unlock", "panel away", "held again"]);
  assert.equal(page.bound, false);
});

test("a page that starts hidden never binds its keys until it is shown", () => {
  const { access, calls, present } = world();
  present(true);
  access.placed();
  assert.equal(calls.includes("arm"), false);
  present(false);
  assert.equal(calls.at(-1), "arm");
});
