/*
 * read-when: Work is posted late, twice or not at all, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import type { TestContext } from "node:test";
import type { Failure } from "../../../../../src/contract/failures.ts";
import { KIND, STATE } from "../../../../../src/contract/record.ts";
import type { Item } from "../../../../../src/contract/record.ts";
import { newItem } from "../../../../../src/domain/item-revisions.ts";
import { createItemEvents } from "../../../../../src/browser/review-layer/review/sync/item-events.ts";
import { createPostPlanner } from "../../../../../src/browser/review-layer/review/sync/post-plan.ts";
import { createPoster } from "../../../../../src/browser/review-layer/review/sync/poster.ts";
import type { FlushResult } from "../../../../../src/browser/review-layer/review/sync/poster.ts";
import { createRefusals } from "../../../../../src/browser/review-layer/review/sync/refusals.ts";
import { createRequests } from "../../../../../src/browser/review-layer/review/sync/requests.ts";
import type { Answer } from "../../../../../src/browser/review-layer/review/sync/requests.ts";
import { memoryStorage } from "../../../../../src/browser/review-layer/storage/browser-storage.ts";
import { createStore } from "../../../../../src/browser/review-layer/storage/store.ts";

const REVIEW = "review-1";

interface Post {
  readonly at: number;
  readonly ids: readonly string[];
  readonly items: readonly string[];
  readonly keepalive: boolean;
  answer(status: number, body: unknown): void;
  cut(): void;
  accept(): void;
}

function rig(t: TestContext) {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1000000 });
  const page: { leaving: boolean; stopped: "blocked" | "retired" | "older_server" | null } = { leaving: false, stopped: null };
  const storage = { copies: 0, full: false, reads: 0, markWrites: 0 };
  const memory = memoryStorage();
  const store = createStore({
    locks: null,
    backing: {
      getItem: (key) => {
        storage.reads += 1;
        return memory.getItem(key);
      },
      setItem: (key, value) => {
        if (storage.full) throw Object.assign(new Error("full"), { name: "QuotaExceededError" });
        if (key.startsWith("lahe.acked")) storage.markWrites += 1;
        memory.setItem(key, value);
      },
      removeItem: (key) => {
        memory.removeItem(key);
      }
    }
  });
  const posts: Post[] = [];
  const log: string[] = [];
  const failures: Failure[] = [];
  const answers: Answer[] = [];
  const requests = createRequests({
    review: REVIEW,
    token: "t",
    helperOrigin: "http://127.0.0.1:4999",
    isLeaving: () => page.leaving,
    fetch: (...[, init]) =>
      new Promise((resolve, reject) => {
        const parsed: unknown = JSON.parse(typeof init.body === "string" ? init.body : "{}");
        const sent = sentIn(parsed);
        const answer = (status: number, body: unknown): void => {
          resolve({ ok: status < 300, status, json: () => Promise.resolve(body) });
        };
        posts.push({
          at: Date.now(),
          ids: sent.map((event) => event.id),
          items: sent.map((event) => event.item),
          keepalive: init.keepalive === true,
          answer,
          cut: () => {
            reject(new TypeError("Failed to fetch"));
          },
          accept: () => {
            answer(200, { accepted: sent.map((event) => event.id) });
          }
        });
        init.signal?.addEventListener("abort", () => {
          reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
        });
      })
  });
  const planner = createPostPlanner(REVIEW);
  const events = createItemEvents(REVIEW, store);
  const poster = createPoster({
    review: REVIEW,
    store: {
      ...store,
      pendingEvents: (review) => {
        storage.copies += 1;
        return store.pendingEvents(review);
      }
    },
    planner,
    refusals: createRefusals({
      review: REVIEW,
      store,
      onFailure: (raised) => failures.push(raised),
      onItemRefused: (id) => log.push("refused " + id)
    }),
    requests,
    stoppedBy: () => page.stopped,
    isLeaving: () => page.leaving,
    onAccepted: (count) => {
      log.push("accepted " + String(count));
      throw new Error("listener");
    },
    onAnswer: (answer) => answers.push(answer),
    onStillWaiting: (sentAt) => log.push("waiting " + String(sentAt)),
    onQueueChanged: () => log.push("queue"),
    onFailure: (raised) => failures.push(raised)
  });
  t.after(() => {
    poster.stop();
    t.mock.timers.reset();
  });
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 40; i += 1) await Promise.resolve();
  };
  return {
    page,
    store,
    storage,
    posts,
    log,
    failures,
    answers,
    planner,
    poster,
    settle,
    async advance(ms: number, each?: () => void): Promise<void> {
      await settle();
      for (let done = 0; done < ms; done += 50) {
        t.mock.timers.tick(50);
        await settle();
        each?.();
        await settle();
      }
    },
    post(index: number): Post {
      const found = posts.at(index);
      assert.ok(found, "no post " + String(index));
      return found;
    },
    queue(item: Item): string {
      store.write(REVIEW, item);
      const event = events.written(item, false);
      store.queueEvent(REVIEW, event);
      planner.noteWrite(item, { press: false, withdrawn: false });
      poster.noteWrite();
      return event.event_id;
    }
  };
}

function sentIn(body: unknown): readonly { readonly id: string; readonly item: string }[] {
  if (typeof body !== "object" || body === null || !("events" in body) || !Array.isArray(body.events)) return [];
  return body.events.map((event: unknown) => ({ id: textAt(event, "event_id"), item: textAt(event, "item") }));
}

function textAt(value: unknown, key: string): string {
  const found: unknown = typeof value === "object" && value !== null ? Reflect.get(value, key) : null;
  return typeof found === "string" ? found : "";
}

function comment(note = "n", state: Item["state"] = STATE.READY): Item {
  return newItem({ kind: KIND.COMMENT, state, note, page_origin: "http://127.0.0.1:4000", page_path: "/plan" });
}

test("an accepted event leaves the queue, its item is confirmed, and a listener that throws changes nothing", async (t) => {
  const r = rig(t);
  const item = comment();
  r.queue(item);
  const flushed = r.poster.flush();
  assert.equal(r.poster.state(), "in_flight");
  r.post(0).accept();
  assert.deepEqual(await flushed, { outcome: "posted", sent: 1, remaining: 0 });
  assert.equal(r.store.pendingCount(REVIEW), 0);
  assert.equal(r.store.acknowledgedRev(REVIEW, item.id), item.rev);
  assert.ok(r.log.includes("accepted 1"));
  assert.equal(r.poster.state(), "idle");
  assert.equal(r.poster.untakenSince(), null);
  assert.deepEqual(r.poster.counters(), { posts: 1, postsFailed: 0, acknowledged: 1 });
});

test("300 accepted events are marked in one write a batch, two batches, one at a time and in order", async (t) => {
  const r = rig(t);
  const ids = Array.from({ length: 300 }, (...[, at]) => r.queue(comment(String(at))));
  void r.poster.flush();
  await r.advance(500);
  assert.equal(r.posts.length, 1, "the next batch waits for the answer");
  r.post(0).accept();
  await r.advance(50);
  assert.equal(r.posts.length, 2, "and goes as soon as it is here");
  r.post(1).accept();
  await r.advance(50);
  assert.deepEqual(r.posts.flatMap((post) => post.ids), ids);
  assert.equal(r.storage.markWrites, 2);
  assert.equal(r.store.pendingCount(REVIEW), 0);
});

test("a post that fails is tried again with a growing wait, for ever, and one accepted post starts it over", async (t) => {
  const r = rig(t);
  r.queue(comment());
  void r.poster.flush();
  r.post(0).cut();
  await r.advance(130000, () => {
    r.posts.at(-1)?.cut();
  });
  const at = r.posts.map((post) => post.at);
  assert.deepEqual(
    at.slice(1).map((time, i) => time - (at[i] ?? 0)),
    [250, 500, 1000, 2000, 5000, 10000, 30000, 30000, 30000]
  );
  assert.equal(r.poster.state(), "retrying");
  assert.equal(r.poster.untakenSince(), 1000000);
  await r.advance(30000, () => {
    r.posts.at(-1)?.accept();
  });
  assert.equal(r.store.pendingCount(REVIEW), 0);
  const before = r.posts.length;
  r.queue(comment());
  void r.poster.flush();
  r.posts.at(-1)?.cut();
  await r.advance(300);
  assert.equal(r.posts.length, before + 2, "the short wait again");
});

test("an event the answer names under neither list goes again after the wait, not at once", async (t) => {
  const r = rig(t);
  r.queue(comment("taken"));
  const forgotten = r.queue(comment("forgotten"));
  void r.poster.flush();
  r.post(0).answer(200, { accepted: r.post(0).ids.slice(0, 1) });
  await r.advance(200);
  assert.equal(r.posts.length, 1);
  await r.advance(9800, () => {
    r.posts.at(-1)?.answer(200, { accepted: [] });
  });
  const more = r.posts.slice(1).length;
  assert.ok(more <= 5, "in ten seconds: " + String(more));
  assert.ok(r.posts.slice(1).every((post) => post.ids.join() === forgotten));
  assert.equal(r.answers.at(-1)?.kind, "refused", "an answer that names nothing stored nothing");
});

test("a press on Send during a post goes when the post ends", async (t) => {
  const r = rig(t);
  r.queue(comment("one"));
  void r.poster.flush();
  r.queue(comment("two"));
  assert.deepEqual(await r.poster.flush(), { outcome: "busy", sent: 0, remaining: 2, busy: true });
  r.post(0).accept();
  await r.advance(50);
  assert.equal(r.posts.length, 2);
});

test("an armed wait keeps its earliest deadline, and the strongest reason it was given", async (t) => {
  const r = rig(t);
  const item = comment("a", STATE.DRAFT);
  r.queue(item);
  void r.poster.flush();
  r.post(0).accept();
  await r.settle();
  r.queue({ ...item, note: "ab" });
  r.poster.schedule(1000);
  r.poster.schedule(5000, "leaving_box");
  await r.advance(900);
  assert.equal(r.posts.length, 1);
  await r.advance(150);
  assert.equal(r.posts.length, 2, "at the first deadline, past the draft's own wait");
});

test("held work is not copied poll after poll, read marks go, and letting go is noticed", async (t) => {
  const r = rig(t);
  r.store.setHeld(REVIEW, true);
  for (let i = 0; i < 300; i += 1) r.queue(comment(String(i)));
  assert.equal((await r.poster.flush()).outcome, "held");
  const copies = r.storage.copies;
  const reads = r.storage.reads;
  for (let i = 0; i < 10; i += 1) r.poster.pollAnswered();
  assert.equal(r.storage.copies, copies);
  assert.ok(r.storage.reads - reads <= 20, "two reads a tick: " + String(r.storage.reads - reads));
  r.store.setHeld(REVIEW, false);
  r.poster.pollAnswered();
  assert.equal(r.posts.length, 1);
});

test("everything goes past Hold, and a draft's wait", (t) => {
  const r = rig(t);
  r.store.setHeld(REVIEW, true);
  r.queue(comment("a", STATE.DRAFT));
  void r.poster.flush("everything");
  assert.equal(r.posts.length, 1);
});

test("a stopped page posts nothing and keeps the queue", async (t) => {
  const r = rig(t);
  r.queue(comment());
  for (const why of ["blocked", "retired", "older_server"] as const) {
    r.page.stopped = why;
    assert.deepEqual(await r.poster.flush("everything"), { outcome: why, sent: 0, remaining: 1 });
    r.poster.pollAnswered();
  }
  assert.equal(r.poster.state(), "refused");
  assert.equal(r.posts.length, 0);
});

test("a post answered that the review is gone is the last one", async (t) => {
  const r = rig(t);
  r.queue(comment());
  void r.poster.flush();
  r.page.stopped = "retired";
  r.post(0).answer(410, { error: { code: "PROTO_REVIEW_RETIRED" } });
  await r.advance(60000);
  assert.equal(r.posts.length, 1);
  assert.equal(r.store.pendingCount(REVIEW), 1);
});

test("a page that leaves sends beside the post in flight what that one does not carry, inside one budget", async (t) => {
  const r = rig(t);
  r.queue(comment("w".repeat(30000)));
  r.page.leaving = true;
  void r.poster.flush("page_leaving");
  r.queue(comment("v".repeat(40000)));
  const small = r.queue(comment("small"));
  void r.poster.flush("page_leaving");
  assert.equal(r.posts.length, 2);
  assert.deepEqual(r.post(1).ids, [small], "the large one would push out the goodbye");
  assert.ok(r.posts.every((post) => post.keepalive));
  assert.deepEqual(await r.poster.flush("page_leaving"), { outcome: "oversize", sent: 0, remaining: 3, oversize: true });
});

test("a post the browser cut off as the page went is no failure, and goes again if the page stayed", async (t) => {
  const r = rig(t);
  r.queue(comment());
  r.page.leaving = true;
  const flushed = r.poster.flush("page_leaving");
  r.post(0).cut();
  assert.equal((await flushed).outcome, "left");
  assert.deepEqual(r.poster.counters(), { posts: 1, postsFailed: 0, acknowledged: 0 });
  assert.equal(r.poster.untakenSince(), null);
  r.page.leaving = false;
  r.poster.pollAnswered();
  assert.equal(r.posts.length, 2);
});

test("a full storage while an answer is written down is told, and does not post the same words without pause", async (t) => {
  const r = rig(t);
  r.queue(comment());
  void r.poster.flush();
  r.storage.full = true;
  r.post(0).accept();
  await r.advance(3000, () => {
    r.posts.at(-1)?.accept();
  });
  assert.equal(r.failures[0]?.code, "STORAGE_QUOTA");
  assert.equal(r.store.pendingCount(REVIEW), 1, "the event stays queued");
  assert.ok(r.posts.length <= 5, String(r.posts.length));
});

test("an event too large for the server leaves the queue and its card says so; the rest goes", (t) => {
  const r = rig(t);
  const large = comment("b".repeat(8000001));
  r.queue(large);
  r.queue(comment("small"));
  void r.poster.flush();
  assert.equal(r.posts.length, 1);
  assert.equal(r.post(0).ids.length, 1);
  assert.equal(r.store.refusedFor(REVIEW, large.id)?.code, "RUN_EVENT_REFUSED");
  assert.equal(r.store.readItem(REVIEW, large.id)?.note?.length, 8000001, "the words stay in the record");
  assert.equal(r.store.pendingCount(REVIEW), 1);
});

test("draining waits for the post in flight, sends batch after batch, held or not, and stops when it gets nowhere", async (t) => {
  const r = rig(t);
  r.queue(comment("out"));
  void r.poster.flush();
  r.store.setHeld(REVIEW, true);
  for (let i = 0; i < 900; i += 1) r.queue(comment(String(i)));
  const drained: { result: FlushResult | null } = { result: null };
  void r.poster.drain().then((result) => {
    drained.result = result;
  });
  await r.settle();
  assert.equal(r.posts.length, 1);
  await r.advance(500, () => {
    r.posts.at(-1)?.accept();
  });
  assert.deepEqual(drained.result, { outcome: "posted", sent: 100, remaining: 0 });
  assert.equal(r.posts.length, 6);

  r.queue(comment("never named"));
  const stuck = r.poster.drain();
  await r.settle();
  r.post(-1).answer(200, {});
  assert.equal((await stuck).outcome, "failed");
});

test("draining does not wait a second time for a server that let the last post run out", async (t) => {
  const r = rig(t);
  r.queue(comment());
  void r.poster.flush();
  const drained = r.poster.drain();
  await r.advance(30000);
  assert.deepEqual(await drained, { outcome: "timed_out", sent: 0, remaining: 1, waitedMs: 30000 });
  assert.equal(r.posts.length, 1);
});

test("leaving the box does not hammer a server that is being retried, and a wrong reason throws", async (t) => {
  const r = rig(t);
  assert.equal((await r.poster.flushNow("blur")).outcome, "nothing");
  r.queue(comment());
  void r.poster.flush();
  r.post(0).cut();
  await r.settle();
  assert.equal((await r.poster.flushNow("hide")).outcome, "retrying");
  r.poster.reachableAgain();
  await r.advance(50);
  assert.equal(r.posts.length, 2, "heard from again: the queue goes at once");
  assert.throws(() => {
    Reflect.apply((reason: "blur") => r.poster.flushNow(reason), null, ["whenever"]);
  }, /must be one of/);
});

test("work is untaken from when it was due, not from when a slow server let it out", async (t) => {
  const r = rig(t);
  r.queue(comment("one"));
  void r.poster.flush();
  await r.advance(1000);
  r.queue(comment("two"));
  void r.poster.flush();
  await r.advance(7000);
  r.post(0).accept();
  await r.advance(100);
  assert.equal(r.posts.length, 2);
  assert.equal(r.poster.dueSince(), 1001000);
  assert.ok((r.poster.untakenSince() ?? 0) >= 1008000, "the server is taking the words, so posting is not stuck");
  r.post(1).accept();
  await r.settle();
  assert.equal(r.poster.dueSince(), null);
});

test("ending a review twice at once waits for the words both times", async (t) => {
  const r = rig(t);
  r.queue(comment("out"));
  void r.poster.flush();
  r.queue(comment("behind it"));
  const both = Promise.all([r.poster.drain(), r.poster.drain()]);
  await r.advance(300, () => {
    r.posts.at(-1)?.accept();
  });
  assert.deepEqual((await both).map((drained) => drained.remaining), [0, 0]);
});

test("draining goes on for what is typed while it waits, and does not spin on a full storage", async (t) => {
  const r = rig(t);
  r.queue(comment("one"));
  const drained = r.poster.drain();
  await r.settle();
  for (let i = 0; i < 3; i += 1) r.queue(comment("typed meanwhile"));
  await r.advance(200, () => {
    r.posts.at(-1)?.accept();
  });
  assert.equal((await drained).remaining, 0);
  const before = r.posts.length;
  r.queue(comment("kept"));
  r.storage.full = true;
  const stuck = r.poster.drain();
  await r.settle();
  r.post(-1).accept();
  assert.equal((await stuck).remaining, 1);
  assert.equal(r.posts.length, before + 1);
});
