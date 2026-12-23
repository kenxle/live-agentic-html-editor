/*
 * read-when: Changing what the reviewer or the agent is told about a lost record.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { markLost } from "../../../../../src/browser/review-layer/review/lost-state.ts";
import type { Refusal } from "../../../../../src/browser/review-layer/review/record-place.ts";
import { replaying } from "../../../../../src/browser/review-layer/review/replay-context.ts";
import type { Item } from "../../../../../src/contract/record.ts";
import { createFixtures } from "../../../../support/data/record-fixtures.ts";

const REFUSAL: Refusal = {
  bound: false,
  via: "words",
  reason: "no_text_match",
  failureCode: "ANCHOR_NO_TEXT_MATCH",
  considered: 0,
  survivors: 0,
  element: null
};

function world() {
  const badges: { readonly code: string; readonly message: string }[] = [];
  const calls: string[] = [];
  const page = { settling: { isSettling: () => false, owe: () => undefined }, changes: () => null };
  const on = replaying({
    items: [],
    cards: {
      cardBadges: () => badges,
      setCardBadge: (id, failure) => {
        calls.push("badge on " + id + " " + failure.code);
        badges.push({ code: failure.code, message: failure.message });
      },
      clearCardBadge: (id, code) => {
        calls.push("clear on " + id + " " + code);
      }
    },
    persist: () => {
      calls.push("persist");
    }
  });
  return { badges, calls, lose: (item: Item) => markLost(item, REFUSAL, on, page) };
}

const comment = (): Item => createFixtures({ seed: "lost" }).comment({ region: { ref: null, label: null, lost: null, accepted_page_texts: [], check_reopen: null } });

test("a loss that is news is written down and shown", () => {
  const { calls, lose } = world();
  const item = comment();
  lose(item);
  assert.deepEqual(calls, ["persist", "badge on " + item.id + " ANCHOR_NO_TEXT_MATCH"]);
});

test("a record that was lost before this load shows its badge, and nothing is written again", () => {
  const { badges, calls, lose } = world();
  const item = comment();
  lose(item);
  badges.length = 0;
  calls.length = 0;
  lose(item);
  assert.deepEqual(calls, ["badge on " + item.id + " ANCHOR_NO_TEXT_MATCH"]);
});

test("a badge that stands is not set again", () => {
  const { calls, lose } = world();
  const item = comment();
  lose(item);
  calls.length = 0;
  for (let pass = 0; pass < 5; pass += 1) lose(item);
  assert.deepEqual(calls, []);
});
