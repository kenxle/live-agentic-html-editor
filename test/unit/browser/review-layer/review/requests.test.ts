/*
 * read-when: Changing what a request to Lahe carries or how long it waits, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { SERVICE_CONTRACT } from "../../../../../src/contract/service-contract.ts";
import { createRequests, saidBy } from "../../../../../src/browser/review-layer/review/sync/requests.ts";
import type { Answer, LayerRoute } from "../../../../../src/browser/review-layer/review/sync/requests.ts";

const TOKEN = "tok-SECRET-123";
const ORIGIN = "http://127.0.0.1:4999";
const ROUTES: readonly LayerRoute[] = [
  "events.append",
  "replies.poll",
  "records.read",
  "window.claim",
  "window.release",
  "review.end"
];

interface Call {
  readonly url: string;
  readonly init: RequestInit;
  reply(status: number, body?: unknown): void;
  fail(error: Error): void;
}

function rig(t: TestContext, leaving: { now: boolean } = { now: false }) {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1000000 });
  const calls: Call[] = [];
  const requests = createRequests({
    review: "review 1&x",
    token: TOKEN,
    serverOrigin: ORIGIN,
    isLeaving: () => leaving.now,
    fetch: (url, init) =>
      new Promise((resolve, reject) => {
        calls.push({
          url,
          init,
          reply: (status, body) => {
            resolve({
              ok: status < 300,
              status,
              json: () => (body === undefined ? Promise.reject(new SyntaxError("not JSON")) : Promise.resolve(body))
            });
          },
          fail: reject
        });
        init.signal?.addEventListener("abort", () => {
          reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
        });
      })
  });
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
  };
  const tick = async (ms: number): Promise<void> => {
    t.mock.timers.tick(ms);
    await settle();
  };
  const call = (index: number): Call => {
    const found = calls.at(index);
    assert.ok(found, "no call " + String(index));
    return found;
  };
  return { requests, calls, call, tick, settle };
}

const headersOf = (init: RequestInit): Record<string, string> => Object.fromEntries(new Headers(init.headers));

test("every route carries the token in its header and nowhere else, the client header, and JSON when it changes something", async (t) => {
  const r = rig(t);
  const changes: readonly LayerRoute[] = ["events.append", "window.claim", "window.release", "review.end"];
  const answers: Answer[] = [];
  for (const route of ROUTES) {
    const sent = r.requests.send(route, { query: { review: "review 1&x" }, body: '{"review":"review 1&x"}' });
    r.call(-1).fail(new Error("Invalid header value " + TOKEN));
    answers.push(await sent);
  }
  r.calls.forEach((call, index) => {
    const route = ROUTES[index] ?? "events.append";
    const headers = headersOf(call.init);
    assert.equal(headers["x-lahe-token"], TOKEN, route);
    assert.equal(headers["x-lahe-client"], "layer", route);
    assert.equal(headers["content-type"], changes.includes(route) ? "application/json" : undefined, route);
    assert.equal(call.init.redirect, "error", route);
    assert.equal(call.init.method, changes.includes(route) ? "POST" : "GET", route);
    assert.ok(call.url.startsWith(ORIGIN + "/lahe/v1/"), call.url);
    assert.ok(call.url.endsWith("?review=review%201%26x"), call.url);
    assert.equal(JSON.stringify([call.url, call.init.body]).includes(TOKEN), false, route);
  });
  assert.equal(JSON.stringify(answers.map((answer) => [answer, saidBy(answer)])).includes(TOKEN), false);
});

test("health carries no token and no header of ours, is not redirected, and is asked once at a time", async (t) => {
  const r = rig(t);
  const first = r.requests.askHealth();
  const second = r.requests.askHealth();
  assert.equal(r.calls.length, 1);
  assert.equal(r.call(0).url, ORIGIN + "/lahe/v1/health?review=review%201%26x");
  assert.deepEqual(headersOf(r.call(0).init), {});
  assert.equal(r.call(0).init.redirect, "error");
  r.call(0).reply(200, { address_known: false, service_contract: SERVICE_CONTRACT - 1 });
  const answer = await first;
  assert.deepEqual(answer, { answered: true, addressKnown: false, olderThanPage: SERVICE_CONTRACT - 1, reviewRetired: false });
  assert.deepEqual(await second, answer);
});

test("health answers of the wrong types say nothing, and a status or a failure is no answer", async (t) => {
  const r = rig(t);
  const cases: readonly (readonly [number, unknown, boolean])[] = [
    [200, { address_known: "no", service_contract: "1" }, true],
    [200, [1], true],
    [200, { service_contract: SERVICE_CONTRACT + 1 }, true],
    [200, undefined, false],
    [500, { address_known: false }, false]
  ];
  for (const [status, body, answered] of cases) {
    const asked = r.requests.askHealth();
    r.call(-1).reply(status, body);
    assert.deepEqual(await asked, { answered, addressKnown: null, olderThanPage: null, reviewRetired: false }, JSON.stringify(body));
  }
});

test("an answer that names another address changes nothing about where the next request goes", async (t) => {
  const r = rig(t);
  const first = r.requests.send("replies.poll");
  r.call(0).reply(200, { helper: "http://evil.example", location: "http://evil.example" });
  await first;
  void r.requests.send("replies.poll");
  assert.equal(r.call(1).url, ORIGIN + "/lahe/v1/replies");
});

test("the answers are five kinds, and a body that is not JSON is an empty one", async (t) => {
  const leaving = { now: false };
  const r = rig(t, leaving);
  const ask = async (act: (call: Call) => void): Promise<Answer> => {
    const sent = r.requests.send("events.append", { body: "{}" });
    act(r.call(-1));
    return sent;
  };
  assert.deepEqual(await ask((c) => { c.reply(200, { accepted: [] }); }), { kind: "ok", status: 200, body: { accepted: [] } });
  assert.deepEqual(await ask((c) => { c.reply(200); }), { kind: "ok", status: 200, body: null });
  assert.deepEqual(await ask((c) => { c.reply(410); }), { kind: "refused", status: 410, body: null });
  assert.deepEqual(await ask((c) => { c.fail(new TypeError("Failed to fetch")); }), { kind: "failed", reason: "Failed to fetch" });
  assert.deepEqual(await ask((c) => { c.fail(Object.assign(new Error("gone"), { name: "AbortError" })); }), { kind: "left" });
  leaving.now = true;
  assert.deepEqual(await ask((c) => { c.fail(new TypeError("Failed to fetch")); }), { kind: "left" });
});

test("an error that repeats the token is told without it", async (t) => {
  const { requests, call } = rig(t);
  const asked = requests.send("events.append");
  call(0).reply(500, { error: { message: "bad header x-lahe-token: " + TOKEN }, reason: TOKEN });
  const answer = await asked;
  assert.ok(!JSON.stringify(answer).includes(TOKEN));
  assert.equal(saidBy(answer), "bad header x-lahe-token: (token)");
  const second = requests.send("window.claim");
  call(1).reply(409, { granted: false, [TOKEN]: 1 });
  assert.deepEqual(await second, { kind: "refused", status: 409, body: { granted: false, [TOKEN]: 1 } }, "only what is said is changed");
});

test("with no fetch there is no network, and nothing waits", async () => {
  const requests = createRequests({ review: "r", token: "t", serverOrigin: ORIGIN, fetch: null, isLeaving: () => false });
  const answer = await requests.send("replies.poll");
  assert.equal(answer.kind, "failed");
  assert.equal(requests.oldestWaiting(), null);
});

test("the limit doubles after a request runs out, for its own kind, and an answer sets it back", async (t) => {
  const r = rig(t);
  const waits: number[] = [];
  const runOut = async (route: LayerRoute, ms: number): Promise<void> => {
    const sent = r.requests.send(route);
    await r.tick(ms - 1);
    assert.equal(r.call(-1).init.signal?.aborted, false, route + " given up before " + String(ms));
    await r.tick(1);
    const answer = await sent;
    assert.equal(answer.kind, "timed_out");
    waits.push(answer.waitedMs);
  };
  await runOut("events.append", 30000);
  await runOut("events.append", 60000);
  await runOut("replies.poll", 30000);
  await runOut("events.append", 120000);
  await runOut("events.append", 120000);
  const answered = r.requests.send("events.append");
  r.call(-1).reply(503);
  await answered;
  await runOut("events.append", 30000);
  assert.deepEqual(waits, [30000, 60000, 30000, 120000, 120000, 30000]);
  assert.equal(r.requests.timeouts(), 6);
});

test("a request a person waits for stays at 30 seconds", async (t) => {
  const r = rig(t);
  for (const personWaits of [false, true, true]) {
    const sent = r.requests.send("review.end", { personWaits });
    await r.tick(30000);
    assert.equal((await sent).kind, "timed_out");
  }
});

test("a request still waiting at 10 seconds is reported once, with when it was sent, and goes on waiting", async (t) => {
  const r = rig(t);
  const reported: number[] = [];
  const sent = r.requests.send("replies.poll", { onStillWaiting: (at) => reported.push(at) });
  assert.equal(r.requests.oldestWaiting(), 1000000);
  await r.tick(9999);
  assert.deepEqual(reported, []);
  await r.tick(15000);
  assert.deepEqual(reported, [1000000]);
  r.call(0).reply(200, {});
  assert.equal((await sent).kind, "ok");
  assert.equal(r.requests.oldestWaiting(), null);
});

test("stopping clears the report of a waiting request", async (t) => {
  const r = rig(t);
  const reported: number[] = [];
  void r.requests.send("replies.poll", { onStillWaiting: (at) => reported.push(at) });
  r.requests.stop();
  await r.tick(20000);
  assert.deepEqual(reported, []);
});

test("the bytes of keepalive posts still out are counted until they are answered", async (t) => {
  const r = rig(t);
  const sent = r.requests.send("events.append", { body: "é".repeat(100), keepalive: true });
  void r.requests.send("events.append", { body: "xxxx" });
  assert.equal(r.call(0).init.keepalive, true);
  assert.equal(r.call(1).init.keepalive, undefined);
  assert.equal(r.requests.keepaliveInFlight(), 200);
  r.call(0).reply(200, {});
  await sent;
  assert.equal(r.requests.keepaliveInFlight(), 0);
});

test("what a failed answer said, for the message behind a chip", () => {
  const cases: readonly (readonly [Answer, string | null])[] = [
    [{ kind: "timed_out", waitedMs: 30000 }, "the helper accepted the connection and did not answer within 30000ms"],
    [{ kind: "failed", reason: "Failed to fetch" }, "Failed to fetch"],
    [{ kind: "refused", status: 500, body: { error: { message: "disk full", code: "X" } } }, "disk full"],
    [{ kind: "refused", status: 500, body: { error: { code: "X" } } }, "X"],
    [{ kind: "refused", status: 500, body: { error: { message: 7 } } }, "HTTP 500"],
    [{ kind: "refused", status: 502, body: "no" }, "HTTP 502"],
    [{ kind: "left" }, null],
    [{ kind: "ok", status: 200, body: null }, null]
  ];
  for (const [answer, said] of cases) assert.equal(saidBy(answer), said, JSON.stringify(answer));
});

test("health says that a review is retired only with the word itself, and an older server says nothing", async (t) => {
  const r = rig(t);
  for (const [said, retired] of [[true, true], [false, false], ["true", false], [1, false], [undefined, false]] as const) {
    const asked = r.requests.askHealth();
    r.call(-1).reply(200, { ok: true, review_retired: said });
    assert.equal((await asked).reviewRetired, retired, String(said));
  }
});
