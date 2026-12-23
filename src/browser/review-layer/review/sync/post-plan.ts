/*
 * read-when: Changing what goes in a post, or how long something waits.
 */

import { EVENT } from "../../../../contract/events.ts";
import { FLUSH } from "../../../../contract/flush.ts";
import { isJsonObject } from "../../../../contract/json-object.ts";
import { KIND, isChoice, isRunRecord } from "../../../../contract/record.ts";
import type { Item } from "../../../../contract/record.ts";
import { utf8ByteLength } from "../../../../contract/utf8.ts";
import { isDraft } from "../../../../domain/item-status.ts";
import type { QueuedEvent } from "../../storage/outbox.ts";

export const POST_MAX_BYTES = 1048576;
export const POST_MAX_EVENTS = 200;
export const EVENT_MAX_BYTES = 8000000;
export const UNLOAD_MAX_BYTES = 60000;

export type Reason = "ordinary" | "leaving_box" | "everything" | "page_leaving";

export interface PlanFacts {
  readonly now: number;
  readonly reason: Reason;
  readonly held: boolean;
  readonly inFlight: ReadonlySet<string>;
  readonly unloadBytesLeft: number;
}

export type PostPlan =
  | { readonly kind: "post"; readonly events: readonly QueuedEvent[]; readonly body: string; readonly more: boolean }
  | { readonly kind: "never_fits"; readonly event: QueuedEvent }
  | { readonly kind: "wait"; readonly until: number }
  | { readonly kind: "too_big_to_leave" }
  | { readonly kind: "held" }
  | { readonly kind: "nothing" };

export interface PostPlanner {
  noteWrite(item: Item, how: { readonly press: boolean; readonly withdrawn: boolean }): void;
  dueInMs(item: Item, now: number): number;
  plan(queue: readonly QueuedEvent[], facts: PlanFacts): PostPlan;
  sent(events: readonly QueuedEvent[], now: number): () => void;
}

interface Packed {
  readonly event: QueuedEvent;
  readonly json: string;
  readonly bytes: number;
}

function itemOf(event: QueuedEvent): string | null {
  const id = event["item"];
  return typeof id === "string" && id !== "" ? id : null;
}

function pack(event: QueuedEvent): Packed {
  const json = JSON.stringify(event);
  return { event, json, bytes: utf8ByteLength(json) + 1 };
}

function draftOnlyItems(events: readonly QueuedEvent[]): Set<string> {
  const drafts = new Set<string>();
  const settled = new Set<string>();
  for (const event of events) {
    const id = itemOf(event);
    if (id !== null) (event["draft"] === true ? drafts : settled).add(id);
  }
  return new Set([...drafts].filter((id) => !settled.has(id)));
}

