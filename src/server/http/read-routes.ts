/*
 * read-when: Changing what a page or a command reads of a review, or the reply poll.
 */

import { EVENT, EVENT_FIELD } from "../../contract/events.ts";
import { pageCanCarryStamp } from "../../domain/stamp-source.ts";
import { busy, settled } from "../rendering/pandoc.ts";
import { pageRecords } from "../sites/page-records.ts";
import { currentItems, currentProjection, heldReplies, readOnce, startWatching, tickReview } from "../store/projection.ts";
import { agentLiveness, noteReplyActivity } from "./agent-answer.ts";
import type { Outcome, ReviewHandler, ReviewRequest, RouteDeps } from "./route-types.ts";
import { ownerSessionOf, payOwed } from "./wake-lines.ts";

const RENDER_WAIT_MS = 500;

const POLLED_EVENTS: readonly unknown[] = [EVENT.REPLY_FOLDED, EVENT.REPLY_REJECTED, EVENT.REPLY_SEEN];

function read(request: ReviewRequest, deps: RouteDeps, waited: boolean): Outcome | Promise<Outcome> {
  const once = request.query["once"] === "1" ? readOnce(deps, request.review) : null;
  if (once === null) {
    startWatching(deps, [request.review]);
    tickReview(deps, request.review);
  }
  const held = heldReplies(deps, request.review);
  if (held.length > 0 && !waited) return settled(RENDER_WAIT_MS).then(() => read(request, deps, true));
  const current = once ?? currentProjection(deps, request.review);
  return {
    status: 200,
    body: {
      ...current.projection,
      seq: deps.log.currentSeq(request.review),
      page_last_seen_at: deps.reviews.lastSeenAt(request.review),
      last_heal_at: deps.reviews.lastHealAt(request.review),
      draft_count: current.draft_count,
      replies_waiting: held
    }
  };
}

export const reviewRead: ReviewHandler = (request, deps) => {
  payOwed(deps, ownerSessionOf(request.review, deps));
  return read(request, deps, false);
};

export const recordsRead: ReviewHandler = (request, deps) => {
  payOwed(deps, ownerSessionOf(request.review, deps));
  const review = deps.reviews.get(request.review);
  const items = currentItems(deps, request.review);
  const shown =
    review === null
      ? { records: [], others: [] }
      : pageRecords(deps.dir, review, request.origin || null, request.query["page_path"] || null, items);
  return { status: 200, body: { records: shown.records, others: shown.others, seq: deps.log.currentSeq(request.review) } };
};

function sinceOf(value: string | undefined): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function poll(request: ReviewRequest, deps: RouteDeps, waited: boolean): Outcome | Promise<Outcome> {
  const owner = ownerSessionOf(request.review, deps);
  payOwed(deps, owner);
  noteReplyActivity(deps, tickReview(deps, request.review), owner);
  const pagePath = request.query["page_path"] || null;
  const origin = request.origin || null;
  const targetMtime = deps.reviews.targetMtime(request.review, pagePath, origin);
  if (!waited && busy() && deps.reviews.pageIsBehind(request.review, pagePath, origin)) {
    return settled(RENDER_WAIT_MS).then(() => poll(request, deps, true));
  }
  const events = deps.log
    .since(request.review, sinceOf(request.query["since"]))
    .filter((event) => POLLED_EVENTS.includes(event[EVENT_FIELD.EVENT]));
  return {
    status: 200,
    body: {
      events,
      seq: deps.log.currentSeq(request.review),
      target_mtime: targetMtime,
      stamp_carriable: pageCanCarryStamp({ path: pagePath, source_hint: deps.reviews.sourcePath(request.review) }),
      agent_liveness: agentLiveness(request.review, deps, owner)
    }
  };
}

export const repliesPoll: ReviewHandler = (request, deps) => poll(request, deps, false);
