/*
 * read-when: Changing when the page says that it cannot reach Lahe, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { codeForStatus, judge } from "../../../../../src/browser/review-layer/review/sync/connection-judge.ts";
import type { Gap, JudgeFacts } from "../../../../../src/browser/review-layer/review/sync/connection-judge.ts";
import type { HealthAnswer } from "../../../../../src/browser/review-layer/review/sync/requests.ts";

const T = 1000000;
const UP: HealthAnswer = { answered: true, addressKnown: true, olderThanPage: null, reviewRetired: false };
const SILENT: HealthAnswer = { answered: false, addressKnown: null, olderThanPage: null, reviewRetired: false };
const UNKNOWN: HealthAnswer = { ...UP, addressKnown: false };
const TOO_OLD_TO_SAY: HealthAnswer = { ...UP, addressKnown: null };
const GAP: Gap = { since: T, last: "failed", healthWasUp: false, unknownSince: null };
const REFUSED: Gap = { ...GAP, healthWasUp: true };
const FACTS: JudgeFacts = {
  now: T + 10000,
  gap: GAP,
  health: SILENT,
  standing: null,
  oldestWaiting: null,
  lastAcceptedAt: T
};

const DOWN = "HELPER_UNREACHABLE";
const TOKEN = "SYNC_UNAUTHORIZED";
const ADDRESS = "SYNC_ORIGIN_NOT_ALLOWED";

const ROWS: readonly (readonly [string, Partial<JudgeFacts>, ReturnType<typeof judge>["raise"]])[] = [
  ["silent for ten seconds", {}, DOWN],
  ["silent for less", { now: T + 9999 }, null],
  ["up, and requests unanswered: a slow server, or one that lets requests hang", { gap: { ...GAP, last: "unanswered" }, health: UP }, DOWN],
  ["back since the request that failed: the next one says", { health: UP }, null],
  ["up before and after a request that failed at once", { gap: REFUSED, health: UP }, TOKEN],
  ["the same for less than ten seconds", { gap: REFUSED, health: UP, now: T + 9999 }, null],
  ["the same with a server too old to speak of addresses: never the address", { gap: REFUSED, health: TOO_OLD_TO_SAY }, TOKEN],
  ["a first no about the address", { health: UNKNOWN }, null],
  ["the same no five seconds on", { gap: { ...GAP, unknownSince: T + 5000 }, health: UNKNOWN }, ADDRESS],
  ["the same no a moment short of five seconds", { gap: { ...GAP, unknownSince: T + 5001 }, health: UNKNOWN }, null],
  ["a review that was retired, at once", { now: T, health: { ...UNKNOWN, reviewRetired: true } }, "PROTO_REVIEW_RETIRED"]
];

for (const [name, facts, raise] of ROWS) {
  test("the page is told " + String(raise) + ": " + name, () => {
    assert.equal(judge({ ...FACTS, ...facts }).raise, raise);
  });
}

test("a yes about the address forgets an earlier no", () => {
  const { gap } = judge({ ...FACTS, gap: { ...GAP, unknownSince: T }, health: UP });
  assert.equal(gap.unknownSince, null);
  assert.equal(gap.healthWasUp, true);
});

test("a restart does not swap one chip for another: silence after a refusal has ten seconds of its own", () => {
  const refused = { ...FACTS, gap: REFUSED, standing: ADDRESS } as const;
  assert.deepEqual(judge(refused), { gap: { ...REFUSED, since: T + 10000, healthWasUp: false }, raise: null });
  assert.equal(judge({ ...refused, oldestWaiting: T + 7000 }).gap.since, T + 7000, "from when the open question was asked");
});

test("a status the page can read names what it refuses, and never says silence", () => {
  assert.equal(codeForStatus(401), TOKEN);
  assert.equal(codeForStatus(403), ADDRESS);
  for (const status of [400, 404, 410, 413, 500, 503]) assert.equal(codeForStatus(status), "SYNC_NOT_STORED");
});
