/*
 * read-when: Review here instead, or ending a review, says or does the wrong thing.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { endReview, takeReviewHere } from "../../../../../src/browser/review-layer/review/review-ends.ts";
import type { EndResult } from "../../../../../src/browser/review-layer/review/sync/sync-types.ts";
import type { TakeoverAnswer } from "../../../../../src/browser/review-layer/review/sync/window-hold.ts";
import type { EndOutcome } from "../../../../../src/browser/review-layer/rail/rail-types.ts";
import { END_REVIEW } from "../../../../../src/browser/review-layer/rail/end-review-words.ts";
import type { WindowClaim } from "../../../../../src/browser/review-layer/storage/window-claim.ts";
import { failure } from "../../../../../src/contract/failures.ts";
import { STATE } from "../../../../../src/contract/record.ts";
import { createFixtures } from "../../../../support/data/record-fixtures.ts";

const LOCK_REFUSED: WindowClaim = {
  acquired: false,
  holder: null,
  failure: failure("SECOND_WINDOW_REFUSED"),
  reason: "This review is already open in another tab.",
  unchecked: false
};
const LOCKED: WindowClaim = {
  acquired: true,
  holder: { window_id: "w", since: null, path: null },
  failure: null,
  reason: null,
  unchecked: false
};

async function takeOver(world: {
  readonly answer: TakeoverAnswer;
  readonly lock?: WindowClaim | Error;
  readonly readOnly?: boolean;
}): Promise<{ readonly calls: readonly string[]; readonly answer: TakeoverAnswer }> {
  const calls: string[] = [];
  const answer = await takeReviewHere({
    reviewId: "review-1",
    store: {
      claimWindow: () => {
        calls.push("the browser's lock");
        const lock = world.lock ?? LOCKED;
        return lock instanceof Error ? Promise.reject(lock) : Promise.resolve(lock);
      }
    },
    sync: {
      takeover: () => {
        calls.push("the server");
        return Promise.resolve(world.answer);
      }
    },
    rail: {
      markRefusalPending: () => {
        calls.push("the button waits");
        return true;
      },
      showRefusal: (info) => {
        calls.push("panel: " + String(info.reason) + (info.tried ? " (tried)" : ""));
        return true;
      }
    },
    isReadOnly: () => world.readOnly !== false,
    onFailure: (raised) => {
      calls.push("chip: " + raised.code + " " + JSON.stringify(raised.detail));
    }
  });
  return { calls, answer };
}

const REFUSED: TakeoverAnswer = { ok: false, why: "refused", reason: "Another window has it." };
const ASKED = ["the button waits", "the browser's lock", "the server"];

test("Review here asks the browser's lock first, then the server, and a yes says nothing", async () => {
  const { calls, answer } = await takeOver({ answer: { ok: true } });
  assert.deepEqual(calls, ASKED);
  assert.deepEqual(answer, { ok: true });
});

test("a lock that fails does not stop the server from being asked", async () => {
  const { calls } = await takeOver({ answer: { ok: true }, lock: new Error("no locks here") });
  assert.deepEqual(calls, ASKED);
});

test("still refused in a read-only window: the panel says why and can be pressed again", async () => {
  const { calls } = await takeOver({ answer: REFUSED });
  assert.deepEqual(calls, [...ASKED, "panel: Another window has it. (tried)"]);
});

test("the reason is the server's, else the lock's, else the plain sentence", async () => {
  const silent: TakeoverAnswer = { ok: false, why: "refused", reason: "" };
  const locked = await takeOver({ answer: silent, lock: LOCK_REFUSED });
  assert.equal(locked.calls.at(-1), "panel: This review is already open in another tab. (tried)");
  const neither = await takeOver({ answer: silent });
  assert.equal(neither.calls.at(-1), "panel: The review is still open in another window. (tried)");
});

test("in a window that holds the review a refusal is a chip, and no answer is nothing", async () => {
  const refused = await takeOver({ answer: REFUSED, readOnly: false });
  assert.deepEqual(refused.calls, [...ASKED, 'chip: SECOND_WINDOW_REFUSED "Another window has it."']);
  const silent = await takeOver({
    answer: { ok: false, why: "no_answer", reason: "the helper could not be reached" },
    readOnly: false
  });
  assert.deepEqual(silent.calls, ASKED);
});

const ENDED: EndResult = { ok: true, endedAt: "2026-08-24T12:00:00.000Z", outstandingKept: 1, unsent: 0, reason: null };

async function end(world: { readonly result?: EndResult; readonly edits?: number; readonly list?: "saved" | "not saved" | "throws" }) {
  const calls: string[] = [];
  const fixtures = createFixtures({ seed: "ends" });
  let asked: { readonly unanswered?: number; readonly drafts?: number } = {};
  let outcome: EndOutcome | null = null;
  await endReview({
    records: () => [
      fixtures.comment({ state: STATE.READY }),
      fixtures.comment({ state: STATE.READY }),
      fixtures.comment({ state: STATE.DRAFT })
    ],
    sync: {
      endReview: () => {
        calls.push("end");
        return Promise.resolve(world.result ?? ENDED);
      }
    },
    rail: {
      promptEndReview: async (prompt) => {
        asked = { unanswered: prompt.unanswered ?? 0, drafts: prompt.drafts ?? 0 };
        outcome = (await prompt.run?.()) ?? null;
        return { confirmed: true, result: outcome };
      },
      selectTab: (tab) => {
        calls.push("tab " + tab);
        return "active";
      },
      setActiveFilter: (filter) => {
        calls.push("filter " + filter);
        return filter;
      }
    },
    edits: () => ({
      rowCount: () => world.edits ?? 0,
      exportList: () => {
        calls.push("list");
        if (world.list === "throws") return Promise.reject(new Error("no download"));
        return Promise.resolve({ ok: world.list !== "not saved", reason: null, text: "", count: 1 });
      }
    })
  });
  return { calls, asked, outcome };
}

test("ending counts the whole review, and ends before it lists the hand edits", async () => {
  const { calls, asked, outcome } = await end({ edits: 2 });
  assert.deepEqual(asked, { unanswered: 2, drafts: 1 });
  assert.deepEqual(calls, ["end", "tab active", "filter edits", "list"]);
  assert.deepEqual(outcome, { ok: true, message: END_REVIEW.ENDED_WITH_LIST });
});

test("with no hand edit there is no list, and no filter that would show an empty tab", async () => {
  const { calls, outcome } = await end({});
  assert.deepEqual(calls, ["end", "tab active"]);
  assert.deepEqual(outcome, { ok: true, message: END_REVIEW.ENDED_NO_EDITS });
});

test("a list that could not be saved does not leave the review open", async () => {
  for (const list of ["not saved", "throws"] as const) {
    assert.deepEqual((await end({ edits: 1, list })).outcome, { ok: true, message: END_REVIEW.ENDED });
  }
});

test("words that are still queued are said to be", async () => {
  const { outcome } = await end({ result: { ...ENDED, unsent: 2 } });
  assert.deepEqual(outcome, { ok: true, message: END_REVIEW.ENDED_NO_EDITS + " " + END_REVIEW.UNSENT });
});

test("a review that did not end says so and lists nothing", async () => {
  const { calls, outcome } = await end({
    edits: 1,
    result: { ok: false, endedAt: null, outstandingKept: null, unsent: 0, reason: "not reached" }
  });
  assert.deepEqual(calls, ["end"]);
  assert.deepEqual(outcome, { ok: false, message: END_REVIEW.FAILED, detail: "not reached" });
});
