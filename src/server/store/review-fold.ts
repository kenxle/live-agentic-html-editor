/*
 * read-when: Changing how the event log folds into a review's items, or when review state looks wrong.
 */

import { validateChoice } from "../../contract/choice.ts";
import { EVENT, EVENT_FIELD } from "../../contract/events.ts";
import type { LoggedEvent } from "../../contract/events.ts";
import { isJsonObject } from "../../contract/json-object.ts";
import { REPLY_STAMP_MAX, STATE } from "../../contract/record.ts";
import type { FoldedReply, Item, ItemState } from "../../contract/record.ts";
import { isDraft, isReady } from "../../domain/item-status.ts";
import { canClose, closeItem } from "../../domain/lifecycle.ts";
import { replyStamp } from "../../domain/reply-unread.ts";
import { validateRun } from "../../domain/run-check.ts";
import { retainReplies, threadOf } from "../../domain/thread.ts";

export interface FoldedItem {
  readonly item: Item;
  readonly replyRev: number | null | undefined;
  readonly withdrawnFrom: ItemState | null;
  readonly closedRev: number | undefined;
}

export interface ReviewTimes {
  readonly started_at: string | null;
  readonly ended_at: string | null;
  readonly agent_session_id: string;
  readonly notes: boolean;
}

export interface ReviewFold {
  readonly entries: Map<string, FoldedItem>;
  times: ReviewTimes;
  sourcePath: string | null;
  seq: number;
}

export type OnDropped = (event: LoggedEvent, reason: string) => void;

export interface FoldOptions {
  readonly onDropped?: OnDropped | undefined;
}

type Dropped = (reason: string) => void;

function isItemRecord(record: Record<string, unknown>): record is Record<string, unknown> & Item {
  return typeof record["id"] === "string" && record["id"] !== "";
}

function isFoldedReply(reply: Record<string, unknown>): reply is Record<string, unknown> & FoldedReply {
  return "at" in reply;
}

function textOf(value: unknown): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}

function idOf(event: LoggedEvent): string {
  const id = event[EVENT_FIELD.ITEM];
  return typeof id === "string" || typeof id === "number" ? String(id) : "";
}

function spelled(value: unknown): string {
  if (typeof value === "string" || typeof value === "number") return String(value);
  return value === undefined ? "undefined" : JSON.stringify(value);
}

export function createFold(): ReviewFold {
  return {
    entries: new Map(),
    times: { started_at: null, ended_at: null, agent_session_id: "legacy", notes: false },
    sourcePath: null,
    seq: 0
  };
}

function carriedRecord(event: LoggedEvent, dropped: Dropped): Item | null {
  const carried = event["record"];
  if (typeof carried !== "object" || carried === null) {
    dropped("the event carried no record object");
    return null;
  }
  const copy: Record<string, unknown> = { ...carried };
  const id = event[EVENT_FIELD.ITEM];
  if (typeof id === "string") copy["id"] = id;
  const rev = event[EVENT_FIELD.REV];
  if (typeof rev === "number") copy["rev"] = rev;
  if (!isItemRecord(copy)) {
    dropped("the carried record has no id");
    return null;
  }
  const refusal = validateChoice(copy) ?? validateRun(copy);
  if (refusal !== null) {
    dropped(refusal.code + ": " + refusal.reason);
    return null;
  }
  return copy;
}

function archiveHeldReply(next: Item, prev: Item): void {
  const reply = prev.reply;
  if (reply === null || next.rev !== prev.rev + 1) return;
  if (!Array.isArray(next.thread) || next.thread.length !== threadOf(prev).length + 1) return;
  const rounds = next.thread.slice();
  const last = rounds.at(-1);
  if (last === undefined) return;
  rounds[rounds.length - 1] = { ...last, agent: { ...reply } };
  next.thread = rounds;
}

function wasCommitted(item: Item): boolean {
  return Array.isArray(item.after_history) && item.after_history.length > 0;
}

function stampReceived(next: Item, prev: Item | undefined, event: LoggedEvent): void {
  delete next.received_at;
  const fresh = prev === undefined || next.rev !== prev.rev || (isReady(next) && !isReady(prev));
  if (prev?.received_at) next.received_at = prev.received_at;
  const receivedAt = textOf(event[EVENT_FIELD.RECEIVED_AT]);
  if (fresh && receivedAt !== null) next.received_at = receivedAt;
}

