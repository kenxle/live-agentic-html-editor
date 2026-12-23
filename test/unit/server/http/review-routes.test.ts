/*
 * read-when: Changing src/server/http/review-routes.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { WAKE } from "../../../../src/contract/agent-commands.ts";
import { EVENT } from "../../../../src/contract/events.ts";
import { STATE } from "../../../../src/contract/record.ts";
import { NEW_BLOCKS_MAX } from "../../../../src/contract/run-limits.ts";
import { buildRunAfter } from "../../../../src/domain/run-record.ts";
import { project } from "../../../../src/server/store/review-projection.ts";
import { createFixtures } from "../../../support/data/record-fixtures.ts";
import { itemOf, listOf, objectOf, rig } from "./support/rig.ts";
import type { Rig } from "./support/rig.ts";

const REVIEW = "r_end";

function end(made: Rig): ReturnType<Rig["call"]> {
  return made.call("review.end", { review: REVIEW });
}

function post(made: Rig, events: readonly unknown[]): ReturnType<Rig["call"]> {
  return made.call("events.append", { review: REVIEW, body: { events } });
}

test("outstanding_kept counts ready items, not lines in the event log", (t) => {
  const made = rig(t);
  made.make(REVIEW);
  for (const id of ["itm_one", "itm_two"]) {
    const item = itemOf("note " + id, { id });
    const draft = { ...item, state: STATE.DRAFT };
    post(made, [made.ready(REVIEW, draft, EVENT.ITEM_CREATED)]);
    for (let keystroke = 0; keystroke < 20; keystroke += 1) post(made, [made.ready(REVIEW, draft, EVENT.ITEM_CONTENT)]);
    post(made, [made.ready(REVIEW, item)]);
  }
  assert.ok(made.deps.log.read(REVIEW).length > 40);
  const answer = end(made);
  assert.equal(answer.status, 200);
  assert.equal(answer.body["outstanding_kept"], 2);
  assert.equal(typeof answer.body["ended_at"], "string");
});

test("a draft is not outstanding work, and neither is a handled item", (t) => {
  const made = rig(t);
  made.make(REVIEW);
  const handled = itemOf("already fixed", { id: "itm_handled" });
  post(made, [
    made.ready(REVIEW, itemOf("open", { id: "itm_open" })),
    made.ready(REVIEW, itemOf("still typing", { id: "itm_draft", state: STATE.DRAFT }), EVENT.ITEM_CREATED),
    made.ready(REVIEW, handled)
  ]);
  made.deps.log.append(REVIEW, [
    {
      event: EVENT.REPLY_FOLDED,
      event_id: "ev_folded",
      review: REVIEW,
      item: handled.id,
      rev: handled.rev,
      accepted: true,
      state: STATE.HANDLED,
      reply: { status: "handled", agent: "claude" }
    }
  ]);
  assert.equal(end(made).body["outstanding_kept"], 1);
});

test("ending appends review.archived, the projection reads ended_at off it, and the log is not read whole", (t) => {
  const made = rig(t);
  made.make(REVIEW);
  post(made, [made.ready(REVIEW, itemOf("one", { id: "itm_one" }))]);
  made.call("replies.poll", { review: REVIEW });
  assert.equal(project(REVIEW, made.deps.log.read(REVIEW)).review.ended_at, null);
  const whole = t.mock.method(fs, "readFileSync");
  const answer = end(made);
  assert.equal(whole.mock.calls.filter((call) => String(call.arguments[0]).endsWith("events.jsonl")).length, 0);
  const events = made.deps.log.read(REVIEW);
  assert.equal(events.filter((event) => event.event === EVENT.REVIEW_ARCHIVED).length, 1);
  const after = project(REVIEW, events);
  assert.equal(after.review.ended_at, answer.body["ended_at"]);
  assert.equal(after.pages[0]?.items.length, 1);
});

test("ending a review wakes the session that owns it", (t) => {
  const made = rig(t);
  made.make(REVIEW, "s_end");
  post(made, [made.ready(REVIEW, itemOf("two paragraphs", { id: "itm_one" }))]);
  const before = made.wake("s_end").length;
  const answer = end(made);
  const lines = made.wake("s_end");
  assert.equal(answer.body["woke"], true);
  assert.equal(lines.length, before + 1);
  const last = lines.at(-1);
  assert.equal(last?.["kind"], WAKE.KIND.ENDED);
  assert.equal(last["review"], REVIEW);
  assert.equal(last["item"], undefined);
  assert.equal(typeof last["drain"], "string");
  assert.equal(JSON.stringify(last).includes("two paragraphs"), false);
});

test("pressing the door twice wakes the session once", (t) => {
  const made = rig(t);
  made.make(REVIEW, "s_end");
  end(made);
  const after = made.wake("s_end").length;
  const second = end(made);
  assert.equal(made.wake("s_end").length, after);
  assert.equal(second.body["woke"], false);
});

test("a review with no owning session ends without a wake and without a throw", (t) => {
  const made = rig(t);
  made.make(REVIEW);
  const answer = end(made);
  assert.equal(typeof answer.body["ended_at"], "string");
  assert.equal(answer.body["woke"], false);
});

test("a feed that cannot take the end line fails neither the end nor the answer", (t) => {
  const made = rig(t);
  made.make(REVIEW, "s_end");
  t.mock.method(made.deps.agentSessions.wake, "appendReviewEnded", () => {
    throw new Error("ENOSPC");
  });
  const answer = end(made);
  assert.equal(answer.status, 200);
  assert.equal(answer.body["woke"], false);
});

test("a retired review takes no events", (t) => {
  const made = rig(t);
  made.make(REVIEW);
  made.deps.reviews.retire(REVIEW);
  const before = made.deps.log.read(REVIEW).length;
  const answer = post(made, [made.ready(REVIEW, itemOf("late"))]);
  assert.equal(answer.status, 410);
  assert.equal(answer.code, "PROTO_REVIEW_RETIRED");
  assert.equal(made.deps.log.read(REVIEW).length, before);
});

test("events that are no list are refused, and nothing is written", (t) => {
  const made = rig(t);
  made.make(REVIEW);
  const before = made.deps.log.read(REVIEW).length;
  for (const events of [{}, "ev", 3, null, undefined]) {
    const answer = made.call("events.append", { review: REVIEW, body: { events } });
    assert.equal(answer.status, 400, JSON.stringify(events));
  }
  assert.equal(made.deps.log.read(REVIEW).length, before);
});

test("every rejection has a code", (t) => {
  const made = rig(t);
  made.make(REVIEW);
  const event = made.ready(REVIEW, itemOf("x"));
  const answer = post(made, [
    7,
    { ...event, event_id: "" },
    { ...event, event_id: "ev_type", event: "nonsense" },
    { ...event, event_id: "ev_seen", event: EVENT.REPLY_SEEN, item: "" }
  ]);
  assert.equal(answer.status, 200);
  assert.deepEqual(
    listOf(answer.body["rejected"]).map((entry) => objectOf(entry)["code"]),
    ["EVENT_NOT_AN_OBJECT", "EVENT_ID_MISSING", "EVENT_TYPE_UNKNOWN", "READ_MARK_REFUSED"]
  );
});

test("a post of none, of 200 and of 5,000 events is taken whole", (t) => {
  const made = rig(t);
  made.make(REVIEW);
  for (const count of [0, 200, 5000]) {
    const events = Array.from({ length: count }, (...[, at]) =>
      made.ready(REVIEW, itemOf("t", { id: "itm_" + String(count), state: STATE.DRAFT }), EVENT.ITEM_CONTENT, "ev_" + String(count) + "_" + String(at))
    );
    const answer = post(made, events);
    assert.equal(answer.status, 200);
    assert.equal(listOf(answer.body["accepted"]).length, count);
  }
});

test("a post is taken when review.json cannot be written, and its line is written", (t) => {
  const made = rig(t);
  made.make(REVIEW, "s_end");
  const writes = fs.writeFileSync;
  t.mock.method(fs, "writeFileSync", (...[file, ...rest]: Parameters<typeof fs.writeFileSync>) => {
    if (String(file).includes("review.json")) throw new Error("ENOSPC");
    writes(file, ...rest);
  });
  const answer = post(made, [made.ready(REVIEW, itemOf("kept", { id: "itm_kept" }))]);
  assert.equal(answer.status, 200);
  assert.equal(listOf(answer.body["accepted"]).length, 1);
  assert.deepEqual(made.wake("s_end").map((line) => line["item"]), ["itm_kept"]);
});

test("a refused window says so with a code, and never names the holder", (t) => {
  const made = rig(t);
  made.make(REVIEW);
  made.call("window.claim", { review: REVIEW, body: { window_id: "first" } });
  const answer = made.call("window.claim", { review: REVIEW, body: { window_id: "second" } });
  assert.equal(answer.status, 409);
  assert.equal(answer.body["code"], "PROTO_SECOND_WINDOW");
  assert.equal(answer.body["window_id"], undefined);
  assert.equal(answer.body["session_secret"], undefined);
});

const SERVERS_ONLY = [
  EVENT.REVIEW_CREATED,
  EVENT.REVIEW_ADOPTED,
  EVENT.ORIGIN_REGISTERED,
  EVENT.ORIGIN_REMOVED,
  EVENT.PAGE_VISITED,
  EVENT.ITEM_REOPENED,
  EVENT.REPLY_FOLDED,
  EVENT.REPLY_REJECTED,
  EVENT.REVIEW_ARCHIVED
];

test("a page may not post an event only the server writes, and the rest of the post is taken", (t) => {
  const made = rig(t);
  made.make(REVIEW);
  const before = made.deps.log.read(REVIEW).length;
  const forged = SERVERS_ONLY.map((type, at) => ({
    event: type,
    event_id: "ev_forged_" + String(at),
    token: "f".repeat(64),
    agent_session_id: "s_thief",
    origin: "https://evil.example.com"
  }));
  const answer = post(made, [...forged, made.ready(REVIEW, itemOf("kept", { id: "itm_kept" }), EVENT.ITEM_READY, "ev_kept")]);
  assert.equal(answer.status, 200);
  assert.deepEqual(answer.body["accepted"], ["ev_kept"]);
  const rejected = listOf(answer.body["rejected"]).map((entry) => objectOf(entry));
  assert.deepEqual(rejected.map((entry) => entry["event_id"]), forged.map((event) => event.event_id));
  assert.ok(rejected.every((entry) => entry["code"] === "EVENT_TYPE_UNKNOWN"));
  assert.equal(made.deps.log.read(REVIEW).length, before + 1);
  assert.deepEqual(post(made, forged).body["accepted"], [], "asked again, still not taken");
});

test("every event an honest page posts is taken", (t) => {
  const made = rig(t);
  made.make(REVIEW);
  const item = itemOf("x", { id: "itm_x" });
  const events = [EVENT.ITEM_CREATED, EVENT.ITEM_CONTENT, EVENT.ITEM_READY, EVENT.ITEM_DELETED, EVENT.ITEM_CLOSED].map((type) =>
    made.ready(REVIEW, item, type)
  );
  const seen = { event: EVENT.REPLY_SEEN, event_id: "ev_seen", item: "itm_x", stamp: "s1" };
  const answer = post(made, [...events, seen]);
  assert.deepEqual(answer.body["rejected"], []);
  assert.equal(listOf(answer.body["accepted"]).length, 6);
});

test("an event the server wrote, posted back by a page, is answered as stored before", (t) => {
  const made = rig(t);
  made.make(REVIEW);
  const [created] = made.deps.log.read(REVIEW);
  assert.ok(created);
  assert.deepEqual(post(made, [created]).body["duplicates"], [created.event_id]);
});

test("the answer to a run over the ceiling carries the code and reason the page reads", (t) => {
  const made = rig(t);
  made.make(REVIEW);
  const [first] = createFixtures({ seed: "refusal" }).runFixtures();
  assert.ok(first);
  const blocks = Array.from({ length: NEW_BLOCKS_MAX + 1 }, (...[, at]) => ({ tag: "p", html: "Block " + String(at) }));
  const run = buildRunAfter(first.item.anchor_after_html, blocks);
  const item = { ...first.item, state: STATE.READY, reply: null, new_blocks: blocks, ...run };
  const answer = post(made, [made.ready(REVIEW, item, EVENT.ITEM_READY, "evt_refusal_shape")]);
  assert.equal(answer.status, 200);
  assert.deepEqual([answer.body["accepted"], answer.body["stored"], answer.body["duplicates"]], [[], [], []]);
  const [refused, ...more] = listOf(answer.body["rejected"]).map((entry) => objectOf(entry));
  assert.equal(more.length, 0);
  assert.equal(refused?.["event_id"], "evt_refusal_shape");
  assert.equal(refused["code"], "RUN_OVER_CEILING");
  assert.match(String(refused["reason"]), /^RUN_OVER_CEILING: /);
});
