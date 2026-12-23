/*
 * read-when: Changing src/server/http/agent-answer.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { AGENT_LIVENESS } from "../../../../src/contract/agent-liveness.ts";
import { EVENT } from "../../../../src/contract/events.ts";
import type { JsonObject } from "../../../../src/contract/json-object.ts";
import { STATE } from "../../../../src/contract/record.ts";
import type { Item } from "../../../../src/contract/record.ts";
import { itemOf, NOW, objectOf, rig } from "./support/rig.ts";
import type { Rig } from "./support/rig.ts";

const REVIEW = "r_live";

function liveness(made: Rig): JsonObject {
  return objectOf(made.call("replies.poll", { review: REVIEW, query: { since: "0" } }).body["agent_liveness"]);
}

function append(made: Rig, ...events: unknown[]): void {
  made.deps.log.append(REVIEW, events);
}

function reply(item: Item, ts: string): object {
  return {
    event: EVENT.REPLY_FOLDED,
    event_id: "ev_reply_" + item.id,
    ts,
    review: REVIEW,
    item: item.id,
    rev: item.rev,
    accepted: true,
    state: STATE.HANDLED,
    reply: { status: "handled", agent: "claude", reason: null, text: null, files: [], at: ts }
  };
}

test("replies.poll answers with how long it has been, not with a claim", (t) => {
  const made = rig(t);
  made.make(REVIEW, "s_wire");
  const item = itemOf("the reviewer's own words", { id: "itm_wire" });
  append(made, made.ready(REVIEW, item));
  const waiting = liveness(made);
  assert.equal(waiting["unanswered"], 1);
  assert.ok(waiting["oldest_unanswered_at"]);
  assert.equal(waiting["last_reply_at"], null);
  assert.equal(waiting["state"], AGENT_LIVENESS.STATE.WAITING);
  assert.deepEqual(Object.keys(waiting).sort(), [
    "activity_at",
    "last_reply_at",
    "listening",
    "monitor_at",
    "oldest_unanswered_at",
    "oldest_unanswered_item",
    "session_id",
    "session_name",
    "session_name_from_page",
    "state",
    "state_dir_flag_needed",
    "unanswered"
  ]);
  assert.equal(waiting["oldest_unanswered_item"], item.id);
  assert.equal(waiting["session_id"], "s_wire");
  append(made, reply(item, "2026-12-20T11:00:00.000Z"));
  const after = liveness(made);
  assert.equal(after["unanswered"], 0);
  assert.equal(after["last_reply_at"], "2026-12-20T11:00:00.000Z");
  assert.equal(after["state"], AGENT_LIVENESS.STATE.NONE);
});

test("a reopened item is as old as its last transition, not as old as the comment", (t) => {
  const made = rig(t);
  made.make(REVIEW, "s_wire");
  const long = new Date(NOW - 4 * 3600 * 1000).toISOString();
  const item = { ...itemOf("again", { id: "itm_old" }), created_at: long, updated_at: long };
  append(made, { ...made.ready(REVIEW, item), ts: long });
  const reopened = { ...item, rev: 2, updated_at: new Date(Date.now()).toISOString() };
  append(made, made.ready(REVIEW, reopened));
  assert.notEqual(liveness(made)["oldest_unanswered_at"], long);
});

test("the unanswered count is computed once per log position, not once per poll", (t) => {
  const made = rig(t);
  made.make(REVIEW, "s_cache");
  append(made, made.ready(REVIEW, itemOf("one thing")));
  assert.equal(liveness(made)["unanswered"], 1);
  const since = t.mock.method(made.deps.log, "since");
  assert.equal(liveness(made)["unanswered"], 1);
  const forPoll = since.mock.callCount();
  assert.equal(liveness(made)["unanswered"], 1);
  assert.equal(since.mock.callCount(), forPoll * 2);
  append(made, made.ready(REVIEW, itemOf("another thing")));
  assert.equal(liveness(made)["unanswered"], 2);
});

test("the clock never starts on a draft the reviewer is still typing", (t) => {
  const made = rig(t);
  made.make(REVIEW, "s_draft");
  append(made, made.ready(REVIEW, itemOf("half a thought", { state: STATE.DRAFT }), EVENT.ITEM_CREATED));
  const answer = liveness(made);
  assert.equal(answer["unanswered"], 0);
  assert.equal(answer["oldest_unanswered_at"], null);
  assert.equal(answer["state"], AGENT_LIVENESS.STATE.NONE);
});

test("a review with no agent session is told the truth, and never accused of nobody", (t) => {
  const made = rig(t);
  made.make(REVIEW);
  const quiet = liveness(made);
  assert.equal(quiet["state"], AGENT_LIVENESS.STATE.NONE);
  assert.equal(quiet["listening"], null);
  append(made, made.ready(REVIEW, itemOf("one")));
  const waiting = liveness(made);
  assert.equal(waiting["state"], AGENT_LIVENESS.STATE.WAITING);
  assert.equal(waiting["session_id"], null);
});

test("replies.poll counts a held comment's wait from its release, not from its commit", (t) => {
  const made = rig(t);
  made.make(REVIEW, "s_held");
  const committed = "2026-10-15T14:00:00.000Z";
  const events = ["one", "two", "three"].map((note) => ({
    ...made.ready(REVIEW, { ...itemOf(note), created_at: committed, updated_at: committed }),
    ts: committed
  }));
  const released = Date.now();
  append(made, ...events);
  const answer = liveness(made);
  assert.equal(answer["unanswered"], 3);
  assert.ok(Date.parse(String(answer["oldest_unanswered_at"])) >= released - 1000);
});

test("the name reaches the page in the liveness answer, next to the session id", (t) => {
  const made = rig(t);
  made.deps.agentSessions.create({ id: "s_page", name: "lahe updates 9/16" });
  made.make(REVIEW, "s_page");
  append(made, made.ready(REVIEW, itemOf("words")));
  assert.equal(liveness(made)["session_name"], "lahe updates 9/16");
  assert.equal(liveness(made)["session_id"], "s_page");
  made.deps.agentSessions.setName("s_page", "");
  assert.equal(liveness(made)["session_name"], null);
});