function mergeLifecycle(next: Item, held: FoldedItem | undefined): Omit<FoldedItem, "item" | "closedRev"> {
  const prev = held?.item;
  if (held === undefined || !prev?.reply || held.replyRev !== next.rev) {
    next.reply = null;
    next.handled_not_on_page = false;
    return { replyRev: undefined, withdrawnFrom: null };
  }
  next.reply = prev.reply;
  next.handled_not_on_page = prev.handled_not_on_page;
  const from = held.withdrawnFrom ?? prev.state;
  const withdrawn = isDraft(next) && (from === STATE.READY || from === STATE.NOT_HANDLED) && wasCommitted(next);
  next.state = withdrawn ? STATE.DRAFT : from;
  return { replyRev: held.replyRev, withdrawnFrom: withdrawn ? from : null };
}

function foldRecord(fold: ReviewFold, event: LoggedEvent, dropped: Dropped): void {
  const next = carriedRecord(event, dropped);
  if (next === null) return;
  const held = fold.entries.get(next.id);
  const prev = held?.item;
  const closedRev = held?.closedRev;
  const closedHere = prev !== undefined && typeof closedRev === "number" && closedRev === next.rev;
  delete next.closed_by;
  delete next.closed_at;
  stampReceived(next, prev, event);
  if (prev !== undefined) archiveHeldReply(next, prev);
  let merged = mergeLifecycle(next, held);
  delete next.reply_seen;
  if (prev?.reply_seen && next.reply && next.reply === prev.reply) next.reply_seen = prev.reply_seen;
  if (closedHere) {
    next.state = STATE.HANDLED;
    next.reply = prev.reply ?? null;
    next.handled_not_on_page = false;
    Object.assign(next, { closed_by: prev.closed_by, closed_at: prev.closed_at });
    merged = { replyRev: merged.replyRev, withdrawnFrom: null };
  }
  fold.entries.set(next.id, { item: next, ...merged, closedRev: closedHere ? closedRev : undefined });
}

function foldClose(fold: ReviewFold, event: LoggedEvent, dropped: Dropped): void {
  const id = idOf(event);
  const held = fold.entries.get(id);
  if (held === undefined) {
    dropped("item.closed names an item this review does not hold");
    return;
  }
  const target = held.item;
  const rev = event[EVENT_FIELD.REV];
  if (target.rev !== rev) {
    dropped("item.closed names rev " + spelled(rev) + " but the item is at rev " + spelled(target.rev));
    return;
  }
  if (!canClose(target)) {
    dropped("item.closed on an item in state " + spelled(target.state));
    return;
  }
  const closed = closeItem(target);
  const ts = event[EVENT_FIELD.TS];
  if (ts) Object.assign(closed, { closed_at: ts });
  fold.entries.set(id, { item: closed, replyRev: held.replyRev, withdrawnFrom: null, closedRev: typeof target.rev === "number" ? target.rev : undefined });
}

function foldSeen(fold: ReviewFold, event: LoggedEvent, dropped: Dropped): void {
  const id = idOf(event);
  const held = fold.entries.get(id);
  if (held === undefined) {
    dropped("reply.seen names an item this review does not hold");
    return;
  }
  const stamp = event["stamp"];
  if (typeof stamp !== "string" || stamp === "" || stamp.length > REPLY_STAMP_MAX) {
    dropped("reply.seen needs a stamp of 1 to " + String(REPLY_STAMP_MAX) + " characters");
    return;
  }
  const current = replyStamp(held.item);
  if (stamp !== current) {
    dropped("reply.seen names reply " + JSON.stringify(stamp) + " but the item's reply is " + JSON.stringify(current));
    return;
  }
  fold.entries.set(id, { ...held, item: { ...held.item, reply_seen: stamp } });
}

function foldReopen(fold: ReviewFold, event: LoggedEvent): void {
  const id = idOf(event);
  const held = fold.entries.get(id);
  if (held === undefined) return;
  const item: Item = { ...held.item, state: STATE.READY, reply: null, handled_not_on_page: false };
  delete item.closed_by;
  delete item.closed_at;
  delete item.reply_seen;
  fold.entries.set(id, { item, replyRev: undefined, withdrawnFrom: null, closedRev: undefined });
}

