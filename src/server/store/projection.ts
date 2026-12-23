/*
 * read-when: Changing how a server or a command reaches the projector of a state folder, or which reviews stay on its timer.
 */

import type { Item } from "../../contract/record.ts";
import { isListening } from "../sessions/liveness.ts";
import type { ListeningStore } from "../sessions/liveness.ts";
import type { EventLog } from "./event-log.ts";
import { WATCH_KEEP_MS, createProjector } from "./projector.ts";
import type { CurrentProjection, Projector, Tick } from "./projector.ts";
import type { HeldReply } from "./replies.ts";

export interface OpenReviews {
  lastSeenAt(reviewId: string): string | null;
  get(reviewId: string): { readonly agent_session_id?: string | undefined } | null;
}

export interface ProjectionDeps {
  readonly log: EventLog;
  readonly now?: (() => number) | undefined;
  readonly reviews?: OpenReviews | undefined;
  readonly agentSessions?: ListeningStore | undefined;
}

const projectors = new Map<string, Projector>();

export function stillOpen(deps: Pick<ProjectionDeps, "reviews" | "agentSessions">, reviewId: string, now: number): boolean {
  if (!deps.reviews) return false;
  const seen = Date.parse(deps.reviews.lastSeenAt(reviewId) || "");
  if (now - seen < WATCH_KEEP_MS) return true;
  const session = deps.reviews.get(reviewId)?.agent_session_id;
  return !!session && !!deps.agentSessions && isListening(deps.agentSessions, session, now);
}

export function attach(deps: ProjectionDeps): Projector {
  let projector = projectors.get(deps.log.dir);
  if (projector === undefined) {
    projector = createProjector({
      dir: deps.log.dir,
      log: deps.log,
      now: deps.now,
      wanted: (reviewId, now) => stillOpen(deps, reviewId, now)
    });
    projectors.set(deps.log.dir, projector);
  }
  return projector;
}

export function startWatching(deps: ProjectionDeps, reviewIds?: readonly string[]): Projector {
  const projector = attach(deps);
  projector.start(reviewIds);
  return projector;
}

export function tickReview(deps: ProjectionDeps, reviewId: string): Tick {
  return attach(deps).tickReview(reviewId);
}

export function currentProjection(deps: ProjectionDeps, reviewId: string): CurrentProjection {
  return attach(deps).currentProjection(reviewId);
}

export function currentItems(deps: ProjectionDeps, reviewId: string): readonly Item[] {
  return attach(deps).currentItems(reviewId);
}

export function foldOnce(deps: ProjectionDeps, reviewId: string): Tick {
  return attach(deps).foldOnce(reviewId);
}

export function readOnce(deps: ProjectionDeps, reviewId: string): CurrentProjection {
  return attach(deps).readOnce(reviewId);
}

export function heldReplies(deps: ProjectionDeps, reviewId: string): readonly HeldReply[] {
  return attach(deps).heldReplies(reviewId);
}

export function awaitsAnswer(deps: ProjectionDeps, reviewId: string, item: string, rev: number | null): boolean {
  return attach(deps).awaitsAnswer(reviewId, item, rev);
}