export function createPostPlanner(review: string): PostPlanner {
  const draftSentAt = new Map<string, number>();
  const runs = new Set<string>();
  const choices = new Set<string>();
  let presses: { readonly first: number; readonly last: number } | null = null;

  const opening = '{"review":' + JSON.stringify(review) + ',"events":[';
  const wrapping = utf8ByteLength(opening) + 2;

  function draftDueAt(id: string): number {
    const at = draftSentAt.get(id);
    if (at === undefined) return 0;
    return at + (runs.has(id) ? FLUSH.RUN_DRAFT_FLOOR_MS : FLUSH.DRAFT_FLOOR_MS);
  }

  function pressesDueAt(): number {
    return presses === null ? 0 : Math.min(presses.last + FLUSH.PRESS_QUIET_MS, presses.first + FLUSH.PRESS_CAP_MS);
  }

  function isChoiceEvent(event: QueuedEvent): boolean {
    const id = itemOf(event);
    if (id !== null && choices.has(id)) return true;
    const record = event["record"];
    return isJsonObject(record) && record["kind"] === KIND.CHOICE;
  }

  function waitingItems(events: readonly QueuedEvent[], now: number): Map<string, number> {
    const waiting = new Map<string, number>();
    for (const id of draftOnlyItems(events)) {
      const due = draftDueAt(id);
      if (due > now) waiting.set(id, due);
    }
    const due = pressesDueAt();
    if (due <= now) return waiting;
    for (const event of events) {
      const id = itemOf(event);
      if (id !== null && !waiting.has(id) && isChoiceEvent(event)) waiting.set(id, due);
    }
    return waiting;
  }

  function post(packed: readonly Packed[], more: boolean): PostPlan {
    return {
      kind: "post",
      events: packed.map((each) => each.event),
      body: opening + packed.map((each) => each.json).join(",") + "]}",
      more
    };
  }

  function batch(events: readonly QueuedEvent[]): PostPlan {
    const packed: Packed[] = [];
    let bytes = wrapping;
    for (const event of events) {
      if (packed.length === POST_MAX_EVENTS) return post(packed, true);
      const next = pack(event);
      const first = packed.length === 0;
      if (first && next.bytes > EVENT_MAX_BYTES) return { kind: "never_fits", event };
      if (!first && bytes + next.bytes > POST_MAX_BYTES) return post(packed, true);
      packed.push(next);
      bytes += next.bytes;
    }
    return post(packed, false);
  }

  function lastWords(events: readonly QueuedEvent[], bytesLeft: number): PostPlan {
    const packed = events.map(pack);
    const groupOf = (each: Packed): string => itemOf(each.event) ?? each.event.event_id;
    const sizes = new Map<string, number>();
    for (const each of packed) sizes.set(groupOf(each), (sizes.get(groupOf(each)) ?? 0) + each.bytes);
    const going = new Set<string>();
    let left = bytesLeft - wrapping;
    for (const [group, bytes] of sizes) {
      if (bytes > left) continue;
      left -= bytes;
      going.add(group);
    }
    if (going.size === 0) return { kind: "too_big_to_leave" };
    return post(packed.filter((each) => going.has(groupOf(each))), going.size < sizes.size);
  }

  return {
    noteWrite: (item, how) => {
      if (isRunRecord(item)) runs.add(item.id);
      else runs.delete(item.id);
      if (isChoice(item)) choices.add(item.id);
      if (how.withdrawn) draftSentAt.delete(item.id);
      if (!how.press) return;
      const now = Date.now();
      presses = { first: presses?.first ?? now, last: now };
    },
    dueInMs: (item, now) =>
      isDraft(item) ? Math.max(FLUSH.HELPER_DEBOUNCE_MS, draftDueAt(item.id) - now) : FLUSH.HELPER_DEBOUNCE_MS,
    plan: (queue, facts) => {
      const free = queue.filter((event) => !facts.inFlight.has(event.event_id));
      if (free.length === 0) return { kind: "nothing" };
      const allowed = facts.held ? free.filter((event) => event["event"] === EVENT.REPLY_SEEN) : free;
      if (allowed.length === 0) return { kind: "held" };
      if (facts.reason === "page_leaving") return lastWords(allowed, facts.unloadBytesLeft);
      if (facts.reason !== "ordinary") return batch(allowed);
      const waiting = waitingItems(allowed, facts.now);
      const due = allowed.filter((event) => !waiting.has(itemOf(event) ?? ""));
      if (due.length === 0) return { kind: "wait", until: Math.min(...waiting.values()) };
      return batch(due);
    },
    sent: (events, now) => {
      if (events.some(isChoiceEvent)) presses = null;
      const before = [...draftOnlyItems(events)].map((id) => ({ id, at: draftSentAt.get(id) }));
      for (const { id } of before) draftSentAt.set(id, now);
      return () => {
        for (const { id, at } of before) {
          if (draftSentAt.get(id) !== now) continue;
          if (at === undefined) draftSentAt.delete(id);
          else draftSentAt.set(id, at);
        }
      };
    }
  };
}
