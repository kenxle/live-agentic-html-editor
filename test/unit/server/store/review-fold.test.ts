/*
 * read-when: Changing src/server/store/review-fold.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { EVENT, newEvent } from "../../../../src/contract/events.ts";
import type { EventType, LoggedEvent } from "../../../../src/contract/events.ts";
import type { JsonObject } from "../../../../src/contract/json-object.ts";
import { CLOSED_BY_REVIEWER, KIND, REPLY_STAMP_MAX, STATE, TOOL_ROUND } from "../../../../src/contract/record.ts";
import type { Item, ItemState } from "../../../../src/contract/record.ts";
import { isSafeId } from "../../../../src/contract/safe-id.ts";
import { bumpRev, newItem } from "../../../../src/domain/item-revisions.ts";
import { isUnansweredReady } from "../../../../src/domain/item-status.ts";
import { closeItem } from "../../../../src/domain/lifecycle.ts";
import { stampPageCheckReopen } from "../../../../src/domain/page-check.ts";
import { replyStamp, unseenReplyIds } from "../../../../src/domain/reply-unread.ts";
import { projectReview } from "../../../../src/domain/review-json.ts";
import { createEventLog } from "../../../../src/server/store/event-log.ts";
import { continuesFold, createFold, foldEvents, itemsFrom, itemsOf } from "../../../../src/server/store/review-fold.ts";
import type { ReviewFold } from "../../../../src/server/store/review-fold.ts";
import { createFixtures } from "../../../support/data/record-fixtures.ts";

const REVIEW = "fold-review";
const AT = "2026-10-20T15:40:00.000Z";

function reviewId(): Parameters<typeof newEvent>[0]["review"] {
  assert.ok(isSafeId(REVIEW));
  return REVIEW;
}

interface Log {
  readonly events: LoggedEvent[];
  add(type: EventType, fields?: { item?: string; rev?: number; ts?: string; hint?: string; payload?: JsonObject }): LoggedEvent;
  post(item: Item, type?: EventType, receivedAt?: string): LoggedEvent;
  reply(item: Item, reply: JsonObject, state?: ItemState, extra?: JsonObject): LoggedEvent;
}

function log(): Log {
  const events: LoggedEvent[] = [];
  const add: Log["add"] = (type, fields = {}) => {
    const seq = events.length + 1;
    const event = newEvent({
      event: type,
      event_id: "evt_" + String(seq),
      review: reviewId(),
      seq,
      ts: fields.ts ?? AT,
      item: fields.item ?? null,
      rev: fields.rev ?? null,
      source_hint: fields.hint ?? null,
      ...(fields.payload === undefined ? {} : { payload: fields.payload })
    });
    events.push(event);
    return event;
  };
  return {
    events,
    add,
    post: (item, type, receivedAt) =>
      add(type ?? (item.state === STATE.DRAFT ? EVENT.ITEM_CREATED : EVENT.ITEM_READY), {
        item: item.id,
        rev: item.rev,
        payload: { record: { ...item }, ...(receivedAt === undefined ? {} : { received_at: receivedAt }) }
      }),
    reply: (item, reply, state, extra = {}) =>
      add(EVENT.REPLY_FOLDED, {
        item: item.id,
        rev: item.rev,
        payload: { accepted: true, state: state ?? item.state, reply, file: "replies.jsonl", ...extra }
      })
  };
}

function comment(overrides: Partial<Parameters<typeof newItem>[0]> = {}): Item {
  return newItem({
    id: "itm_q",
    kind: KIND.COMMENT,
    state: STATE.READY,
    note: "which version is current?",
    page_origin: "http://127.0.0.1:4321",
    page_path: "/",
    page_title: "Plan",
    page_seq: 1,
    ...overrides
  });
}

function only(events: readonly LoggedEvent[]): Item {
  const [item] = itemsFrom(events);
  assert.ok(item !== undefined, "an item is folded");
  return item;
}

const QUESTION = { status: "question", agent: "claude", text: "which one?", reason: null, files: [] };
const ROUTINE = { status: "handled", agent: "claude", text: null, reason: null, files: [] };

function droppedBy(events: readonly LoggedEvent[]): string[] {
  const dropped: string[] = [];
  itemsFrom(events, { onDropped: (event, reason) => dropped.push(event.event_id.startsWith("evt_") ? reason : "") });
  return dropped;
}

test("folding a log in pieces, at any cut, gives the same fold as folding it whole", () => {
  const made = log();
  const item = comment();
  made.post(item);
  made.reply(item, { ...ROUTINE, status: "not_handled", reason: "no" }, STATE.NOT_HANDLED);
  made.add(EVENT.ITEM_CLOSED, { item: item.id, rev: 1 });
  made.post(comment({ id: "itm_two" }));
  made.add(EVENT.ITEM_DELETED, { item: item.id });
  const whole = foldEvents(createFold(), made.events);
  for (let cut = 0; cut <= made.events.length; cut += 1) {
    const fold = createFold();
    foldEvents(fold, made.events.slice(0, cut));
    foldEvents(fold, made.events.slice(cut));
    assert.deepEqual(itemsOf(fold), itemsOf(whole), "cut at " + String(cut));
    assert.equal(fold.seq, whole.seq);
  }
});

test("items stay in first-seen order, and one deleted and made again goes to the end", () => {
  const made = log();
  const first = comment({ id: "itm_a" });
  made.post(first);
  made.post(comment({ id: "itm_b" }));
  made.post(first);
  assert.deepEqual(itemsFrom(made.events).map((item) => item.id), ["itm_a", "itm_b"]);
  made.add(EVENT.ITEM_DELETED, { item: "itm_a" });
  made.post(first);
  assert.deepEqual(itemsFrom(made.events).map((item) => item.id), ["itm_b", "itm_a"]);
});

test("a record that is no object or has no id is dropped and reported", () => {
  const made = log();
  made.add(EVENT.ITEM_READY, { rev: 1 });
  made.add(EVENT.ITEM_READY, { rev: 1, payload: { record: "words" } });
  made.add(EVENT.ITEM_READY, { rev: 1, payload: { record: { kind: "comment" } } });
  assert.deepEqual(droppedBy(made.events), [
    "the event carried no record object",
    "the event carried no record object",
    "the carried record has no id"
  ]);
  assert.deepEqual(itemsFrom(made.events), []);
});

test("the event's own item id and revision win over the record's", () => {
  const made = log();
  made.add(EVENT.ITEM_READY, { item: "itm_wire", rev: 4, payload: { record: { ...comment() } } });
  assert.equal(only(made.events).id, "itm_wire");
  assert.equal(only(made.events).rev, 4);
});

test("a run record in the log that fails validateRun is dropped with a reason", () => {
  const fixtures = createFixtures({ seed: "f3s" });
  const good = fixtures.runFixtures().find((one) => one.name === "worked example")?.item;
  assert.ok(good !== undefined);
  const forged = fixtures.runItem({ new_blocks: [{ tag: "script", html: "alert(1)" }] });
  const made = log();
  made.post(good);
  made.post(forged);
  const fold = createFold();
  const dropped: unknown[] = [];
  foldEvents(fold, made.events, { onDropped: (event, reason) => dropped.push([event["item"], reason.includes("RUN_BLOCK_REFUSED")]) });
  assert.ok(fold.entries.has(good.id), "the valid run is folded");
  assert.equal(fold.entries.has(forged.id), false, "the forged run is not");
  assert.deepEqual(dropped, [[forged.id, true]]);
});

test("an ordinary record is folded as before", () => {
  const edit = createFixtures({ seed: "f3s" }).edit();
  const made = log();
  made.post(edit);
  assert.ok(foldEvents(createFold(), made.events).entries.has(edit.id));
});

test("an old line that validateItem would refuse is still folded", () => {
  const made = log();
  made.add(EVENT.ITEM_READY, { payload: { record: { id: "itm_old", note: "half a record" } } });
  assert.deepEqual(itemsFrom(made.events).map((item) => item.id), ["itm_old"]);
});

test("a choice record with prose in its answer is dropped", () => {
  const made = log();
  made.add(EVENT.ITEM_READY, {
    item: "itm_choice",
    rev: 1,
    payload: { record: { id: "itm_choice", kind: KIND.CHOICE, choice: { group: "g", answer: "do this instead please" } } }
  });
  assert.equal(droppedBy(made.events).length, 1);
});

test("a carried received_at is not taken: the event's stamp is the only clock", () => {
  const made = log();
  made.post({ ...comment(), received_at: "1999-01-01T00:00:00.000Z" });
  assert.equal(only(made.events).received_at, undefined);
});

test("received_at takes a fresh stamp only for a new item, a new revision or the move into ready", () => {
  const made = log();
  const draft = comment({ state: STATE.DRAFT });
  made.post(draft, EVENT.ITEM_CREATED, "2026-01-01T00:00:00.000Z");
  assert.equal(only(made.events).received_at, "2026-01-01T00:00:00.000Z");
  made.post(draft, EVENT.ITEM_CONTENT, "2026-01-02T00:00:00.000Z");
  assert.equal(only(made.events).received_at, "2026-01-01T00:00:00.000Z", "a repost keeps the one it had");
  made.post(comment(), EVENT.ITEM_READY, "2026-01-03T00:00:00.000Z");
  assert.equal(only(made.events).received_at, "2026-01-03T00:00:00.000Z", "the move into ready");
  made.post(bumpRev(comment(), { note: "reworded" }), EVENT.ITEM_READY, "2026-01-04T00:00:00.000Z");
  assert.equal(only(made.events).received_at, "2026-01-04T00:00:00.000Z", "a new revision");
});

test("a first event that carries a reply has none after the fold", () => {
  const made = log();
  made.post(comment({ state: STATE.HANDLED, reply: { ...QUESTION, status: "question", at: AT }, handled_not_on_page: true }));
  const item = only(made.events);
  assert.equal(item.reply, null);
  assert.equal(item.handled_not_on_page, false);
});

test("an answer owns the state at its revision, and the browser owns the content", () => {
  const made = log();
  const item = comment();
  made.post(item);
  made.reply(item, ROUTINE, STATE.HANDLED);
  made.post(comment({ note: "new words, same revision" }), EVENT.ITEM_CONTENT);
  const after = only(made.events);
  assert.equal(after.state, STATE.HANDLED);
  assert.equal(after.note, "new words, same revision");
  assert.equal(after.reply?.status, "handled");
});

test("a draft post at the same revision as a handled reply leaves it handled", () => {
  const made = log();
  const item = newItem({
    kind: KIND.EDIT,
    state: STATE.READY,
    before: "a",
    after: "b",
    change: "a to b",
    page_origin: "http://127.0.0.1:4000",
    page_path: "/plan"
  });
  made.post(item);
  made.reply(item, ROUTINE, STATE.HANDLED);
  made.post({ ...item, state: STATE.DRAFT, after: "bc" }, EVENT.ITEM_CONTENT);
  assert.equal(only(made.events).state, "handled", "the helper's lifecycle stands for a handled item");
});

function committedEdit(): Item {
  return newItem({
    kind: KIND.EDIT,
    state: STATE.READY,
    before: "Warm up for ten minutes.",
    after: "Warm up for fifteen minutes.",
    change: "ten to fifteen",
    page_origin: "http://127.0.0.1:4000",
    page_path: "/plan",
    page_title: "Plan",
    page_seq: 1
  });
}

test("a ready edit carrying a question is withdrawn by rewording and restored by typing it back", () => {
  const made = log();
  const item = committedEdit();
  made.post(item);
  made.reply(item, { ...QUESTION, text: "Fifteen or twenty?" }, STATE.READY);
  assert.equal(only(made.events).state, "ready", "a question leaves it ready");
  made.post({ ...item, state: STATE.DRAFT, after: "Warm up for fifteen minutes, or" }, EVENT.ITEM_CONTENT);
  assert.equal(only(made.events).state, "draft", "rewording takes it off the agent's desk");
  made.post({ ...item }, EVENT.ITEM_CONTENT);
  const back = only(made.events);
  assert.equal(back.state, "ready", "typed back: ready again");
  assert.equal(back.reply?.text, "Fifteen or twenty?", "and the question is still on it");
});

test("a draft from before the first commit is not read as a withdrawal", () => {
  const made = log();
  const committed = committedEdit();
  made.post(committed);
  made.reply(committed, { ...ROUTINE, status: "not_handled", reason: "no" }, STATE.NOT_HANDLED);
  made.post({ ...committed, state: STATE.DRAFT, after: "Warm up for fif", after_history: [] }, EVENT.ITEM_CONTENT);
  assert.equal(only(made.events).state, "not_handled", "the agent's answer stands");
});

test("one revision on with a thread one round longer, the last round keeps the reply the helper held", () => {
  const made = log();
  const item = comment();
  made.post(item);
  made.reply(item, QUESTION, STATE.READY);
  const round = { rev: 1, reviewer: { note: "which?", change: null, at: AT }, agent: { status: null, agent: null, reason: null, text: "stale", files: [], at: null } };
  made.post({ ...comment(), rev: 2, thread: [round] });
  assert.equal(only(made.events).thread[0]?.agent.text, "which one?");
  assert.equal(only(made.events).reply, null, "a new revision is work again");
});

test("item.closed at the current revision moves a not_handled comment to handled", () => {
  const made = log();
  const item = comment();
  made.post(item);
  made.reply(item, { ...ROUTINE, status: "not_handled", reason: "unclear" }, STATE.NOT_HANDLED);
  assert.equal(only(made.events).state, STATE.NOT_HANDLED);
  made.add(EVENT.ITEM_CLOSED, { item: item.id, rev: 1 });
  const after = only(made.events);
  assert.equal(after.state, STATE.HANDLED);
  assert.equal(after.closed_by, "reviewer");
  assert.equal(after.closed_at, AT);
  assert.equal(after.reply?.status, "not_handled", "the agent's answer is kept as history");
  const shown = projectReview({ id: REVIEW, items: [after] }).pages[0]?.items[0];
  assert.equal(shown?.state, "handled");
  assert.equal(shown.closed_by_reviewer, true);
  assert.equal(isUnansweredReady(after), false, "the drain stops listing it");
});

test("a held hand edit closes, and handled_not_on_page clears", () => {
  const made = log();
  const item = committedEdit();
  made.post(item);
  made.reply(item, ROUTINE, STATE.READY, { handled_not_on_page: true });
  const held = only(made.events);
  assert.equal(held.state, STATE.READY);
  assert.equal(held.handled_not_on_page, true);
  assert.equal(isUnansweredReady(held), true, "held: still on the drain");
  made.add(EVENT.ITEM_CLOSED, { item: item.id, rev: 1 });
  const closed = only(made.events);
  assert.equal(closed.state, STATE.HANDLED);
  assert.equal(closed.handled_not_on_page, false);
  assert.equal(isUnansweredReady(closed), false);
});

test("a close naming an older revision is dropped and reported", () => {
  const made = log();
  const item = comment();
  made.post(item);
  made.post(bumpRev(item, { note: "reworded" }));
  made.add(EVENT.ITEM_CLOSED, { item: item.id, rev: 1 });
  const after = only(made.events);
  assert.equal(after.state, STATE.READY, "the rewording stays outstanding");
  assert.equal(after.closed_by, undefined);
  const dropped = droppedBy(made.events);
  assert.equal(dropped.length, 1);
  assert.match(dropped[0] ?? "", /rev 1 but the item is at rev 2/);
});

test("a close on an unknown item, or on one that cannot be closed, is reported", () => {
  const made = log();
  made.add(EVENT.ITEM_CLOSED, { item: "itm_none", rev: 1 });
  made.post(comment({ state: STATE.DRAFT }));
  made.add(EVENT.ITEM_CLOSED, { item: "itm_q", rev: 1 });
  assert.deepEqual(droppedBy(made.events), [
    "item.closed names an item this review does not hold",
    "item.closed on an item in state draft"
  ]);
});

test("a carried record cannot claim a close", () => {
  const made = log();
  const item = comment();
  made.post(item);
  made.post({ ...item, closed_by: CLOSED_BY_REVIEWER, closed_at: AT }, EVENT.ITEM_CONTENT);
  assert.equal(only(made.events).closed_by, undefined);
  assert.equal(only(made.events).closed_at, undefined);
});

test("a same-revision re-post after the close keeps it closed; a reword reopens it", () => {
  const made = log();
  const item = comment();
  made.post(item);
  made.add(EVENT.ITEM_CLOSED, { item: item.id, rev: 1 });
  made.post(item, EVENT.ITEM_CONTENT);
  assert.equal(only(made.events).closed_by, "reviewer");
  assert.equal(only(made.events).state, STATE.HANDLED);
  made.post({ ...bumpRev(closeItem(item), { note: "one more thing" }), state: STATE.READY });
  const reopened = only(made.events);
  assert.equal(reopened.state, STATE.READY);
  assert.equal(reopened.rev, 2);
  assert.equal(reopened.closed_by, undefined);
});

test("a close is the same fold whether read whole or in pieces", () => {
  const made = log();
  const item = comment();
  made.post(item);
  made.reply(item, { ...ROUTINE, status: "not_handled", reason: "no" }, STATE.NOT_HANDLED);
  made.add(EVENT.ITEM_CLOSED, { item: item.id, rev: 1 });
  const whole = itemsFrom(made.events);
  for (let cut = 0; cut <= made.events.length; cut += 1) {
    const fold = createFold();
    foldEvents(fold, made.events.slice(0, cut));
    foldEvents(fold, made.events.slice(cut));
    assert.deepEqual(itemsOf(fold), whole, "cut at " + String(cut));
  }
});

test("a question counts until a reply.seen naming its stamp is folded, and then it does not", () => {
  const made = log();
  const item = comment();
  made.post(item);
  made.reply(item, QUESTION, STATE.READY);
  assert.deepEqual(unseenReplyIds(itemsFrom(made.events)), ["itm_q"], "unread on arrival");
  made.add(EVENT.REPLY_SEEN, { item: "itm_q", payload: { stamp: replyStamp(only(made.events)) } });
  const read = only(made.events);
  assert.equal(read.reply_seen, replyStamp(read));
  assert.deepEqual(unseenReplyIds([read]), [], "read once the mark is folded");
  assert.equal(read.state, STATE.READY, "not a lifecycle move: the question is still open");
  assert.equal(read.rev, item.rev);
});

test("a mark for an older reply does not clear a newer one", () => {
  const made = log();
  const item = comment();
  made.post(item);
  made.reply(item, QUESTION, STATE.READY);
  const oldStamp = replyStamp(only(made.events));
  assert.ok(oldStamp !== null);
  made.add(EVENT.REPLY_SEEN, { item: "itm_q", payload: { stamp: oldStamp } });
  made.add(EVENT.REPLY_FOLDED, {
    item: item.id,
    rev: 1,
    ts: "2026-10-20T15:45:00.000Z",
    payload: { accepted: true, state: STATE.READY, reply: { ...QUESTION, text: "and the footnote?" } }
  });
  const now = only(made.events);
  assert.notEqual(replyStamp(now), oldStamp);
  assert.deepEqual(unseenReplyIds([now]), ["itm_q"], "the second question is unread");
  assert.deepEqual(unseenReplyIds([now], { itm_q: oldStamp }), ["itm_q"]);
  assert.equal(now.reply?.previous?.length, 1, "the earlier reply is kept");
});

test("a reply.seen for an unknown item, an over-long stamp, another reply's stamp or a non-string is dropped and reported", () => {
  const made = log();
  made.post(comment());
  made.reply(comment(), QUESTION, STATE.READY);
  const before = only(made.events);
  const stamp = replyStamp(before);
  made.add(EVENT.REPLY_SEEN, { item: "itm_nobody", payload: { stamp } });
  made.add(EVENT.REPLY_SEEN, { item: "itm_q", payload: { stamp: "2026-10-20T15:39:00.000Z@1" } });
  made.add(EVENT.REPLY_SEEN, { item: "itm_q", payload: { stamp: "x".repeat(REPLY_STAMP_MAX + 1) } });
  made.add(EVENT.REPLY_SEEN, { item: "itm_q", payload: { stamp: 12345 } });
  const dropped = droppedBy(made.events);
  assert.equal(dropped.length, 4);
  assert.match(dropped[0] ?? "", /does not hold/);
  assert.match(dropped[1] ?? "", /but the item's reply is/);
  assert.match(dropped[2] ?? "", /stamp of 1 to 64 characters/);
  assert.match(dropped[3] ?? "", /stamp of 1 to 64 characters/);
  assert.deepEqual(only(made.events), before, "nothing is stored");
});

test("the log refuses a malformed reply.seen at the door, and the fold drops one already on disk", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-fold-seen-"));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const events = createEventLog({ dir });
  const seen = (stamp: unknown, id: string): Record<string, unknown> => ({ event: EVENT.REPLY_SEEN, event_id: id, item: "itm_q", stamp });
  for (const [index, stamp] of ["x".repeat(REPLY_STAMP_MAX + 1), 12345, null].entries()) {
    const result = events.append(REVIEW, [seen(stamp, "evt_bad_" + String(index))]);
    assert.equal(result.rejected.length, 1);
    assert.match(result.rejected[0]?.reason ?? "", /stamp of 1 to 64 characters/);
  }
  assert.equal(REPLY_STAMP_MAX, 64);
  assert.deepEqual(events.read(REVIEW), []);
});

test("the browser's carried record cannot claim a read mark, and a new revision drops the helper's", () => {
  const made = log();
  const item = comment();
  made.post(item);
  made.reply(item, QUESTION, STATE.READY);
  const stamp = replyStamp(only(made.events));
  assert.ok(stamp !== null);
  made.post({ ...item, reply_seen: stamp }, EVENT.ITEM_CONTENT);
  assert.equal(only(made.events).reply_seen, undefined);
  made.add(EVENT.REPLY_SEEN, { item: "itm_q", payload: { stamp } });
  made.post(item, EVENT.ITEM_CONTENT);
  assert.equal(only(made.events).reply_seen, stamp);
  made.post({ ...item, rev: item.rev + 1, note: "the April one" });
  assert.equal(only(made.events).reply_seen, undefined);
});

test("item.reopened makes the item ready at the same revision with no reply and no close", () => {
  const made = log();
  const item = comment();
  made.post(item);
  made.reply(item, ROUTINE, STATE.HANDLED);
  made.add(EVENT.ITEM_CLOSED, { item: item.id, rev: 1 });
  made.add(EVENT.ITEM_REOPENED, { item: item.id });
  const after = only(made.events);
  assert.equal(after.state, STATE.READY);
  assert.equal(after.rev, 1);
  assert.equal(after.reply, null);
  assert.equal(after.closed_by, undefined);
});

test("reply.folded counts only when accepted, at the current revision, on a card that is not closed", () => {
  const made = log();
  const item = comment();
  made.post(item);
  made.add(EVENT.REPLY_FOLDED, { item: item.id, rev: 1, payload: { accepted: false, state: STATE.HANDLED, reply: ROUTINE } });
  made.add(EVENT.REPLY_FOLDED, { item: item.id, rev: 2, payload: { accepted: true, state: STATE.HANDLED, reply: ROUTINE } });
  assert.equal(only(made.events).reply, null);
  made.add(EVENT.ITEM_CLOSED, { item: item.id, rev: 1 });
  made.reply(item, QUESTION, STATE.READY);
  assert.equal(only(made.events).state, STATE.HANDLED);
  assert.equal(only(made.events).reply, null);
});

test("a tool round keeps its reply read", () => {
  const made = log();
  const item = comment();
  stampPageCheckReopen(item, null, AT, TOOL_ROUND.PAGE_CHECK_STAMP);
  made.post(item);
  assert.deepEqual(unseenReplyIds(itemsFrom(made.events)), []);
});

test("the review's times, session, notes mark and source hint come from the log", () => {
  const made = log();
  made.add(EVENT.REVIEW_CREATED, { ts: "2026-01-01T00:00:00.000Z", payload: { agent_session_id: "as_one", notes: true } });
  made.add(EVENT.REVIEW_CREATED, { ts: "2026-01-02T00:00:00.000Z" });
  made.add(EVENT.PAGE_VISITED, { hint: "/a.md" });
  made.add(EVENT.PAGE_VISITED, { hint: "" });
  made.add(EVENT.REVIEW_ADOPTED, { payload: { agent_session_id: "as_two" } });
  made.add(EVENT.REVIEW_ARCHIVED, { ts: "2026-01-03T00:00:00.000Z" });
  const fold: ReviewFold = foldEvents(createFold(), made.events);
  assert.deepEqual(fold.times, {
    started_at: "2026-01-01T00:00:00.000Z",
    ended_at: "2026-01-03T00:00:00.000Z",
    agent_session_id: "as_two",
    notes: true
  });
  assert.equal(fold.sourcePath, "/a.md");
  assert.equal(createFold().times.agent_session_id, "legacy");
});

test("a fold continues only with numbers that all climb past where it is", () => {
  const fold = createFold();
  fold.seq = 3;
  const at = (seq: unknown): LoggedEvent => ({ event: EVENT.PAGE_VISITED, event_id: "e", seq });
  assert.equal(continuesFold(fold, []), true);
  assert.equal(continuesFold(fold, [at(4), at(9)]), true);
  assert.equal(continuesFold(fold, [at(3)]), false);
  assert.equal(continuesFold(fold, [at(5), at(5)]), false);
  assert.equal(continuesFold(fold, [at("4")]), false);
});

test("a record with no rev, posted twice, stays open: no close mark is not a close mark", () => {
  const record = { id: "itm_bare", state: STATE.READY, note: "n" };
  const post = (id: string): LoggedEvent => ({ event: EVENT.ITEM_READY, event_id: id, item: record.id, record });
  const [item] = itemsFrom([post("a"), post("b")]);
  assert.equal(item?.state, STATE.READY);
});
