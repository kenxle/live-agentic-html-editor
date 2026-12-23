/*
 * read-when: Changing what goes in a post or how long something waits, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { KIND, STATE } from "../../../../../src/contract/record.ts";
import type { Item } from "../../../../../src/contract/record.ts";
import { newItem } from "../../../../../src/domain/item-revisions.ts";
import {
  EVENT_MAX_BYTES,
  POST_MAX_BYTES,
  POST_MAX_EVENTS,
  UNLOAD_MAX_BYTES,
  createPostPlanner
} from "../../../../../src/browser/review-layer/review/sync/post-plan.ts";
import type { PlanFacts, PostPlan } from "../../../../../src/browser/review-layer/review/sync/post-plan.ts";
import type { QueuedEvent } from "../../../../../src/browser/review-layer/storage/outbox.ts";

const NOW = 1000000;
const FACTS: PlanFacts = { now: NOW, reason: "ordinary", held: false, inFlight: new Set(), unloadBytesLeft: UNLOAD_MAX_BYTES };
const TYPED = { press: false, withdrawn: false };

const ready = (id: string, item: string, note = "x"): QueuedEvent => ({ event_id: id, item, event: "item.ready", draft: false, record: { note } });
const draft = (id: string, item: string, note = "x"): QueuedEvent => ({ ...ready(id, item, note), event: "item.content", draft: true });

function comment(state: Item["state"] = STATE.DRAFT): Item {
  return newItem({ kind: KIND.COMMENT, state, note: "n", page_origin: "http://127.0.0.1:4000", page_path: "/plan" });
}

function idsOf(plan: PostPlan): readonly string[] {
  return plan.kind === "post" ? plan.events.map((event) => event.event_id) : [];
}

test("a queue of 300 is two posts, in order, and the body is what the events are", () => {
  const planner = createPostPlanner("review-1");
  const queue = Array.from({ length: 300 }, (...[, at]) => ready("e" + String(at), "i" + String(at)));
  const first = planner.plan(queue, FACTS);
  assert.ok(first.kind === "post");
  assert.equal(first.events.length, POST_MAX_EVENTS);
  assert.equal(first.more, true);
  assert.deepEqual(JSON.parse(first.body), { review: "review-1", events: queue.slice(0, POST_MAX_EVENTS) });
  const second = planner.plan(queue.slice(POST_MAX_EVENTS), FACTS);
  assert.ok(second.kind === "post");
  assert.equal(second.more, false);
  assert.deepEqual([...idsOf(first), ...idsOf(second)], queue.map((event) => event.event_id));
});

test("a post stays under its bytes, counted as bytes and not as letters", () => {
  const planner = createPostPlanner("review-1");
  const wide = "\u20ac".repeat(200000);
  const queue = [ready("a", "x", wide), ready("b", "x", wide), ready("c", "y")];
  const plan = planner.plan(queue, FACTS);
  assert.ok(plan.kind === "post");
  assert.deepEqual(idsOf(plan), ["a"]);
  assert.equal(plan.more, true);
  assert.ok(Buffer.byteLength(plan.body) <= POST_MAX_BYTES);
});

test("an event over a post's size and under the server's goes alone", () => {
  const planner = createPostPlanner("review-1");
  const queue = [ready("small", "x"), ready("big", "y", "b".repeat(POST_MAX_BYTES + 10)), ready("last", "z")];
  assert.deepEqual(idsOf(planner.plan(queue, FACTS)), ["small"]);
  assert.deepEqual(idsOf(planner.plan(queue.slice(1), FACTS)), ["big"]);
});

test("an event the server can never take is named by itself, between two small ones", () => {
  const planner = createPostPlanner("review-1");
  const never = ready("never", "y", "b".repeat(EVENT_MAX_BYTES + 1));
  const queue = [ready("small", "x"), never, ready("last", "z")];
  assert.deepEqual(idsOf(planner.plan(queue, FACTS)), ["small"]);
  assert.deepEqual(planner.plan(queue.slice(1), FACTS), { kind: "never_fits", event: never });
  assert.deepEqual(idsOf(planner.plan(queue.slice(2), FACTS)), ["last"]);
});

test("a draft waits ten seconds from its item's last draft post; a ready item takes its own draft with it", () => {
  const planner = createPostPlanner("review-1");
  const first = [draft("d1", "x")];
  assert.deepEqual(idsOf(planner.plan(first, FACTS)), ["d1"], "nothing was posted for it yet");
  planner.sent(first, NOW);
  const next = [draft("d2", "x")];
  assert.deepEqual(planner.plan(next, { ...FACTS, now: NOW + 9999 }), { kind: "wait", until: NOW + 10000 });
  assert.deepEqual(idsOf(planner.plan(next, { ...FACTS, now: NOW + 10000 })), ["d2"]);
  const both = [draft("d2", "x"), draft("other", "y"), ready("r", "x")];
  assert.deepEqual(idsOf(planner.plan(both, { ...FACTS, now: NOW + 5 })), ["d2", "other", "r"]);
});

test("leaving the box or the page sends a waiting draft", () => {
  const planner = createPostPlanner("review-1");
  planner.sent([draft("d1", "x")], NOW);
  for (const reason of ["leaving_box", "everything", "page_leaving"] as const) {
    assert.deepEqual(idsOf(planner.plan([draft("d2", "x")], { ...FACTS, now: NOW + 5, reason })), ["d2"], reason);
  }
});

test("a post that failed gives a draft its old place in time back, and not over a change made since", () => {
  const planner = createPostPlanner("review-1");
  const item = comment();
  const queue = [draft("d", item.id)];
  planner.sent(queue, NOW)();
  assert.deepEqual(idsOf(planner.plan(queue, { ...FACTS, now: NOW + 5 })), ["d"]);

  planner.sent(queue, NOW);
  const undo = planner.sent(queue, NOW + 10000);
  planner.noteWrite(item, { press: false, withdrawn: true });
  undo();
  assert.deepEqual(idsOf(planner.plan(queue, { ...FACTS, now: NOW + 10005 })), ["d"], "taken off ready meanwhile, so it goes");
});

test("what a write waits: the debounce, the floor, and the debounce again when it leaves ready", () => {
  const planner = createPostPlanner("review-1");
  const item = comment();
  planner.noteWrite(item, TYPED);
  assert.equal(planner.dueInMs(item, NOW), 750);
  planner.sent([draft("d", item.id)], NOW);
  assert.equal(planner.dueInMs(item, NOW + 1000), 9000);
  assert.equal(planner.dueInMs(item, NOW + 9900), 750);
  assert.equal(planner.dueInMs({ ...item, state: STATE.READY }, NOW + 1000), 750);
  planner.noteWrite(item, { press: false, withdrawn: true });
  assert.equal(planner.dueInMs(item, NOW + 1000), 750);
});

test("presses go three seconds after the last, ten after the first, with everything of their item", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const planner = createPostPlanner("review-1");
  const choice = { ...comment(STATE.READY), kind: KIND.CHOICE };
  const queue = [ready("p", choice.id), ready("c", "comment")];
  planner.noteWrite(choice, { press: true, withdrawn: false });
  assert.deepEqual(idsOf(planner.plan(queue, FACTS)), ["c"]);
  assert.deepEqual(planner.plan(queue.slice(0, 1), FACTS), { kind: "wait", until: NOW + 3000 });
  for (let i = 0; i < 4; i += 1) {
    t.mock.timers.tick(2500);
    planner.noteWrite(choice, { press: true, withdrawn: false });
  }
  assert.deepEqual(idsOf(planner.plan(queue, { ...FACTS, now: NOW + 10000 })), ["p", "c"]);
  planner.sent(queue, NOW + 10000)();
  assert.deepEqual(idsOf(planner.plan(queue, { ...FACTS, now: NOW + 10001 })), ["p", "c"], "a failed post does not hold them again");
});

test("held, only read marks go", () => {
  const planner = createPostPlanner("review-1");
  const seen: QueuedEvent = { event_id: "s", item: "x", event: "reply.seen", stamp: "t" };
  assert.deepEqual(idsOf(planner.plan([ready("a", "x"), seen], { ...FACTS, held: true })), ["s"]);
  assert.deepEqual(planner.plan([ready("a", "x")], { ...FACTS, held: true }), { kind: "held" });
  assert.deepEqual(planner.plan([], { ...FACTS, held: true }), { kind: "nothing" });
});

test("what is in a post already is in no other", () => {
  const planner = createPostPlanner("review-1");
  const queue = [ready("a", "x"), ready("b", "y")];
  assert.deepEqual(idsOf(planner.plan(queue, { ...FACTS, inFlight: new Set(["a"]) })), ["b"]);
  assert.deepEqual(planner.plan(queue, { ...FACTS, inFlight: new Set(["a", "b"]) }), { kind: "nothing" });
});

test("a leaving page keeps back the item that does not fit, whole, and sends the small ones behind it", () => {
  const planner = createPostPlanner("review-1");
  const leaving = { ...FACTS, reason: "page_leaving" } as const;
  const queue = [draft("x1", "x", "short"), ready("x2", "x", "w".repeat(70000)), ready("a", "a"), ready("b", "b")];
  const plan = planner.plan(queue, leaving);
  assert.ok(plan.kind === "post");
  assert.deepEqual(idsOf(plan), ["a", "b"]);
  assert.ok(Buffer.byteLength(plan.body) <= UNLOAD_MAX_BYTES);
  assert.deepEqual(planner.plan(queue.slice(0, 2), leaving), { kind: "too_big_to_leave" });
  assert.deepEqual(planner.plan(queue.slice(2), { ...leaving, unloadBytesLeft: 100 }), { kind: "too_big_to_leave" });
});

test("a leaving page fills the budget it is given and not a byte more", () => {
  const planner = createPostPlanner("review-1");
  const queue = Array.from({ length: 80 }, (...[, at]) => ready("e" + String(at), "i" + String(at), "w".repeat(1000)));
  const plan = planner.plan(queue, { ...FACTS, reason: "page_leaving", unloadBytesLeft: 20000 });
  assert.ok(plan.kind === "post");
  const bytes = Buffer.byteLength(plan.body);
  assert.ok(bytes <= 20000 && bytes > 18000, String(bytes));
});
