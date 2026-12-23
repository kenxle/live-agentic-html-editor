/*
 * read-when: A card says that the agent has not seen it.
 */

import { EVENT } from "../../../../contract/events.ts";
import { failure, tolerateStorageQuota } from "../../../../contract/failures.ts";
import type { Failure } from "../../../../contract/failures.ts";
import { isJsonObject } from "../../../../contract/json-object.ts";
import type { QueuedEvent } from "../../storage/outbox.ts";
import type { Store } from "../../storage/store.ts";

interface Rejected {
  readonly event_id: string;
  readonly code: string | null;
  readonly reason: string | null;
}

export interface PostAnswer {
  readonly accepted: readonly string[];
  readonly rejected: readonly Rejected[];
}

export interface Refusals {
  settle(sent: readonly QueuedEvent[], answer: PostAnswer): readonly string[];
  tooBig(event: QueuedEvent): void;
  refusalFor(itemId: string): Failure | null;
}

function textOrNull(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function listIn(body: unknown, key: string): readonly unknown[] {
  const list = isJsonObject(body) ? body[key] : null;
  return Array.isArray(list) ? list : [];
}

export function parsePostAnswer(body: unknown): PostAnswer {
  const rejected: Rejected[] = [];
  for (const entry of listIn(body, "rejected")) {
    if (!isJsonObject(entry)) continue;
    const id = entry["event_id"];
    if (typeof id !== "string") continue;
    rejected.push({ event_id: id, code: textOrNull(entry["code"]), reason: textOrNull(entry["reason"]) });
  }
  return { accepted: listIn(body, "accepted").filter((id) => typeof id === "string"), rejected };
}

export function namesAny(sent: readonly QueuedEvent[], answer: PostAnswer): boolean {
  const named = new Set([...answer.accepted, ...answer.rejected.map((entry) => entry.event_id)]);
  return sent.some((event) => named.has(event.event_id));
}

export function createRefusals(options: {
  readonly review: string;
  readonly store: Pick<Store, "markRefused" | "clearRefused" | "refusedFor">;
  readonly onFailure: (failure: Failure) => void;
  readonly onItemRefused: (itemId: string, failure: Failure) => void;
}): Refusals {
  const { review, store, onFailure, onItemRefused } = options;
  const known = new Map<string, Failure>();

  function itemOf(event: QueuedEvent): string | null {
    return textOrNull(event["item"]) || null;
  }

  function refuse(event: QueuedEvent, code: string | null, reason: string | null): void {
    const itemId = itemOf(event);
    if (itemId === null || event["event"] === EVENT.REPLY_SEEN) return;
    const raised = failure("RUN_EVENT_REFUSED", { item: itemId, helper_code: code, reason });
    known.set(itemId, raised);
    tolerateStorageQuota(() => {
      store.markRefused(review, itemId, raised);
    }, onFailure);
    try {
      onItemRefused(itemId, raised);
    } catch {
      return;
    }
  }

  return {
    settle: (sent, answer) => {
      const byId = new Map(sent.map((event) => [event.event_id, event]));
      for (const id of answer.accepted) {
        const event = byId.get(id);
        const itemId = event ? itemOf(event) : null;
        if (itemId === null) continue;
        known.delete(itemId);
        tolerateStorageQuota(() => {
          store.clearRefused(review, itemId);
        }, onFailure);
      }
      const refused: string[] = [];
      for (const entry of answer.rejected) {
        const event = byId.get(entry.event_id);
        if (!event) continue;
        refused.push(entry.event_id);
        refuse(event, entry.code, entry.reason);
      }
      return refused;
    },
    tooBig: (event) => {
      refuse(event, null, null);
    },
    refusalFor: (itemId) => {
      const held = known.get(itemId) ?? store.refusedFor(review, itemId);
      if (held) known.set(itemId, held);
      return held;
    }
  };
}
