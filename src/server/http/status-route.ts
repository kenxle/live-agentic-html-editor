/*
 * read-when: Changing how the server answers lahe status about every review, or one session's.
 */

import fs from "node:fs";
import type { StatusAnswer, StatusReview } from "../../contract/status-answer.ts";
import { isDraft, isUnansweredReady } from "../../domain/item-status.ts";
import { foldOnce } from "../store/projection.ts";
import { discover } from "../store/reply-files.ts";
import { cannotTell, metaOf, reviewIds } from "../store/review-files.ts";
import { itemsFrom } from "../store/review-fold.ts";
import { eventsPath } from "../store/state-dir.ts";
import type { RouteDeps } from "./route-types.ts";

const SLICE_MS = 30;

interface Counted {
  readonly key: string;
  readonly ready: number;
  readonly drafts: number;
}

const counted = new WeakMap<RouteDeps, Map<string, Counted>>();

function statKey(file: string): string {
  const stat = fs.statSync(file, { throwIfNoEntry: false });
  return stat === undefined ? "-" : [stat.mtimeMs, stat.size, stat.ino].join(":");
}

function keyOf(dir: string, id: string): string {
  return [eventsPath(dir, id), ...discover(dir, id).files.map((file) => file.path)].map(statKey).join("|");
}

function count(deps: RouteDeps, id: string): Omit<Counted, "key"> {
  const items = itemsFrom(deps.log.read(id));
  return { ready: items.filter(isUnansweredReady).length, drafts: items.filter(isDraft).length };
}

function countsOf(deps: RouteDeps, id: string): Counted {
  let held = counted.get(deps);
  if (held === undefined) {
    held = new Map();
    counted.set(deps, held);
  }
  const key = keyOf(deps.dir, id);
  const known = held.get(id);
  if (known?.key === key) return known;
  let found = count(deps, id);
  if (found.ready > 0) {
    foldOnce(deps, id);
    found = count(deps, id);
  }
  const fresh = { key: keyOf(deps.dir, id), ...found };
  held.set(id, fresh);
  return fresh;
}

function sessionOf(dir: string, id: string): string {
  const owner = metaOf(dir, id)?.agent_session_id;
  return typeof owner === "string" ? owner : "legacy";
}

export async function statusAnswer(deps: RouteDeps, session: string | null): Promise<StatusAnswer> {
  const { dir } = deps;
  const ids = reviewIds(dir);
  let complete = ids !== null && !cannotTell(dir);
  const reviews: StatusReview[] = [];
  let began = performance.now();
  for (const id of ids ?? []) {
    if (performance.now() - began >= SLICE_MS) {
      await new Promise((resolve) => {
        setImmediate(resolve);
      });
      began = performance.now();
    }
    const owner = sessionOf(dir, id);
    if (session !== null && owner !== session) continue;
    try {
      const { ready, drafts } = countsOf(deps, id);
      reviews.push({
        id,
        session: owner,
        ready,
        drafts,
        page_last_seen_at: deps.reviews.lastSeenAt(id),
        last_heal_at: deps.reviews.lastHealAt(id)
      });
    } catch {
      complete = false;
    }
  }
  return { complete, reviews };
}
