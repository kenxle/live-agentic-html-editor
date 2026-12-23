/*
 * read-when: An answer does not reach its card, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import type { TestContext } from "node:test";
import type { Attention } from "../../../../../src/browser/review-layer/review/sync/attention.ts";
import { createReplyPoll, parsePollBody } from "../../../../../src/browser/review-layer/review/sync/reply-poll.ts";
import type { PolledEvent } from "../../../../../src/browser/review-layer/review/sync/reply-poll.ts";
import type { Answer, Ask } from "../../../../../src/browser/review-layer/review/sync/requests.ts";

const ok = (body: unknown): Answer => ({ kind: "ok", status: 200, body });

function rig(t: TestContext) {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1000000 });
  const asked: { readonly at: number; readonly query: Ask["query"]; answer(answer: Answer): void }[] = [];
  const page: { attention: Attention; throwOn: string | null; throwAll: boolean; judged: () => Promise<void> } = {
    attention: "focused",
    throwOn: null,
    throwAll: false,
    judged: () => Promise.resolve()
  };
  const log: string[] = [];
  const handled: string[] = [];
  const poll = createReplyPoll({
    review: "review-1",
    pagePath: () => "/plan",
    requests: {
      send: (...[, ask]) =>
        new Promise((resolve) => {
          asked.push({ at: Date.now(), query: ask?.query, answer: resolve });
        })
    },
    attention: () => page.attention,
    onAnswer: (answer) => {
      log.push("answer " + answer.kind);
      return page.judged();
    },
    onStillWaiting: () => undefined,
    onFileTime: (value) => {
      log.push("file " + String(value));
      if (page.throwAll) throw new Error("listener");
    },
    onReplies: (events: readonly PolledEvent[]) => {
      for (const event of events) {
        const id = String(event["event_id"]);
        if (page.throwAll || page.throwOn === id) throw new Error("listener");
        handled.push(id);
      }
    },
    onAgentLiveness: (value) => {
      log.push("agent " + String(value["state"]));
      if (page.throwAll) throw new Error("listener");
    },
    onStampCarriable: (value) => {
      log.push("stamp " + String(value));
      if (page.throwAll) throw new Error("listener");
    },
    after: () => log.push("after")
  });
  t.after(() => {
    poll.stop();
    t.mock.timers.reset();
  });
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
  };
  return {
    page,
    asked,
    log,
    handled,
    poll,
    settle,
    async answer(body: unknown): Promise<void> {
      asked.at(-1)?.answer(ok(body));
      await settle();
    },
    async tick(ms: number): Promise<void> {
      for (let left = ms; left > 0; left -= 100) {
        t.mock.timers.tick(Math.min(left, 100));
        await settle();
      }
    }
  };
}

test("an answer of the wrong types is an empty one", () => {
  const empty = { events: [], seq: null, targetMtime: undefined, stampCarriable: null, liveness: null };
  for (const body of [null, 7, "x", [], { events: {}, seq: "4", stamp_carriable: "yes", agent_liveness: [] }, { seq: -1 }, { seq: 1.5 }]) {
    assert.deepEqual(parsePollBody(body), empty, JSON.stringify(body));
  }
  const event = { event_id: "__proto__", text: "<b>x</b>" };
  assert.deepEqual(
    parsePollBody({ events: [null, "x", [event], event], seq: 4, target_mtime: 9, stamp_carriable: false, agent_liveness: { state: "none" } }),
    { events: [event], seq: 4, targetMtime: 9, stampCarriable: false, liveness: { state: "none" } }
  );
});

test("one poll a second after the start, then a second after each answer, and never two at once", async (t) => {
  const r = rig(t);
  r.poll.start();
  await r.tick(999);
  assert.equal(r.asked.length, 0);
  await r.tick(1);
  assert.deepEqual(r.asked[0]?.query, { review: "review-1", since: 0, page_path: "/plan" });
  await r.tick(20000);
  assert.equal(r.asked.length, 1);
  await r.answer({ events: [], seq: 3 });
  await r.tick(1000);
  assert.equal(r.asked.length, 2);
  assert.equal(r.asked[1]?.query?.["since"], 3);
});

test("a poll every thirty seconds without focus, none hidden, and one at once on coming back", async (t) => {
  const r = rig(t);
  r.poll.start();
  await r.tick(1000);
  await r.answer({});
  r.page.attention = "visible";
  r.poll.pace();
  await r.tick(29999);
  assert.equal(r.asked.length, 1);
  await r.tick(1);
  assert.equal(r.asked.length, 2);
  await r.answer({});
  r.page.attention = "hidden";
  r.poll.pace();
  await r.tick(120000);
  assert.equal(r.asked.length, 2);
  assert.equal(r.poll.isPolling(), false);
  r.page.attention = "focused";
  r.poll.soon();
  r.poll.soon();
  assert.equal(r.asked.length, 3);
  await r.answer({});
  r.poll.soon();
  assert.equal(r.asked.length, 3, "one was sent in the last second");
});

test("the poll at the start goes whatever the page's focus does in that second", async (t) => {
  const r = rig(t);
  r.poll.start();
  r.page.attention = "hidden";
  r.poll.pace();
  await r.tick(1000);
  assert.equal(r.asked.length, 1);
  await r.answer({});
  await r.tick(60000);
  assert.equal(r.asked.length, 1);
});

test("an answer is read in its order, and each thing is told when it changed", async (t) => {
  const r = rig(t);
  const body = { events: [{ event_id: "a" }], seq: 1, target_mtime: "m1", stamp_carriable: true, agent_liveness: { state: "none", last_reply_at: "x" } };
  void r.poll.now();
  await r.answer(body);
  assert.deepEqual(r.log, ["answer ok", "file m1", "stamp true", "agent none", "after"]);
  assert.deepEqual(r.handled, ["a"]);
  r.log.length = 0;
  void r.poll.now();
  await r.answer({ ...body, events: [], agent_liveness: { state: "none", last_reply_at: "y" } });
  assert.deepEqual(r.log, ["answer ok", "file m1", "after"], "nothing the rail draws changed");
  assert.equal(r.poll.stampCarriable(), true);
});

test("the place in the log moves only after the answers were handled, so none is lost to a listener that throws once", async (t) => {
  const r = rig(t);
  r.page.throwOn = "b";
  void r.poll.now();
  await r.answer({ events: [{ event_id: "a" }, { event_id: "b" }, { event_id: "c" }], seq: 3 });
  assert.equal(r.poll.cursor(), 0);
  assert.ok(r.handled.includes("c"), "one bad answer does not keep the ones behind it");
  assert.equal(r.poll.repliesSeen().length, 0);
  r.page.throwOn = null;
  void r.poll.now();
  assert.equal(r.asked.at(-1)?.query?.["since"], 0, "asked for again");
  await r.answer({ events: [{ event_id: "a" }, { event_id: "b" }, { event_id: "c" }], seq: 3 });
  assert.equal(r.poll.cursor(), 3);
  assert.ok(r.handled.includes("b"));
  assert.equal(r.poll.repliesSeen().length, 3);
});

test("a listener that always throws does not have the same answers handled for ever, and every listener is guarded", async (t) => {
  const r = rig(t);
  r.page.throwAll = true;
  for (let i = 0; i < 3; i += 1) {
    assert.equal(r.poll.cursor(), 0);
    void r.poll.now();
    await r.answer({ events: [{ event_id: "a" }], seq: 3, target_mtime: "m", stamp_carriable: true, agent_liveness: { state: "x" } });
  }
  assert.equal(r.poll.cursor(), 3);
  assert.equal(r.log.filter((line) => line === "after").length, 3);
});

test("the last fifty events are kept", async (t) => {
  const r = rig(t);
  void r.poll.now();
  await r.answer({ events: Array.from({ length: 60 }, (...[, at]) => ({ event_id: String(at) })), seq: 60 });
  assert.deepEqual(r.poll.repliesSeen().map((event) => event["event_id"]).slice(0, 2), ["10", "11"]);
  assert.equal(r.poll.repliesSeen().length, 50);
});

test("a stopped poll asks nothing, and an answer that comes after is not handled", async (t) => {
  const r = rig(t);
  r.poll.start();
  await r.tick(1000);
  r.poll.stop();
  await r.answer({ events: [{ event_id: "a" }], seq: 3 });
  await r.tick(60000);
  assert.equal(r.asked.length, 1);
  assert.deepEqual(r.handled, []);
});

test("polling goes on after an answer that nothing could read, and after one that could not be judged", async (t) => {
  const r = rig(t);
  r.poll.start();
  await r.tick(1000);
  await r.answer({ agent_liveness: { state: { toString: 1, valueOf: 1 } } });
  await r.tick(1000);
  assert.equal(r.asked.length, 2, "a field that is no text");
  r.page.judged = () => Promise.reject(new Error("judge"));
  await r.answer({});
  await r.tick(1000);
  assert.equal(r.asked.length, 3, "a judge that failed");
});
