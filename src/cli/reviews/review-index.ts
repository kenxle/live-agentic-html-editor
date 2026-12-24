/*
 * read-when: Changing how a command finds the review of a file, or the reviews of a session.
 */

import path from "node:path";
import { LEGACY_ID } from "../../server/sessions/agent-sessions.ts";
import { targetsOf } from "../../server/sites/recorded-files.ts";
import { metaOnDisk, worldOf } from "../../server/store/review-files.ts";
import type { HeldReview, ReviewMeta } from "../../server/store/review-files.ts";

export interface ReviewIndex {
  all(): readonly HeldReview[];
  get(id: string): ReviewMeta | null;
  ownerOf(id: string): string;
  matching(file: string, session: string): string | null;
  newestTarget(session: string, file: string): string | null;
  sessionOf(file: string): string | null;
  again(): void;
}

function ownerIn(meta: ReviewMeta | null): string {
  const owner = meta?.agent_session_id;
  return typeof owner === "string" ? owner : LEGACY_ID;
}

function madeAt(meta: ReviewMeta): string {
  return typeof meta.created_at === "string" ? meta.created_at : "";
}

export function isRetired(meta: ReviewMeta): boolean {
  return typeof meta.retired_at === "string";
}

export function createReviewIndex(dir: string): ReviewIndex {
  const files = worldOf(dir);
  const alone = new Map<string, ReviewMeta | null>();
  let held: readonly HeldReview[] | null = null;

  function all(): readonly HeldReview[] {
    held ??= files.read();
    return held;
  }

  function get(id: string): ReviewMeta | null {
    if (held !== null) return files.held(id);
    let meta = alone.get(id);
    if (meta === undefined) {
      meta = metaOnDisk(dir, id);
      alone.set(id, meta);
    }
    return meta;
  }

  function newest(accepts: (meta: ReviewMeta) => boolean): string | null {
    let best: HeldReview | null = null;
    for (const one of all()) {
      if (isRetired(one.meta) || !accepts(one.meta)) continue;
      if (best === null || madeAt(one.meta) > madeAt(best.meta)) best = one;
    }
    return best?.id ?? null;
  }

  return {
    all,
    get,
    ownerOf: (id) => ownerIn(get(id)),
    matching: (file, session) =>
      newest((meta) => ownerIn(meta) === session && (meta.source_path === file || targetsOf(meta).includes(file))),
    newestTarget: (session, file) => newest((meta) => ownerIn(meta) === session && targetsOf(meta).includes(file)),
    sessionOf(file) {
      const asked = path.resolve(file);
      const owners = new Set<string>();
      for (const { meta } of all()) {
        if (isRetired(meta) || ownerIn(meta) === LEGACY_ID) continue;
        if (meta.source_path === asked || targetsOf(meta).includes(asked)) owners.add(ownerIn(meta));
      }
      const [first, ...others] = [...owners].sort();
      if (others.length === 0) return first ?? null;
      throw new Error(
        "this target belongs to more than one agent session (" + [...owners].sort().join(", ") + "); rerun with --session <id>"
      );
    },
    again() {
      alone.clear();
      if (held !== null) held = files.read();
    }
  };
}
