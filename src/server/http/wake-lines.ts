/*
 * read-when: Changing what wakes an agent, or when a comment woke nobody.
 */

import { EVENT, EVENT_FIELD } from "../../contract/events.ts";
import { isJsonObject } from "../../contract/json-object.ts";
import { isSafeId } from "../../contract/safe-id.ts";
import type { ReadyWork, WakeFeed } from "../sessions/wake-feed.ts";
import type { AppendResult } from "../store/event-log.ts";
import { awaitsAnswer } from "../store/projection.ts";
import { LEGACY_OWNER } from "../store/review-record.ts";
import type { ReviewRequest, RouteDeps } from "./route-types.ts";

const WAKE_EVENTS: readonly unknown[] = [EVENT.ITEM_READY, EVENT.ITEM_REOPENED];

const owedTo = new WeakMap<WakeFeed, Map<string, Map<string, ReadyWork>>>();

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function ownerSessionOf(reviewId: string, deps: Pick<RouteDeps, "reviews">): string | null {
  const owner = deps.reviews.get(reviewId)?.agent_session_id;
  return owner === undefined || owner === LEGACY_OWNER || !isSafeId(owner) ? null : owner;
}

function keyOf(work: ReadyWork): string {
  return JSON.stringify([work.review, work.item, work.rev]);
}

function owe(deps: Pick<RouteDeps, "agentSessions" | "log">, work: ReadyWork, why: unknown): void {
  const feed = deps.agentSessions.wake;
  const sessions = owedTo.get(feed) ?? new Map<string, Map<string, ReadyWork>>();
  owedTo.set(feed, sessions);
  const owed = sessions.get(work.session) ?? new Map<string, ReadyWork>();
  sessions.set(work.session, owed);
  if (owed.has(keyOf(work))) return;
  owed.set(keyOf(work), work);
  deps.log.serverLog("review " + work.review + ": could not append to the wake feed: " + messageOf(why));
}

export function payOwed(deps: Pick<RouteDeps, "agentSessions">, owner: string | null): void {
  if (owner === null) return;
  const feed = deps.agentSessions.wake;
  const owed = owedTo.get(feed)?.get(owner);
  if (owed === undefined) return;
  for (const [key, work] of owed) {
    try {
      feed.appendWork(work);
    } catch {
      return;
    }
    owed.delete(key);
  }
  owedTo.get(feed)?.delete(owner);
}

function waitingIn(review: string, deps: RouteDeps): (item: string, rev: number | null) => boolean {
  try {
    return awaitsAnswer(deps, review);
  } catch (error) {
    deps.log.serverLog("review " + review + ": could not tell whether a comment posted again still waits: " + messageOf(error));
    return () => true;
  }
}

export function appendWakeLines(request: ReviewRequest, deps: RouteDeps, events: readonly unknown[], result: AppendResult): number {
  const owner = ownerSessionOf(request.review, deps);
  if (owner === null) return 0;
  payOwed(deps, owner);
  const stored = new Set(result.accepted);
  const storedBefore = new Set(result.duplicates);
  const asked = new Set<string>();
  let stillWaits: ((item: string, rev: number | null) => boolean) | null = null;
  let appended = 0;
  for (const event of events) {
    if (!isJsonObject(event)) continue;
    const id = event[EVENT_FIELD.EVENT_ID];
    if (typeof id !== "string") continue;
    const isNew = stored.delete(id);
    const item = event[EVENT_FIELD.ITEM];
    if (!WAKE_EVENTS.includes(event[EVENT_FIELD.EVENT]) || !isSafeId(item)) continue;
    const said = event[EVENT_FIELD.REV];
    const rev = typeof said === "number" ? said : null;
    const work: ReadyWork = { session: owner, review: request.review, item, rev };
    if (!isNew) {
      if (!storedBefore.has(id) || asked.has(keyOf(work))) continue;
      asked.add(keyOf(work));
      stillWaits ??= waitingIn(request.review, deps);
      if (!stillWaits(item, rev)) continue;
    }
    try {
      if (deps.agentSessions.wake.appendWork(work) !== null) appended += 1;
    } catch (error) {
      owe(deps, work, error);
    }
  }
  return appended;
}

export function wakeOnReviewEnd(deps: RouteDeps, reviewId: string, owner: string | null): boolean {
  if (owner === null) return false;
  try {
    return deps.agentSessions.wake.appendReviewEnded(owner, reviewId) !== null;
  } catch (error) {
    deps.log.serverLog("review " + reviewId + ": could not append the end line to the wake feed: " + messageOf(error));
    return false;
  }
}
