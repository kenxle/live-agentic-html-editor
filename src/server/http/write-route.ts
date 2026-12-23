/*
 * read-when: Changing what `lahe add` may change on a review the server holds.
 */

import { ORIGIN_LIMIT } from "../../contract/review-write.ts";
import { isSafeId } from "../../contract/safe-id.ts";
import { LEGACY_OWNER } from "../store/review-record.ts";
import { parseReviewWrite } from "./request-bodies.ts";
import { retiredRefusal } from "./review-routes.ts";
import { badRequest } from "./route-types.ts";
import type { ReviewHandler, ReviewRequest, RouteDeps } from "./route-types.ts";

function firstOverLimit(held: readonly string[], asked: readonly string[]): string | null {
  const all = new Set(held);
  for (const origin of asked) {
    all.add(origin);
    if (all.size > ORIGIN_LIMIT) return origin;
  }
  return null;
}

function mayAdopt(request: ReviewRequest, deps: RouteDeps, session: string, owner: string | null): boolean {
  if (owner !== LEGACY_OWNER && owner !== session) return false;
  return deps.catalogQueue
    .pendingFor(session, deps.now())
    .some((asked) => asked.review === request.review && asked.action === "pickup");
}

export const reviewWrite: ReviewHandler = (request, deps) => {
  if (deps.reviews.isRetired(request.review)) return retiredRefusal(request.review);
  const parsed = parseReviewWrite(request.body);
  if (!parsed.ok) return badRequest(parsed.detail);
  const { origins, adoptSession, paths, only, source, notes } = parsed.value;
  const held = deps.reviews.get(request.review);
  const heldOrigins = held?.origins ?? [];
  const over = firstOverLimit(heldOrigins, origins);
  if (over !== null) {
    return badRequest(
      "refused origin " + JSON.stringify(over) + ": review " + request.review + " already holds " +
        String(heldOrigins.length) + " origins and the limit is " + String(ORIGIN_LIMIT)
    );
  }
  let adopt: string | null = null;
  if (adoptSession !== undefined) {
    if (!isSafeId(adoptSession) || !mayAdopt(request, deps, adoptSession, held?.agent_session_id ?? null)) {
      return {
        status: 409,
        error: {
          code: "PROTO_BAD_REQUEST",
          detail: "refused adopt_session: only a review from before sessions, with a Library pick-up pending for that session"
        }
      };
    }
    adopt = adoptSession;
  }
  deps.reviews.write(request.review, { adopt, origins, paths, only, source });
  return {
    status: 200,
    body: {
      origins,
      recorded_source: source !== null,
      recorded_paths: paths !== null,
      only_recorded_pages: only,
      adopted_into: adopt,
      notes: notes && deps.reviews.isNotes(request.review),
      seq: deps.log.currentSeq(request.review)
    }
  };
};
