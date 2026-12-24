/*
 * read-when: Changing when a review is folded or review.json written, or when a file on disk is behind what the server knows.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Item } from "../../contract/record.ts";
import { REPLY_POLL } from "../../contract/replies.ts";
import type { LoggedEvent } from "../../contract/events.ts";
import { isDraft, isUnansweredReady } from "../../domain/item-status.ts";
import { stringifyReview } from "../../domain/review-json.ts";
import type { ReviewJson } from "../../domain/review-shape.ts";
import { movedCopyOf } from "../sites/gone-worktree.ts";
import { movedFileOf } from "../sites/moved-page.ts";
import { aliasMap } from "../sites/old-origins.ts";
import { linkedFileForPage } from "../sites/page-files.ts";
import type { EventLog } from "./event-log.ts";
import { createHandledCheck } from "./handled-check.ts";
import type { HandledCheck } from "./handled-check.ts";
import { createReplyFolder } from "./replies.ts";
import type { FoldSummary, HeldReply } from "./replies.ts";
import { metaOnDisk } from "./review-files.ts";
import { continuesFold, createFold, foldEvents, itemsOf } from "./review-fold.ts";
import type { ReviewFold } from "./review-fold.ts";
import { projectFold } from "./review-projection.ts";
import type { ProjectionOptions } from "./review-projection.ts";
import { writeReviewJson } from "./review-writer.ts";
import { assertSafeReviewId, reviewJsonPath } from "./state-dir.ts";

export const WATCH_KEEP_MS: number = 60 * 60 * 1000;

export interface Tick {
  readonly wrote: boolean;
  readonly seq: number;
  readonly summary: FoldSummary | null;
}

export interface CurrentProjection {
  readonly projection: ReviewJson;
  readonly draft_count: number;
}

export interface ProjectorCounters {
  ticks: number;
  folds: number;
  writes: number;
  skips: number;
  dropped: number;
}

export interface ProjectorOptions {
  readonly dir: string;
  readonly log: EventLog;
  readonly intervalMs?: number | undefined;
  readonly now?: (() => number) | undefined;
  readonly wanted?: ((reviewId: string, now: number) => boolean) | undefined;
  readonly handledCheck?: HandledCheck | undefined;
}

export interface Projector {
  readonly counters: ProjectorCounters;
  start(reviewIds?: readonly string[]): void;
  stop(): void;
  watch(reviewId: string): void;
  watching(): readonly string[];
  tick(): void;
  tickReview(reviewId: string): Tick;
  currentProjection(reviewId: string): CurrentProjection;
  currentItems(reviewId: string): readonly Item[];
  foldOnce(reviewId: string): Tick;
  readOnce(reviewId: string): CurrentProjection;
  heldReplies(reviewId: string): readonly HeldReply[];
  awaitsAnswer(reviewId: string): (item: string, rev: number | null) => boolean;
}

interface Watched {
  fold: ReviewFold;
  wroteAt: number | null;
  started: boolean;
  epoch: number;
  askedAt: number;
  passing: boolean;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function createProjector(options: ProjectorOptions): Projector {
  if (!options.dir) throw new Error("createProjector: dir is required");
  const { dir, log } = options;
  const intervalMs = options.intervalMs ?? REPLY_POLL.INTERVAL_MS;
  const nowMs = options.now ?? Date.now;
  const wanted = options.wanted ?? ((): boolean => false);
  const checker = options.handledCheck ?? createHandledCheck({ dir, log });
  const folder = createReplyFolder({
    dir,
    log,
    items: (reviewId) => itemsOf(catchUp(reviewId).fold),
    pageShows: (reviewId, item) => checker.pageShows(reviewId, item)
  });

  const watched = new Map<string, Watched>();
  const written = new Map<string, string>();
  const droppedSeen = new Set<string>();
  const lookFailed = new Map<string, string>();
  const foldingAgain = new Set<string>();
  const counters: ProjectorCounters = { ticks: 0, folds: 0, writes: 0, skips: 0, dropped: 0 };
  let timer: ReturnType<typeof setInterval> | null = null;

  function reportDropped(reviewId: string, event: LoggedEvent, reason: string): void {
    const key = event.event_id;
    if (key && droppedSeen.has(key)) return;
    if (key) droppedSeen.add(key);
    counters.dropped += 1;
    log.serverLog("review " + reviewId + ": dropped a malformed item event " + JSON.stringify(key || "(no event_id)") + ": " + reason);
  }

  function movedPathOf(reviewId: string, file: string): string | null {
    let real: string | null;
    try {
      real = fs.realpathSync.native(file);
    } catch {
      real = null;
    }
    if (real === null) {
      const copy = movedCopyOf(dir, file);
      if (copy !== null) return copy;
    }
    if (real !== null && real === path.resolve(file)) return null;
    const meta = metaOnDisk(dir, reviewId);
    return meta === null ? null : movedFileOf(dir, meta, file);
  }

  function projectOptions(reviewId: string): ProjectionOptions {
    return {
      linkedFileFor: (pagePath) => linkedFileForPage(dir, reviewId, pagePath),
      originAliases: aliasMap(dir),
      movedPathFor: (file) => movedPathOf(reviewId, file)
    };
  }

  function entryFor(reviewId: string): Watched {
    let entry = watched.get(reviewId);
    if (entry === undefined) {
      entry = { fold: createFold(), wroteAt: null, started: false, epoch: -1, askedAt: nowMs(), passing: false };
      watched.set(reviewId, entry);
    }
    return entry;
  }

  function asked(reviewId: string): Watched {
    assertSafeReviewId(reviewId);
    const entry = entryFor(reviewId);
    entry.askedAt = nowMs();
    entry.passing = false;
    watched.delete(reviewId);
    watched.set(reviewId, entry);
    return entry;
  }

  function stillWanted(reviewId: string, now: number): boolean {
    try {
      return wanted(reviewId, now);
    } catch (error) {
      sayLookFailed(reviewId, messageOf(error));
      return true;
    }
  }

  function letGo(): void {
    const now = nowMs();
    const due: string[] = [];
    for (const [reviewId, entry] of watched) {
      if (now - entry.askedAt < WATCH_KEEP_MS) break;
      due.push(reviewId);
    }
    for (const reviewId of due) {
      if (watched.get(reviewId)?.passing !== true && stillWanted(reviewId, now)) asked(reviewId);
      else watched.delete(reviewId);
    }
  }

  function catchUp(reviewId: string): Watched {
    const entry = entryFor(reviewId);
    const onDropped = (event: LoggedEvent, reason: string): void => {
      reportDropped(reviewId, event, reason);
    };
    if (entry.started && log.epoch(reviewId) === entry.epoch) {
      const events = log.since(reviewId, entry.fold.seq);
      if (log.epoch(reviewId) === entry.epoch && continuesFold(entry.fold, events)) {
        foldEvents(entry.fold, events, { onDropped });
        return entry;
      }
    }
    const events = log.read(reviewId);
    entry.fold = createFold();
    entry.wroteAt = null;
    entry.epoch = log.epoch(reviewId);
    entry.started = true;
    foldEvents(entry.fold, events, { onDropped });
    return entry;
  }

  function sayLookFailed(reviewId: string, message: string): void {
    if (lookFailed.get(reviewId) === message) return;
    const said = log.serverLog("review " + reviewId + ": could not be read or written, and will be tried again: " + message);
    if (said !== "") lookFailed.set(reviewId, message);
  }

  function fileExists(reviewId: string): boolean {
    try {
      return fs.statSync(reviewJsonPath(dir, reviewId)).isFile();
    } catch {
      return false;
    }
  }

  function writeIfMoved(reviewId: string, entry: Watched): boolean {
    if (entry.wroteAt === entry.fold.seq) return false;
    const projected = projectFold(reviewId, entry.fold, projectOptions(reviewId));
    const comparable = stringifyReview({ ...projected, generated_at: "" });
    const hash = crypto.createHash("sha256").update(comparable).digest("base64");
    if (written.get(reviewId) === hash && fileExists(reviewId)) {
      entry.wroteAt = entry.fold.seq;
      counters.skips += 1;
      return false;
    }
    writeReviewJson(projected, { dir, review: reviewId });
    written.set(reviewId, hash);
    entry.wroteAt = entry.fold.seq;
    counters.writes += 1;
    return true;
  }

  function foldAgain(reviewId: string, ready: Promise<unknown>): void {
    if (foldingAgain.has(reviewId)) return;
    foldingAgain.add(reviewId);
    ready
      .finally(() => {
        foldingAgain.delete(reviewId);
      })
      .then(() => {
        foldOnce(reviewId);
      })
      .catch((error: unknown) => {
        sayLookFailed(reviewId, messageOf(error));
      });
  }

  function look(reviewId: string): Tick {
    assertSafeReviewId(reviewId);
    let summary: FoldSummary | null = null;
    let seq = 0;
    try {
      catchUp(reviewId);
      summary = folder.fold(reviewId);
      if (summary.pending !== null) foldAgain(reviewId, summary.pending.ready);
      if (summary.accepted.length > 0 || summary.rejected.length > 0 || summary.refused.length > 0) counters.folds += 1;
      const entry = catchUp(reviewId);
      seq = log.currentSeq(reviewId);
      const wrote = writeIfMoved(reviewId, entry);
      lookFailed.delete(reviewId);
      return { wrote, seq, summary };
    } catch (error) {
      sayLookFailed(reviewId, messageOf(error));
      return { wrote: false, seq, summary };
    }
  }

  function watch(reviewId: string): void {
    if (asked(reviewId).wroteAt === null) look(reviewId);
  }

  function currentProjection(reviewId: string): CurrentProjection {
    const entry = catchUp(reviewId);
    return {
      projection: projectFold(reviewId, entry.fold, projectOptions(reviewId)),
      draft_count: itemsOf(entry.fold).filter((item) => isDraft(item)).length
    };
  }

  function currentItems(reviewId: string): readonly Item[] {
    return itemsOf(catchUp(reviewId).fold);
  }

  function passing<Answer>(reviewId: string, answer: (tick: Tick) => Answer): Answer {
    assertSafeReviewId(reviewId);
    if (!watched.has(reviewId)) entryFor(reviewId).passing = true;
    try {
      return answer(look(reviewId));
    } finally {
      if (watched.get(reviewId)?.passing === true) watched.delete(reviewId);
    }
  }

  function foldOnce(reviewId: string): Tick {
    return passing(reviewId, (tick) => tick);
  }

  function tick(): void {
    counters.ticks += 1;
    letGo();
    for (const reviewId of [...watched.keys()]) look(reviewId);
  }

  return {
    counters,
    start(reviewIds = []) {
      for (const reviewId of reviewIds) watch(reviewId);
      if (timer !== null) return;
      timer = setInterval(tick, intervalMs);
      timer.unref();
    },
    stop() {
      if (timer !== null) clearInterval(timer);
      timer = null;
    },
    watch,
    watching: () => [...watched.keys()],
    tick,
    tickReview(reviewId) {
      asked(reviewId);
      return look(reviewId);
    },
    currentProjection,
    currentItems,
    foldOnce,
    readOnce: (reviewId) => passing(reviewId, () => currentProjection(reviewId)),
    heldReplies: (reviewId) => folder.held(reviewId),
    awaitsAnswer(reviewId) {
      const waiting = new Map(currentItems(reviewId).filter(isUnansweredReady).map((item) => [item.id, item.rev]));
      return (item, rev) => rev !== null && waiting.get(item) === rev;
    }
  };
}