function foldReply(fold: ReviewFold, event: LoggedEvent): void {
  const id = idOf(event);
  const held = fold.entries.get(id);
  if (held === undefined || event["accepted"] !== true) return;
  const item = held.item;
  const closedHere = typeof held.closedRev === "number" && held.closedRev === item.rev;
  if (item.rev !== event[EVENT_FIELD.REV] || closedHere) return;
  const carried = event["reply"];
  const reply: Record<string, unknown> = { ...(isJsonObject(carried) ? carried : {}), at: event[EVENT_FIELD.TS] || null };
  if (!isFoldedReply(reply)) return;
  const applied: Item = { ...item };
  Object.assign(applied, { state: event["state"] || item.state });
  applied.reply = retainReplies(item, reply);
  applied.handled_not_on_page = event["handled_not_on_page"] === true;
  delete applied.closed_by;
  delete applied.closed_at;
  delete applied.reply_seen;
  fold.entries.set(id, { item: applied, replyRev: item.rev, withdrawnFrom: null, closedRev: held.closedRev });
}

function foldReviewStart(fold: ReviewFold, event: LoggedEvent): void {
  const session = event["agent_session_id"];
  fold.times = {
    ...fold.times,
    started_at: fold.times.started_at ?? textOf(event[EVENT_FIELD.TS]),
    agent_session_id: typeof session === "string" ? session : fold.times.agent_session_id,
    notes: fold.times.notes || event["notes"] === true
  };
}

function foldOne(fold: ReviewFold, event: LoggedEvent, dropped: Dropped): void {
  const type = event.event;
  switch (type) {
    case EVENT.ITEM_CREATED:
    case EVENT.ITEM_CONTENT:
    case EVENT.ITEM_READY:
      foldRecord(fold, event, dropped);
      return;
    case EVENT.ITEM_CLOSED:
      foldClose(fold, event, dropped);
      return;
    case EVENT.REPLY_SEEN:
      foldSeen(fold, event, dropped);
      return;
    case EVENT.ITEM_DELETED:
      fold.entries.delete(idOf(event));
      return;
    case EVENT.ITEM_REOPENED:
      foldReopen(fold, event);
      return;
    case EVENT.REPLY_FOLDED:
      foldReply(fold, event);
      return;
    case EVENT.REVIEW_CREATED:
      foldReviewStart(fold, event);
      return;
    case EVENT.REVIEW_ADOPTED: {
      const session = event["agent_session_id"];
      if (typeof session === "string") fold.times = { ...fold.times, agent_session_id: session };
      return;
    }
    case EVENT.REVIEW_ARCHIVED:
      fold.times = { ...fold.times, ended_at: textOf(event[EVENT_FIELD.TS]) };
      return;
    case EVENT.PAGE_VISITED:
      fold.sourcePath = textOf(event["source_hint"]) ?? fold.sourcePath;
      return;
    case EVENT.ORIGIN_REGISTERED:
    case EVENT.ORIGIN_REMOVED:
    case EVENT.REPLY_REJECTED:
      return;
  }
}

export function foldEvents(fold: ReviewFold, events: readonly LoggedEvent[], options: FoldOptions = {}): ReviewFold {
  for (const event of events) {
    const seq = event[EVENT_FIELD.SEQ];
    if (typeof seq === "number" && seq > fold.seq) fold.seq = seq;
    foldOne(fold, event, (reason) => options.onDropped?.(event, reason));
  }
  return fold;
}

export function continuesFold(fold: ReviewFold, events: readonly LoggedEvent[]): boolean {
  let at = fold.seq;
  for (const event of events) {
    const seq = event[EVENT_FIELD.SEQ];
    if (typeof seq !== "number" || seq <= at) return false;
    at = seq;
  }
  return true;
}

export function itemsOf(fold: ReviewFold): Item[] {
  return [...fold.entries.values()].map((entry) => entry.item);
}

export function itemsFrom(events: readonly LoggedEvent[], options?: FoldOptions): Item[] {
  return itemsOf(foldEvents(createFold(), events, options));
}
