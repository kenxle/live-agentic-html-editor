/*
 * read-when: Changing what the server's other parts may ask of the reviews.
 */

import path from "node:path";
import { CLIENT_LAYER } from "../../contract/headers.ts";
import { DEFAULT_HOST, DEFAULT_PORT } from "../../contract/server-address.ts";
import type { ReviewAuthConfig } from "../../contract/request-checks.ts";
import { createPageTimes } from "../sites/page-times.ts";
import type { EventLog } from "./event-log.ts";
import { createReadyFile } from "./ready-file.ts";
import type { ReadyDetails } from "./ready-file.ts";
import { createReviewChanges } from "./review-changes.ts";
import type { ReviewChanges } from "./review-changes.ts";
import type { Review } from "./review-record.ts";
import { createReviewShelf } from "./review-shelf.ts";
import type { ReviewShelf } from "./review-shelf.ts";
import { createWindowHolders } from "./window-holders.ts";
import type { ClaimAnswer, ClaimRequest, HolderNow, LiveHolder } from "./window-holders.ts";

export { mintReviewId, mintToken } from "./review-record.ts";
export { RESCAN_INTERVAL_MS } from "./review-shelf.ts";
export { HEARTBEAT_SECONDS, QUIET_HEARTBEAT_SECONDS } from "./window-holders.ts";

const BUNDLE = path.join(import.meta.dirname, "..", "..", "..", "dist", "lahe-layer.js");

export interface Reviews extends Omit<ReviewChanges, "end"> {
  loadFromDisk(): void;
  loading(count: number): Generator<undefined, void>;
  load(id: string): Review | null;
  get(id: unknown): Review | null;
  ensureKnown(id: unknown): Review | null;
  list(): string[];
  endReview(id: string): { readonly ended_at: string };
  isNotes(id: string): boolean;
  isRetired(id: string): boolean;
  sourcePath(id: string): string | null;
  configOf(id: unknown): ReviewAuthConfig;
  originHeld(origin: string): boolean;
  touch(id: string, client: unknown): string | null;
  lastSeenAt(id: string): string | null;
  targetMtime(id: string, pagePath: string | null, pageOrigin: string | null): string | null;
  pageIsBehind(id: string, pagePath: string | null, pageOrigin: string | null): boolean;
  lastHealAt(id: string): string | null;
  writeReadyFile(details: ReadyDetails): void;
  mendReadyFile(stateId: string | null): void;
  loadSessions(): void;
  claimWindow(id: string, request: ClaimRequest): ClaimAnswer;
  releaseWindow(id: string, request: { readonly session_secret?: string | undefined }): { readonly released: boolean };
  holderOf(id: string): HolderNow | null;
  liveHolders(withinMs?: number): LiveHolder[];
  openWindowReviews(): string[];
  stalled(lateMs: number): void;
  stop(): void;
}

export function createReviews(options: {
  readonly dir: string;
  readonly log: EventLog;
  readonly now?: (() => number) | undefined;
}): Reviews {
  const { dir, log } = options;
  if (!dir) throw new Error("createReviews: dir is required");
  const now = options.now ?? Date.now;
  const holders = createWindowHolders({ dir, log, now });
  const ready = createReadyFile({ dir, log, reviews: (): Iterable<Review> => shelf.all() });
  const shelf: ReviewShelf = createReviewShelf({ dir, log, ready, now });
  const changes = createReviewChanges({ dir, shelf, now, ended: (id) => {
    holders.forget(id);
  } });
  const pages = createPageTimes({
    dir,
    log,
    bundle: BUNDLE,
    now,
    serverOrigin: () => "http://" + DEFAULT_HOST + ":" + String(ready.port() || DEFAULT_PORT)
  });
  const lastSeen = new Map<string, string>();
  const { end, ...change } = changes;

  return {
    ...change,
    endReview: end,
    loadFromDisk() {
      const steps = shelf.loading(Number.POSITIVE_INFINITY);
      while (steps.next().done !== true) continue;
    },
    loading: (count) => shelf.loading(count),
    load: (id) => shelf.load(id),
    get: (id) => shelf.get(id),
    ensureKnown: (id) => shelf.ensureKnown(id),
    list: () => shelf.list(),
    isNotes: (id) => shelf.get(id)?.notes === true,
    isRetired: (id) => shelf.get(id)?.retired_at !== undefined,
    sourcePath: (id) => shelf.get(id)?.source_path || null,
    configOf(id) {
      const review = shelf.get(id);
      return { reviews: review === null ? {} : { [review.id]: { token: review.token, origins: [...review.origins] } } };
    },
    originHeld: (origin) => [...shelf.all()].some((review) => review.origins.includes(origin)),
    touch(id, client) {
      if (client !== CLIENT_LAYER || shelf.get(id) === null) return null;
      const at = new Date(now()).toISOString();
      lastSeen.set(id, at);
      return at;
    },
    lastSeenAt(id) {
      const touched = lastSeen.get(id);
      if (touched !== undefined) return touched;
      const heard = holders.lastSeen(id);
      return heard === null ? null : new Date(heard).toISOString();
    },
    targetMtime(id, pagePath, pageOrigin) {
      const review = shelf.get(id);
      return review === null ? null : pages.timeFor(review, pageOrigin, pagePath);
    },
    pageIsBehind(id, pagePath, pageOrigin) {
      const review = shelf.get(id);
      return review !== null && pages.isBehind(review, pageOrigin, pagePath);
    },
    lastHealAt: (id) => pages.lastHealAt(id),
    writeReadyFile: (details) => {
      ready.write(details);
    },
    mendReadyFile: (stateId) => {
      ready.mend(stateId);
    },
    loadSessions: () => {
      holders.restore();
    },
    claimWindow: (id, request) => holders.claim(id, request),
    releaseWindow: (id, request) => holders.release(id, request.session_secret),
    holderOf: (id) => holders.holderOf(id),
    liveHolders: (withinMs) => holders.live(withinMs),
    openWindowReviews: () => holders.open(),
    stalled: (lateMs) => {
      holders.stalled(lateMs);
    },
    stop() {
      const superseded = ready.superseded();
      ready.stop();
      if (!superseded) holders.save();
    }
  };
}
