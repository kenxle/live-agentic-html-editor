/*
 * read-when: Changing which event a change of a record is, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { KIND, STATE } from "../../../../../src/contract/record.ts";
import type { Item, ItemState } from "../../../../../src/contract/record.ts";
import { newItem } from "../../../../../src/domain/item-revisions.ts";
import { createItemEvents } from "../../../../../src/browser/review-layer/review/sync/item-events.ts";
import type { QueuedEvent } from "../../../../../src/browser/review-layer/storage/outbox.ts";

function item(state: ItemState = STATE.DRAFT): Item {
  return newItem({ kind: KIND.COMMENT, state, note: "words", page_origin: "http://a.test", page_path: "/plan" });
}

function rig() {
  const marks = new Map<string, number>();
  const queued: QueuedEvent[] = [];
  const events = createItemEvents("review-1", {
    acknowledgedRev: (...args) => marks.get(args[1]) ?? null,
    pendingEvents: () => queued
  });
  return { events, marks, queued };
}

test("the type is content for an existing record, ready for a ready one, created the first time and content after", () => {
  const { events } = rig();
  const draft = item();
  assert.equal(events.written(draft, false).event, "item.created");
  assert.equal(events.written(draft, false).event, "item.content");
  assert.equal(events.written(item(STATE.READY), false).event, "item.ready");
  assert.equal(events.written(item(STATE.READY), true).event, "item.content");
  const stored = item(STATE.HANDLED);
  assert.equal(events.written(stored, true).event, "item.content");
  assert.equal(events.written(stored, false).event, "item.content", "an existing write counts as seen");
});

test("a write carries a new id each time, the item's page fields, whether it is a draft, and the record", () => {
  const { events } = rig();
  const draft = { ...item(), page_title: "Plan", page_seq: 3, source_hint: "plan.md" };
  const first = events.written(draft, false);
  assert.notEqual(events.written(draft, false).event_id, first.event_id);
  assert.match(first.event_id, /^evt/);
  assert.deepEqual(
    [first.review, first.item, first.rev, first.page_path, first.page_title, first.page_seq, first.source_hint],
    ["review-1", draft.id, draft.rev, "/plan", "Plan", 3, "plan.md"]
  );
  assert.equal(first["draft"], true);
  assert.equal(first["record"], draft);
  assert.equal(events.written(item(STATE.READY), false)["draft"], false);
});

test("a delete or a close is made only when the helper has heard of the item or will", () => {
  const { events, marks, queued } = rig();
  const never = item();
  assert.equal(events.deleted(never), null);
  assert.equal(events.closed(never), null);
  marks.set(never.id, 1);
  assert.equal(events.deleted(never)?.event, "item.deleted");
  const waiting = item();
  queued.push({ event_id: "e1", item: waiting.id });
  assert.equal(events.closed(waiting)?.event, "item.closed");
  const seen = item();
  events.written(seen, false);
  assert.ok(events.deleted(seen));
});

test("a delete makes the page forget that it saw the item, and a close does not", () => {
  const { events } = rig();
  const gone = item();
  events.written(gone, false);
  events.deleted(gone);
  assert.equal(events.written(gone, false).event, "item.created");
  const shut = item();
  events.written(shut, false);
  events.closed(shut);
  assert.equal(events.written(shut, false).event, "item.content");
});

test("a close carries the time of closing and no record, a delete carries the record", () => {
  const { events, marks } = rig();
  const closed = { ...item(STATE.HANDLED), closed_at: "2026-01-02T03:04:05.000Z" };
  marks.set(closed.id, 1);
  const shut = events.closed(closed);
  assert.equal(shut?.ts, closed.closed_at);
  assert.equal(shut.rev, closed.rev);
  assert.equal(shut.page_path, "/plan");
  assert.equal("record" in shut, false);
  assert.equal("draft" in shut, false);
  assert.equal(events.deleted(closed)?.["record"], closed);
});

test("a read mark has the item and the reply's stamp and nothing else, and needs a reply", () => {
  const { events } = rig();
  assert.equal(events.replySeen(item()), null);
  const answered: Item = {
    ...item(STATE.HANDLED),
    reply: {
      status: "handled",
      agent: "a",
      reason: null,
      text: "done",
      files: [],
      at: "2026-01-02T03:04:05.000Z"
    }
  };
  const seen = events.replySeen(answered);
  assert.ok(seen);
  assert.equal(seen.event, "reply.seen");
  assert.equal(seen.item, answered.id);
  assert.equal(typeof seen["stamp"], "string");
  assert.deepEqual([seen.rev, seen.page_path, seen.page_title, seen.page_seq, seen.source_hint], [null, null, null, null, null]);
  assert.equal("record" in seen, false);
});
