/*
 * read-when: Changing how a review is made, adopted, narrowed, stamped, ended or retired.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { EVENT, newEvent } from "../../contract/events.ts";
import type { EventType, WireEvent } from "../../contract/events.ts";
import type { JsonObject } from "../../contract/json-object.ts";
import { isSafeId } from "../../contract/safe-id.ts";
import { isLoopbackPortOrigin } from "../../contract/script-tag.ts";
import { movedCopyOf } from "../sites/gone-worktree.ts";
import { movedFileOf } from "../sites/moved-page.ts";
import { realOrNull } from "./real-paths.ts";
import { LEGACY_OWNER, mintReviewId, mintToken } from "./review-record.ts";
import type { Review } from "./review-record.ts";
import type { Change, ReviewShelf } from "./review-shelf.ts";
import { assertSafeReviewId } from "./state-dir.ts";

export interface NewReview {
  readonly id?: string | undefined;
  readonly origins?: readonly string[] | undefined;
  readonly target_path?: string | null | undefined;
  readonly source_path?: string | null | undefined;
  readonly agent_session_id?: string | undefined;
  readonly only_recorded_pages?: boolean | undefined;
  readonly notes?: boolean | undefined;
  readonly adopt?: boolean | undefined;
}

export interface RecordedPath {
  readonly target_path?: string | null | undefined;
  readonly source_path?: string | null | undefined;
}

export interface ReviewWrite {
  readonly adopt: string | null;
  readonly origins: readonly string[];
  readonly paths: RecordedPath | null;
  readonly only: boolean;
  readonly source: { readonly hint: string; readonly page: string | null } | null;
}

export interface ReviewChanges {
  create(input?: NewReview): Review;
  write(id: string, write: ReviewWrite): Review;
  adopt(id: string, sessionId: string): Review;
  registerOrigin(id: string, origin: string | null | undefined): Review;
  removeOrigin(id: string, origin: string): Review;
  recordPaths(id: string, paths: RecordedPath): Review | null;
  settleFirstSource(id: string): boolean;
  isolate(id: string): boolean;
  stampServed(id: string, at?: string): Review;
  stampServedByHelper(id: string, at?: string): Review;
  retire(id: string, at?: string): Review;
  readonly end: (id: string) => { readonly ended_at: string };
}

type Step = (change: Change) => Change;

function messageless<T>(read: () => T): T | null {
  try {
    return read();
  } catch {
    return null;
  }
}

function originText(origin: string | null | undefined): string {
  return origin === null || origin === undefined || origin === "" ? "null" : origin;
}

export function createReviewChanges(options: {
  readonly dir: string;
  readonly shelf: ReviewShelf;
  readonly now: () => number;
  readonly ended: (id: string) => void;
}): ReviewChanges {
  const { dir, shelf, now, ended } = options;

  function timeNow(): string {
    return new Date(now()).toISOString();
  }

  function event(type: EventType, review: Review, payload?: JsonObject, extra?: { readonly ts?: string; readonly page_path?: string | null; readonly page_seq?: number; readonly source_hint?: string }): WireEvent {
    return newEvent({
      event: type,
      event_id: "ev_" + crypto.randomBytes(8).toString("hex"),
      review: review.id,
      ts: timeNow(),
      ...extra,
      ...(payload !== undefined && { payload })
    });
  }

  function changed(change: Change, review: Review, said: readonly string[] = [], events: readonly WireEvent[] = []): Change {
    return { review, events: [...change.events, ...events], said: [...change.said, ...said] };
  }

  function adopting(sessionId: string): Step {
    return (change) => {
      const review = change.review;
      if (!isSafeId(sessionId) || sessionId === LEGACY_OWNER) throw new Error("adopt needs an agent session id");
      if (review.agent_session_id === sessionId) return change;
      if (review.agent_session_id !== LEGACY_OWNER) {
        throw new Error("review " + review.id + " belongs to agent session " + review.agent_session_id + ", not " + sessionId);
      }
      return changed(
        change,
        { ...review, agent_session_id: sessionId },
        ["review " + review.id + " adopted into agent session " + sessionId],
        [event(EVENT.REVIEW_ADOPTED, review, { agent_session_id: sessionId })]
      );
    };
  }

  function registering(origin: string | null | undefined): Step {
    return (change) => {
      const review = change.review;
      const value = originText(origin);
      if (review.origins.includes(value)) return change;
      return changed(
        change,
        { ...review, origins: [...review.origins, value] },
        ["review " + review.id + " registered origin " + value],
        [event(EVENT.ORIGIN_REGISTERED, review, { origin: value })]
      );
    };
  }

  function removing(origin: string): Step {
    return (change) => {
      const review = change.review;
      if (!isLoopbackPortOrigin(origin)) {
        throw new Error("removeOrigin: only a loopback http origin is ever removed, not " + JSON.stringify(origin));
      }
      if (!review.origins.includes(origin)) return change;
      return changed(
        change,
        { ...review, origins: review.origins.filter((one) => one !== origin) },
        ["review " + review.id + " removed stale origin " + origin],
        [event(EVENT.ORIGIN_REMOVED, review, { origin })]
      );
    };
  }

  function pairedFirstSource(review: Review): string | null {
    const first = review.source_path;
    return first === null ? null : messageless(() => movedFileOf(dir, review, first));
  }

  function firstSourceMovedTo(review: Review, next: string): boolean {
    const first = review.source_path;
    if (first === null || first === next) return false;
    const real = realOrNull(next) ?? path.resolve(next);
    if (!fs.existsSync(first) && messageless(() => movedCopyOf(dir, first)) === real) return true;
    return pairedFirstSource(review) === real;
  }

  function withTarget(review: Review, target: string): Review {
    const next = review.target_path === target ? review : { ...review, target_path: target };
    return next.target_paths.includes(target) ? next : { ...next, target_paths: [...next.target_paths, target] };
  }

  function withSource(review: Review, source: string): Review {
    let next = review;
    let sources = next.source_paths ?? (next.source_path === null ? [] : [next.source_path]);
    if (!sources.includes(source)) sources = [...sources, source];
    if (sources !== next.source_paths) next = { ...next, source_paths: sources };
    if (next.source_path === null || firstSourceMovedTo(next, source)) next = { ...next, source_path: source };
    return next;
  }

  function recording(paths: RecordedPath): Step {
    return (change) => {
      let review = change.review;
      const { target_path: target, source_path: source } = paths;
      if (typeof target === "string" && target !== "") review = withTarget(review, target);
      if (typeof source === "string" && source !== "") review = withSource(review, source);
      return changed(change, review);
    };
  }

  const narrowing: Step = (change) => {
    const review = change.review;
    if (review.only_recorded_pages) return change;
    return changed(change, { ...review, only_recorded_pages: true }, [
      "review " + review.id + " is limited to the pages it recorded (--only)"
    ]);
  };

  function visiting(source: { readonly hint: string; readonly page: string | null }): Step {
    return (change) =>
      changed(change, change.review, [], [
        event(EVENT.PAGE_VISITED, change.review, undefined, { page_path: source.page, page_seq: 1, source_hint: source.hint })
      ]);
  }

  function serving(at: string): Step {
    return (change) => changed(change, { ...change.review, served_at: at });
  }

  function heldOr(id: string, missing: string): Review {
    const review = shelf.get(id);
    if (review === null) throw new Error(missing);
    return review;
  }

  function apply(review: Review, steps: readonly Step[]): Review {
    const change = steps.reduce<Change>((so, step) => step(so), { review, events: [], said: [] });
    return change.review === review && change.events.length === 0 ? review : shelf.commit(change);
  }

  function writeSteps(write: ReviewWrite): Step[] {
    return [
      ...(write.adopt === null ? [] : [adopting(write.adopt)]),
      ...write.origins.map(registering),
      ...(write.paths === null ? [] : [recording(write.paths)]),
      ...(write.only ? [narrowing] : []),
      ...(write.source === null ? [] : [visiting(write.source)])
    ];
  }

  function createNew(id: string, spec: NewReview): Review {
    const safe = assertSafeReviewId(id);
    const why = shelf.unread(safe);
    if (why !== null) {
      throw new Error("review " + id + " is on disk and could not be read (" + why + "). Nothing was changed. Run the command again");
    }
    const target = spec.target_path ?? null;
    const review: Review = {
      id: safe,
      token: mintToken(),
      origins: [],
      target_path: target,
      target_paths: target === null || target === "" ? [] : [target],
      source_path: spec.source_path ?? null,
      agent_session_id: spec.agent_session_id ?? LEGACY_OWNER,
      only_recorded_pages: spec.only_recorded_pages === true,
      notes: spec.notes === true,
      created_at: timeNow()
    };
    const made = event(EVENT.REVIEW_CREATED, review, {
      token: review.token,
      agent_session_id: review.agent_session_id,
      ...(review.notes && { notes: true })
    });
    const start: Change = { review, events: [made], said: ["review " + id + " created"] };
    return shelf.commit((spec.origins ?? []).map(registering).reduce<Change>((so, step) => step(so), start));
  }

  function create(spec: NewReview = {}): Review {
    const id = assertSafeReviewId(spec.id || mintReviewId());
    const existing = shelf.get(id) ?? shelf.load(id);
    if (existing === null) return createNew(id, spec);
    const owner = spec.agent_session_id;
    const sameSession: Step = (change) => {
      const held = change.review.agent_session_id;
      if (owner !== undefined && held !== owner) throw new Error("review " + id + " belongs to agent session " + held + ", not " + owner);
      return change;
    };
    return apply(existing, [
      ...(spec.adopt === true && owner !== undefined && existing.agent_session_id === LEGACY_OWNER ? [adopting(owner)] : []),
      sameSession,
      ...(spec.origins ?? []).map(registering),
      recording(spec),
      ...(spec.only_recorded_pages === true ? [narrowing] : [])
    ]);
  }

  function end(id: string): { readonly ended_at: string } {
    const review = heldOr(id, "endReview: no review named " + JSON.stringify(id));
    const endedAt = timeNow();
    shelf.commit({
      review,
      events: [event(EVENT.REVIEW_ARCHIVED, review, undefined, { ts: endedAt })],
      said: ["review " + id + " archived"]
    });
    ended(id);
    return { ended_at: endedAt };
  }

  return {
    create,
    write: (id, write) => apply(heldOr(id, "no review " + id), writeSteps(write)),
    adopt: (id, sessionId) => apply(heldOr(id, "no review " + id), [adopting(sessionId)]),
    registerOrigin: (id, origin) =>
      apply(heldOr(id, "registerOrigin: no review named " + JSON.stringify(id)), [registering(origin)]),
    removeOrigin: (id, origin) => apply(heldOr(id, "removeOrigin: no review named " + JSON.stringify(id)), [removing(origin)]),
    recordPaths: (id, paths) => {
      const review = shelf.get(id);
      return review === null ? null : apply(review, [recording(paths)]);
    },
    settleFirstSource(id) {
      const review = shelf.get(id);
      if (review === null || review.source_paths === undefined) return false;
      const paired = pairedFirstSource(review);
      if (paired === null) return false;
      const next = review.source_paths.find((one) => one !== review.source_path && (realOrNull(one) ?? path.resolve(one)) === paired);
      if (next === undefined) return false;
      apply(review, [(change) => changed(change, { ...change.review, source_path: next })]);
      return true;
    },
    isolate(id) {
      const review = shelf.get(id);
      if (review === null) return false;
      apply(review, [narrowing]);
      return true;
    },
    stampServed: (id, at) => apply(heldOr(id, "stampServed: no review named " + JSON.stringify(id)), [serving(at ?? timeNow())]),
    stampServedByHelper(id, at) {
      const review = heldOr(id, "stampServed: no review named " + JSON.stringify(id));
      return apply(review, [serving(at ?? timeNow()), ...review.origins.filter(isLoopbackPortOrigin).map(removing)]);
    },
    retire(id, at) {
      const review = heldOr(id, "retire: no review named " + JSON.stringify(id));
      if (review.retired_at !== undefined) return review;
      end(id);
      return apply(heldOr(id, "retire: no review named " + JSON.stringify(id)), [
        (change) => changed(change, { ...change.review, retired_at: at ?? timeNow() }, ["review " + id + " retired"])
      ]);
    },
    end
  };
}
