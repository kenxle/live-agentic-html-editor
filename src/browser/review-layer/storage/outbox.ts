/*
 * read-when: Changing which unsent events collapse, or when an event is lost or sent twice.
 */

import { EVENT } from "../../../contract/events.ts";
import { isJsonObject } from "../../../contract/json-object.ts";
import type { StoragePort } from "./browser-storage.ts";
import type { Stamps } from "./stamps.ts";
import { readJson, requireReviewId, writeJson } from "./stored-json.ts";

export interface QueuedEvent {
  readonly event_id: string;
  readonly [field: string]: unknown;
}

export interface Outbox {
  events: (reviewId: string) => QueuedEvent[];
  count: (reviewId: string) => number;
  queue: (reviewId: string, event: QueuedEvent) => void;
  acknowledge: (reviewId: string, eventIds: readonly string[]) => void;
}

interface Held {
  readonly stamp: string | null;
  readonly events: readonly QueuedEvent[];
}

const OUTBOX_PREFIX = "lahe.outbox.v1:";

function isQueuedEvent(value: unknown): value is QueuedEvent {
  if (!isJsonObject(value)) return false;
  const id = value["event_id"];
  return typeof id === "string" && id !== "";
}

function copyOf(event: QueuedEvent): QueuedEvent {
  const record = event["record"];
  return isJsonObject(record) ? { ...event, record: { ...record } } : { ...event };
}

function isContent(event: QueuedEvent): boolean {
  return event["event"] === EVENT.ITEM_CONTENT;
}

export function createOutbox(storage: StoragePort, stamps: Stamps): Outbox {
  const cache = new Map<string, Held>();

  function load(reviewId: string): readonly QueuedEvent[] {
    requireReviewId(reviewId);
    const key = OUTBOX_PREFIX + reviewId;
    const stamp = stamps.current(key);
    const cached = cache.get(reviewId);
    if (cached?.stamp === stamp) return cached.events;
    const stored = readJson(storage, key);
    const events = Array.isArray(stored) ? stored.filter(isQueuedEvent) : [];
    cache.set(reviewId, { stamp, events });
    return events;
  }

  function save(reviewId: string, events: readonly QueuedEvent[]): void {
    const key = OUTBOX_PREFIX + reviewId;
    writeJson(storage, key, events);
    cache.delete(reviewId);
    cache.set(reviewId, { stamp: stamps.move(key), events });
  }

  function replaced(queue: readonly QueuedEvent[], event: QueuedEvent): QueuedEvent[] {
    const at = queue.findIndex((queued) => queued.event_id === event.event_id);
    if (at !== -1) return queue.with(at, event);
    const kept = isContent(event)
      ? queue.filter((queued) => !isContent(queued) || queued["item"] !== event["item"] || queued["rev"] !== event["rev"])
      : queue;
    return [...kept, event];
  }

  return {
    events: (reviewId) => [...load(reviewId)],
    count: (reviewId) => load(reviewId).length,
    queue: (reviewId, event) => {
      requireReviewId(reviewId);
      if (!isQueuedEvent(event)) throw new TypeError("store.queueEvent: an event needs an event_id");
      save(reviewId, replaced(load(reviewId), copyOf(event)));
    },
    acknowledge: (reviewId, eventIds) => {
      const accepted = new Set(eventIds);
      const queue = load(reviewId);
      const kept = queue.filter((event) => !accepted.has(event.event_id));
      if (kept.length !== queue.length) save(reviewId, kept);
    }
  };
}
