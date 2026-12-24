/*
 * read-when: Changing which review lahe add puts a page on, or when it refuses another session's review.
 */

import { isSafeId } from "../../contract/safe-id.ts";
import type { SafeId } from "../../contract/safe-id.ts";
import { ACTION, createQueue } from "../../server/library/requests.ts";
import { LEGACY_ID } from "../../server/sessions/agent-sessions.ts";
import { reviewsRoot } from "../../server/store/state-dir.ts";
import { isRetired } from "../reviews/review-index.ts";
import type { ReviewIndex } from "../reviews/review-index.ts";
import type { AddOptions } from "./add-options.ts";

export type Picked =
  | { readonly state: "new" }
  | { readonly state: "reuse"; readonly id: SafeId; readonly why: string; readonly adopt: boolean }
  | { readonly state: "refused"; readonly why: string };

export type PickOptions = Pick<AddOptions, "review" | "isNew" | "adopt" | "session">;

export interface PickFacts {
  readonly dir: string;
  readonly target: string;
  readonly carried: string | null;
  readonly index: ReviewIndex;
  readonly nowMs: number;
}

function pickupWaits(dir: string, review: string, session: string, nowMs: number): boolean {
  try {
    return createQueue({ dir })
      .pendingFor(session, nowMs)
      .some((asked) => asked.review === review && asked.action === ACTION.PICKUP);
  } catch {
    return false;
  }
}

function reuse(id: SafeId, why: string, session: string, options: PickOptions, facts: PickFacts): Picked {
  const owner = facts.index.ownerOf(id);
  if (owner === session) return { state: "reuse", id, why, adopt: false };
  if (!options.adopt || owner !== LEGACY_ID) {
    return {
      state: "refused",
      why:
        "review " + id + " belongs to agent session " + owner + ", not " + session +
        ". Start a new review or use the owning session."
    };
  }
  if (pickupWaits(facts.dir, id, session, facts.nowMs)) return { state: "reuse", id, why, adopt: true };
  return {
    state: "refused",
    why: "--adopt needs a Library pick-up of review " + id + " pending for agent session " + session + ", and there is none."
  };
}

export function pickReview(options: PickOptions, facts: PickFacts): Picked {
  const { dir, target, carried, index } = facts;
  const session = options.session ?? LEGACY_ID;
  const live = (id: string): boolean => {
    const meta = index.get(id);
    return meta !== null && !isRetired(meta);
  };
  if (options.review !== null) {
    if (live(options.review)) return reuse(options.review, "reused, named with --review", session, options, facts);
    return {
      state: "refused",
      why:
        "there is no review " + options.review + " in " + reviewsRoot(dir) +
        ".\nRun `lahe status` to see which reviews exist, or drop --review to start one."
    };
  }
  if (options.isNew) return { state: "new" };
  if (carried !== null) {
    if (!isSafeId(carried) || !live(carried)) return { state: "new" };
    return reuse(carried, "reused, already on this page", session, options, facts);
  }
  const matched = index.matching(target, session);
  if (!isSafeId(matched)) return { state: "new" };
  return { state: "reuse", id: matched, why: "reused, matched by path", adopt: false };
}
