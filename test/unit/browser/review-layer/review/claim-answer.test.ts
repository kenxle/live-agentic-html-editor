/*
 * read-when: Reading a new field of the answer to a claim, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { parseClaimAnswer } from "../../../../../src/browser/review-layer/review/sync/claim-answer.ts";
import type { Answer } from "../../../../../src/browser/review-layer/review/sync/requests.ts";

const ok = (body: unknown): Answer => ({ kind: "ok", status: 200, body });
const no = (body: unknown): Answer => ({ kind: "refused", status: 409, body });
const DEFAULT = "The helper says this review is already open in another window.";

test("a grant carries the secret and the beats the server offers", () => {
  assert.deepEqual(
    parseClaimAnswer(ok({ granted: true, session_secret: "s", took_over: true, heartbeat_seconds: 10, quiet_heartbeat_seconds: 300 })),
    { kind: "granted", secret: "s", tookOver: true, beatMs: 10000, quietBeatMs: 300000 }
  );
});

test("a grant of the wrong types is a grant with nothing in it", () => {
  const empty = { kind: "granted", secret: null, tookOver: false, beatMs: null, quietBeatMs: null };
  for (const body of [null, [], "yes", { session_secret: 7, took_over: "true", heartbeat_seconds: "10", quiet_heartbeat_seconds: -1 }]) {
    assert.deepEqual(parseClaimAnswer(ok(body)), empty, JSON.stringify(body));
  }
});

test("a beat that is too short or too long to be meant is no beat", () => {
  for (const seconds of [0, -1, 1e-9, 0.5, 86401, 1e300, NaN]) {
    const answer = parseClaimAnswer(ok({ heartbeat_seconds: seconds, quiet_heartbeat_seconds: seconds }));
    assert.deepEqual(answer, { kind: "granted", secret: null, tookOver: false, beatMs: null, quietBeatMs: null }, String(seconds));
  }
});

test("an answer that says it was not granted is a refusal, whatever its status", () => {
  assert.equal(parseClaimAnswer(ok({ granted: false, reason: "held" })).kind, "refused");
});

test("a refusal says so in its body, and its reason is text only", () => {
  assert.deepEqual(parseClaimAnswer(no({ granted: false, deposed: true, reason: "<b>open</b>", quiet_heartbeat_seconds: 300 })), {
    kind: "refused",
    deposed: true,
    reason: "The helper says <b>open</b>",
    beatMs: null,
    quietBeatMs: 300000
  });
  const bare = { kind: "refused", deposed: false, reason: DEFAULT, beatMs: null, quietBeatMs: null };
  assert.deepEqual(parseClaimAnswer(no({ granted: false, reason: { a: 1 }, deposed: "yes" })), bare);
  assert.deepEqual(parseClaimAnswer(no({ error: { code: "PROTO_SECOND_WINDOW", detail: 4 } })), bare);
  assert.deepEqual(parseClaimAnswer(no({ error: { code: "PROTO_SECOND_WINDOW", detail: "held" } })), { ...bare, reason: "The helper says held" });
});

test("anything else is no answer, and no answer is never a refusal", () => {
  const answers: readonly Answer[] = [
    no({ error: { code: "PROTO_UNAUTHORIZED" } }),
    no(null),
    no("granted: false"),
    { kind: "failed", reason: "x" },
    { kind: "timed_out", waitedMs: 30000 },
    { kind: "left" }
  ];
  for (const answer of answers) assert.deepEqual(parseClaimAnswer(answer), { kind: "no_answer" }, JSON.stringify(answer));
});
