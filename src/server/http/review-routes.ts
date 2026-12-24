/*
 * read-when: Changing health, or how events are posted, a window claimed or a review ended.
 */

import { statusFor } from "../../contract/error-body.ts";
import { EVENT } from "../../contract/events.ts";
import type { EventType } from "../../contract/events.ts";
import { SERVICE_CONTRACT, API_VERSION } from "../../contract/service-contract.ts";
import { STATE } from "../../contract/record.ts";
import { currentItems, tickReview } from "../store/projection.ts";
import { parseClaim, parseEvents, parseRelease } from "./request-bodies.ts";
import { badRequest } from "./route-types.ts";
import type { Failed, Handler, ReviewHandler } from "./route-types.ts";
import { appendWakeLines, ownerSessionOf, wakeOnReviewEnd } from "./wake-lines.ts";

const PAGE_EVENTS: readonly EventType[] = [
  EVENT.ITEM_CREATED,
  EVENT.ITEM_CONTENT,
  EVENT.ITEM_READY,
  EVENT.ITEM_DELETED,
  EVENT.ITEM_CLOSED,
  EVENT.REPLY_SEEN
];

export function retiredRefusal(review: string): Failed {
  return { status: statusFor("PROTO_REVIEW_RETIRED"), error: { code: "PROTO_REVIEW_RETIRED", detail: review } };
}

export const health: Handler = (...[, deps]) => ({
  status: 200,
  body: {
    ok: true,
    version: deps.version,
    api: API_VERSION,
    service_contract: SERVICE_CONTRACT,
    started_at: deps.startedAt,
    catalog_seen_at: deps.catalog.seenAt()
  }
});

export const libraryGet: Handler = (...[, deps]) => ({
  status: 200,
  raw: { contentType: "application/javascript; charset=utf-8", text: deps.library.source }
});

export const eventsAppend: ReviewHandler = (request, deps) => {
  if (deps.reviews.isRetired(request.review)) return retiredRefusal(request.review);
  const events = parseEvents(request.body);
  if (!events.ok) return badRequest(events.detail);
  const result = deps.log.append(request.review, events.value, PAGE_EVENTS);
  tickReview(deps, request.review);
  appendWakeLines(request, deps, events.value, result);
  if (result.rejected.length > 0) {
    deps.log.serverLog(
      "review " + request.review + ": refused " + String(result.rejected.length) + " event(s): " +
        result.rejected.map((entry) => entry.reason).join("; ")
    );
  }
  return {
    status: 200,
    body: {
      accepted: [...result.accepted, ...result.duplicates],
      stored: result.accepted,
      duplicates: result.duplicates,
      rejected: result.rejected,
      seq: result.seq
    }
  };
};

export const windowClaim: ReviewHandler = (request, deps) => {
  const claim = parseClaim(request.body);
  if (!claim.ok) return badRequest(claim.detail);
  const answer = deps.reviews.claimWindow(request.review, claim.value);
  if (answer.granted) return { status: 200, body: answer };
  return { status: statusFor("PROTO_SECOND_WINDOW"), body: { ...answer, code: "PROTO_SECOND_WINDOW" } };
};

export const windowRelease: ReviewHandler = (request, deps) => ({
  status: 200,
  body: deps.reviews.releaseWindow(request.review, parseRelease(request.body))
});

export const reviewEnd: ReviewHandler = (request, deps) => {
  const owner = ownerSessionOf(request.review, deps);
  const ended = deps.reviews.endReview(request.review);
  const woke = wakeOnReviewEnd(deps, request.review, owner);
  const outstanding = currentItems(deps, request.review).filter((item) => item.state === STATE.READY).length;
  return { status: 200, body: { ended_at: ended.ended_at, outstanding_kept: outstanding, woke } };
};
