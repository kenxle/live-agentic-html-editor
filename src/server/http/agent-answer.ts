/*
 * read-when: Changing what the rail hears about waiting work or the agent.
 */

import { AGENT_LIVENESS } from "../../contract/agent-liveness.ts";
import { isUnansweredReady } from "../../domain/item-status.ts";
import type { ProjectedItem } from "../../domain/review-shape.ts";
import type { Liveness } from "../sessions/liveness.ts";
import { currentProjection } from "../store/projection.ts";
import type { Tick } from "../store/projector.ts";
import type { RouteDeps } from "./route-types.ts";

export interface WaitingWork {
  readonly unanswered: number;
  readonly oldest: string | null;
  readonly oldestItem: string | null;
  readonly lastReplyAt: string | null;
}

export type RailLiveness = Omit<Liveness, "presence" | "session_name_from_page"> & {
  readonly session_name_from_page?: boolean;
};

const caches = new WeakMap<RouteDeps, Map<string, { readonly seq: number; readonly work: WaitingWork }>>();

function later(one: string | null, at: string | null | undefined): string | null {
  return at && (one === null || at > one) ? at : one;
}

function waitsSince(item: ProjectedItem): string | null {
  const held = item.handled_not_on_page ? item.reply?.at : null;
  return held || item.waiting_since || item.reviewer_last_changed_at || item.card_first_created_at || null;
}

function countOf(items: readonly ProjectedItem[]): WaitingWork {
  let unanswered = 0;
  let oldest: string | null = null;
  let oldestItem: string | null = null;
  let lastReplyAt: string | null = null;
  for (const item of items) {
    lastReplyAt = later(lastReplyAt, item.reply?.at);
    for (const round of item.thread) lastReplyAt = later(lastReplyAt, round.agent.at);
    if (!isUnansweredReady(item)) continue;
    unanswered += 1;
    const at = waitsSince(item);
    if (at !== null && (oldest === null || at < oldest)) {
      oldest = at;
      oldestItem = item.id || null;
    }
  }
  return { unanswered, oldest, oldestItem, lastReplyAt };
}

export function waitingWork(reviewId: string, deps: RouteDeps): WaitingWork {
  const cache = caches.get(deps) ?? new Map<string, { readonly seq: number; readonly work: WaitingWork }>();
  caches.set(deps, cache);
  const seq = deps.log.currentSeq(reviewId);
  const cached = cache.get(reviewId);
  if (cached?.seq === seq) return cached.work;
  const work = countOf(currentProjection(deps, reviewId).projection.pages.flatMap((page) => page.items));
  cache.set(reviewId, { seq, work });
  return work;
}

function nobody(work: WaitingWork): RailLiveness {
  return {
    state: work.unanswered > 0 ? AGENT_LIVENESS.STATE.WAITING : AGENT_LIVENESS.STATE.NONE,
    unanswered: work.unanswered,
    oldest_unanswered_at: work.oldest,
    last_reply_at: work.lastReplyAt,
    listening: null,
    monitor_at: null,
    activity_at: null,
    oldest_unanswered_item: work.oldestItem,
    session_id: null,
    state_dir_flag_needed: false,
    session_name: null
  };
}

export function agentLiveness(reviewId: string, deps: RouteDeps, owner: string | null): RailLiveness {
  const work = waitingWork(reviewId, deps);
  if (owner === null) return nobody(work);
  const rail = {
    ...deps.agentSessions.liveness(owner, {
      unanswered: work.unanswered,
      oldestUnansweredAt: work.oldest,
      oldestUnansweredItem: work.oldestItem,
      lastReplyAt: work.lastReplyAt
    })
  };
  delete rail.presence;
  return rail;
}

export function noteReplyActivity(deps: RouteDeps, tick: Tick, owner: string | null): void {
  if (owner === null || tick.summary === null || tick.summary.accepted.length === 0) return;
  deps.agentSessions.touchActivity(owner);
}
