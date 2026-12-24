/*
 * read-when: A connection chip stays, or does not come, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import type { TestContext } from "node:test";
import type { Failure } from "../../../../../src/contract/failures.ts";
import { blocksLahe, createConnection } from "../../../../../src/browser/review-layer/review/sync/connection.ts";
import type { Answer, HealthAnswer } from "../../../../../src/browser/review-layer/review/sync/requests.ts";

const T = 1000000;
const HELPER = "http://127.0.0.1:4999";
const UP: HealthAnswer = { answered: true, addressKnown: true, olderThanPage: null, reviewRetired: false };
const SILENT: HealthAnswer = { ...UP, answered: false, addressKnown: null };
const OK: Answer = { kind: "ok", status: 200, body: {} };
const CUT: Answer = { kind: "failed", reason: "Failed to fetch" };
const refused = (status: number, code = "X"): Answer => ({ kind: "refused", status, body: { error: { code, message: "no" } } });

const DOWN = "HELPER_UNREACHABLE";
const NOT_STORED = "SYNC_NOT_STORED";
const RETIRED = "PROTO_REVIEW_RETIRED";

function rig(t: TestContext) {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: T });
  const page: { watched: boolean; leaving: boolean; untaken: number | null; oldest: number | null; health: HealthAnswer | null } = {
    watched: true,
    leaving: false,
    untaken: null,
    oldest: null,
    health: SILENT
  };
  const told: string[] = [];
  const raised: Failure[] = [];
  const counts = { health: 0, back: 0, askedAgain: 0 };
  const connection = createConnection({
    page: () => ({ review: "review-1", href: "http://page/plan", origin: "http://page", serverOrigin: HELPER }),
    requests: {
      askHealth: () => {
        counts.health += 1;
        return page.health === null ? new Promise(() => undefined) : Promise.resolve(page.health);
      },
      oldestWaiting: () => page.oldest
    },
    untakenSince: () => page.untaken,
    isWatched: () => page.watched,
    isLeaving: () => page.leaving,
    askAgain: () => {
      counts.askedAgain += 1;
    },
    onRaise: (failure) => {
      told.push("+" + failure.code);
      raised.push(failure);
    },
    onClear: (code) => told.push("-" + code),
    onBack: () => {
      counts.back += 1;
    },
    onChange: () => undefined
  });
  t.after(() => {
    connection.stop();
    t.mock.timers.reset();
  });
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
  };
  return {
    page,
    told,
    raised,
    counts,
    connection,
    settle,
    async tick(ms: number): Promise<void> {
      for (let left = ms; left > 0; left -= 100) {
        t.mock.timers.tick(Math.min(left, 100));
        await settle();
      }
    },
    async sleep(ms: number): Promise<void> {
      t.mock.timers.tick(ms);
      await settle();
    }
  };
}

test("a silence shorter than ten seconds says nothing; at ten it does, once, and any accepted request ends it", async (t) => {
  const r = rig(t);
  for (let i = 0; i < 10; i += 1) {
    await r.connection.answered(CUT, Date.now(), "poll");
    await r.tick(999);
  }
  assert.deepEqual(r.told, []);
  await r.tick(10);
  await r.connection.answered(CUT, Date.now(), "poll");
  await r.connection.answered(CUT, Date.now(), "poll");
  assert.deepEqual(r.told, ["+" + DOWN]);
  assert.equal(r.connection.standing(), DOWN);
  r.connection.accepted();
  assert.deepEqual(r.told, ["+" + DOWN, "-" + DOWN]);
  assert.equal(r.counts.back, 1, "the queue is sent now");
  r.connection.accepted();
  assert.equal(r.counts.back, 1);
  assert.equal(r.told.length, 2, "a healthy page clears nothing");
});

test("a page that slept with the answer waiting says nothing", async (t) => {
  const r = rig(t);
  r.page.oldest = T;
  await r.connection.answered(CUT, T, "poll");
  await r.sleep(40000);
  r.connection.accepted();
  await r.tick(30000);
  assert.deepEqual(r.told, []);
});

test("a page that slept, with a server that is gone: said five seconds after waking", async (t) => {
  const r = rig(t);
  r.page.oldest = T;
  await r.connection.answered(CUT, T, "poll");
  await r.sleep(40000);
  assert.deepEqual(r.told, []);
  await r.tick(4900);
  assert.deepEqual(r.told, []);
  await r.tick(200);
  assert.deepEqual(r.told, ["+" + DOWN]);
});

test("a request that failed on waking is not judged by the time the page slept", async (t) => {
  const r = rig(t);
  await r.sleep(40000);
  await r.connection.answered(CUT, T, "poll");
  assert.deepEqual(r.told, []);
  await r.tick(11000);
  assert.deepEqual(r.told, ["+" + DOWN]);
});

test("the note that a request still waits, when late, judges nothing either", async (t) => {
  const r = rig(t);
  r.page.oldest = T;
  r.page.health = null;
  await r.sleep(40000);
  r.connection.stillWaiting(T, "poll");
  assert.deepEqual(r.told, []);
  await r.tick(5000);
  assert.deepEqual(r.told, ["+" + DOWN]);
});

test("a third late timer in one silence is judged", async (t) => {
  const r = rig(t);
  r.page.oldest = T;
  await r.connection.answered(CUT, T, "poll");
  await r.sleep(12000);
  await r.sleep(8000);
  assert.deepEqual(r.told, []);
  await r.sleep(8000);
  assert.deepEqual(r.told, ["+" + DOWN]);
});

test("a page with no question open asks before it judges, and an answer sends a real request", async (t) => {
  const r = rig(t);
  await r.connection.answered(CUT, T, "poll");
  r.page.health = UP;
  await r.tick(10000);
  assert.equal(r.counts.askedAgain, 1);
  assert.deepEqual(r.told, []);
});

test("posts the server answers with an error: said after ten seconds, cleared by an accepted post and by no poll", async (t) => {
  const r = rig(t);
  r.page.untaken = T;
  await r.connection.answered(refused(500), T, "post");
  await r.tick(9999);
  assert.deepEqual(r.told, []);
  await r.tick(1);
  assert.deepEqual(r.told, ["+" + NOT_STORED]);
  await r.connection.answered(OK, Date.now(), "poll");
  assert.equal(r.connection.standing(), NOT_STORED);
  r.page.untaken = null;
  await r.connection.answered(OK, Date.now(), "post");
  assert.deepEqual(r.told, ["+" + NOT_STORED, "-" + NOT_STORED]);
  assert.equal(r.counts.health, 0, "an answer is no reason to ask health");
});

test("polls the server answers with an error say nothing, and end a silence", async (t) => {
  const r = rig(t);
  await r.connection.answered(CUT, T, "poll");
  await r.tick(10000);
  await r.connection.answered(CUT, Date.now(), "poll");
  assert.deepEqual(r.told, ["+" + DOWN]);
  await r.connection.answered(refused(500), Date.now(), "poll");
  assert.deepEqual(r.told, ["+" + DOWN, "-" + DOWN]);
  await r.tick(60000);
  assert.equal(r.told.length, 2);
});

test("posts that are cut off while polls are answered are said to be not stored", async (t) => {
  const r = rig(t);
  r.page.health = UP;
  r.page.untaken = T;
  for (let i = 0; i < 12; i += 1) {
    await r.connection.answered(CUT, Date.now(), "post");
    await r.connection.answered(OK, Date.now(), "poll");
    assert.deepEqual(r.told, i < 11 ? [] : ["+" + NOT_STORED], String(i));
    await r.tick(i < 9 ? 1000 : 500);
  }
});

test("a post left hanging while polls are answered is said after ten seconds, and polls do not clear it", async (t) => {
  const r = rig(t);
  r.page.untaken = T;
  r.page.oldest = T;
  r.page.health = null;
  await r.tick(10000);
  r.connection.accepted();
  r.connection.stillWaiting(T, "post");
  assert.deepEqual(r.told, ["+" + DOWN]);
  r.connection.accepted();
  assert.equal(r.connection.standing(), DOWN);
  assert.equal(r.counts.back, 1, "the next try of that post does not wait out an old backoff");
});

test("only the server's own word retires a review: its code on a post, or its health", async (t) => {
  const r = rig(t);
  await r.connection.answered(refused(410), T, "post");
  await r.connection.answered(refused(410, RETIRED), T, "poll");
  assert.equal(r.connection.isRetired(), false);
  await r.connection.answered(refused(410, RETIRED), T, "post");
  assert.equal(r.connection.isRetired(), true);
  assert.deepEqual(r.told, ["+" + RETIRED]);
  r.connection.accepted();
  await r.connection.answered(CUT, T, "poll");
  await r.tick(60000);
  assert.deepEqual(r.told, ["+" + RETIRED], "nothing takes it back, and nothing is said beside it");
});

test("health that says retired is believed at a start and after a request the browser hid", async (t) => {
  const r = rig(t);
  r.connection.healthSaid(UP);
  assert.equal(r.connection.isRetired(), false);
  r.page.health = { ...UP, reviewRetired: true };
  await r.connection.answered(CUT, T, "poll");
  assert.deepEqual(r.told, ["+" + RETIRED]);
  assert.equal(r.connection.isRetired(), true);
});

test("a hidden page is judged by nothing, and an open question gets ten seconds when it is shown", async (t) => {
  const r = rig(t);
  await r.connection.answered(CUT, T, "poll");
  r.page.watched = false;
  r.connection.hidden();
  await r.connection.answered(CUT, Date.now(), "post");
  r.connection.stillWaiting(T, "poll");
  await r.tick(60000);
  assert.deepEqual(r.told, []);
  r.page.watched = true;
  r.page.oldest = Date.now() - 20000;
  r.connection.shownAgain();
  await r.tick(9999);
  assert.deepEqual(r.told, []);
  await r.tick(1);
  assert.deepEqual(r.told, ["+" + DOWN]);
});

test("a page that leaves is told nothing", async (t) => {
  const r = rig(t);
  r.page.leaving = true;
  await r.connection.answered(CUT, T, "poll");
  await r.connection.answered(refused(500), T, "post");
  await r.tick(20000);
  assert.deepEqual(r.told, []);
  assert.equal(r.counts.health, 0);
});

test("a blocked page says so at once, alone, and no request opens it again", async (t) => {
  const r = rig(t);
  r.connection.blockedByPolicy();
  assert.equal(r.connection.isBlocked(), true);
  r.connection.accepted();
  await r.connection.answered(CUT, T, "poll");
  await r.tick(60000);
  assert.deepEqual(r.told, ["+CSP_REFUSED"]);
});

test("a policy blocks Lahe only when it is enforced and names Lahe's own address", () => {
  const event = { effectiveDirective: "connect-src", blockedURI: HELPER + "/lahe/v1/events" };
  assert.equal(blocksLahe(event, HELPER), true);
  assert.equal(blocksLahe({ ...event, blockedURI: HELPER }, HELPER), true);
  assert.equal(blocksLahe({ violatedDirective: "connect-src 'self'", blockedURI: HELPER }, HELPER), true);
  assert.equal(blocksLahe({ ...event, disposition: "report" }, HELPER), false);
  assert.equal(blocksLahe({ ...event, effectiveDirective: "img-src" }, HELPER), false);
  assert.equal(blocksLahe({ ...event, blockedURI: HELPER + "9/x" }, HELPER), false);
  assert.equal(blocksLahe({ ...event, blockedURI: "https://metrics.example" }, HELPER), false);
  assert.equal(blocksLahe({ effectiveDirective: "connect-src" }, HELPER), false);
});

test("the page has heard Lahe once a request was accepted, not before", async (t) => {
  const r = rig(t);
  await r.connection.answered(refused(500), T, "poll");
  assert.equal(r.connection.heard(), false);
  r.connection.accepted();
  assert.equal(r.connection.heard(), true);
});

test("work that failed while the page was hidden is sent as soon as the page is shown and hears Lahe", async (t) => {
  const r = rig(t);
  r.page.watched = false;
  r.connection.hidden();
  await r.connection.answered(CUT, T, "post");
  r.page.watched = true;
  r.connection.shownAgain();
  r.connection.accepted();
  assert.equal(r.counts.back, 1);
  await r.connection.answered(CUT, Date.now(), "poll");
  await r.connection.answered(refused(500), Date.now(), "poll");
  r.connection.accepted();
  assert.equal(r.counts.back, 1, "a server that answered with an error was not away");
});
