/*
 * read-when: Changing how the menu bar counts one review's unread replies, or when a count is wrong for one document.
 */

import fs from "node:fs";
import { parseEventLine } from "../../contract/events.ts";
import type { LoggedEvent } from "../../contract/events.ts";
import { REPLY_STATUS } from "../../contract/replies.ts";
import { isUnreadReply } from "../../domain/reply-unread.ts";
import type { Unread } from "../library/listed-parts.ts";
import { continuesFold, createFold, foldEvents, itemsOf } from "../store/review-fold.ts";
import type { ReviewFold } from "../store/review-fold.ts";
import { eventsPath } from "../store/state-dir.ts";

export const LOG_PIECE_BYTES: number = 256 * 1024;
export const FOLD_KEPT_MS: number = 60 * 60 * 1000;

export interface UnreadReplies {
  counting(reviewId: string, sinceMs: number): Generator<undefined, Unread>;
  forget(reviewId: string): void;
}

interface Folded {
  readonly ino: number;
  fold: ReviewFold;
  consumed: number;
  grownMs: number;
  whole: boolean;
}

interface Counted {
  readonly ino: number;
  readonly size: number;
  readonly mtimeMs: number;
  readonly sinceMs: number;
  readonly unread: Unread;
}

const NONE: Unread = { count: 0, questions: 0, newest_at: null };
const NEWLINE = 0x0a;
const SWEEP_EVERY_MS = 60_000;

function readPiece(file: string, ino: number, from: number, end: number): Buffer | "replaced" | null {
  const fd = fs.openSync(file, "r");
  try {
    if (fs.fstatSync(fd).ino !== ino) return "replaced";
    for (let length = LOG_PIECE_BYTES; ; length *= 2) {
      const bytes = Buffer.alloc(Math.min(length, end - from));
      const got = bytes.subarray(0, fs.readSync(fd, bytes, 0, bytes.length, from));
      const cut = got.lastIndexOf(NEWLINE) + 1;
      if (cut > 0) return got.subarray(0, cut);
      if (got.length < length || from + got.length >= end) return null;
    }
  } finally {
    fs.closeSync(fd);
  }
}

function eventsIn(piece: Buffer): LoggedEvent[] {
  return piece
    .toString("utf8")
    .split("\n")
    .flatMap((line) => {
      const parsed = parseEventLine(line);
      return parsed.ok ? [parsed.event] : [];
    });
}

function* foldUpTo(kept: Folded, file: string, end: number): Generator<undefined, "read" | "replaced"> {
  while (kept.consumed < end) {
    const piece = readPiece(file, kept.ino, kept.consumed, end);
    if (piece === "replaced") return "replaced";
    if (piece === null) break;
    const events = eventsIn(piece);
    if (kept.whole && !continuesFold(kept.fold, events)) {
      kept.fold = createFold();
      kept.consumed = 0;
      kept.whole = false;
      continue;
    }
    foldEvents(kept.fold, events);
    kept.consumed += piece.length;
    if (kept.consumed < end) yield;
  }
  kept.whole = true;
  return "read";
}

function tally(fold: ReviewFold, sinceMs: number): Unread {
  let count = 0;
  let questions = 0;
  let newestMs: number | null = null;
  for (const item of itemsOf(fold)) {
    if (!isUnreadReply(item)) continue;
    const at = item.reply?.at;
    const atMs = typeof at === "string" ? Date.parse(at) : NaN;
    if (Number.isNaN(atMs) || atMs < sinceMs) continue;
    count += 1;
    if (item.reply?.status === REPLY_STATUS.QUESTION) questions += 1;
    if (newestMs === null || atMs > newestMs) newestMs = atMs;
  }
  return { count, questions, newest_at: newestMs === null ? null : new Date(newestMs).toISOString() };
}

export function createUnreadReplies(options: { readonly dir: string; readonly now: () => number }): UnreadReplies {
  const folds = new Map<string, Folded>();
  const counts = new Map<string, Counted>();
  let sweptMs = -Infinity;

  function forget(reviewId: string): void {
    folds.delete(reviewId);
    counts.delete(reviewId);
  }

  function dropIdle(): void {
    const nowMs = options.now();
    if (nowMs - sweptMs < SWEEP_EVERY_MS && nowMs >= sweptMs) return;
    sweptMs = nowMs;
    for (const [id, kept] of folds) {
      if (nowMs - kept.grownMs > FOLD_KEPT_MS) folds.delete(id);
    }
  }

  function foldFor(reviewId: string, stat: fs.Stats): Folded {
    const held = folds.get(reviewId);
    const kept =
      held !== undefined && held.ino === stat.ino && held.consumed <= stat.size
        ? held
        : { ino: stat.ino, fold: createFold(), consumed: 0, grownMs: stat.mtimeMs, whole: false };
    kept.grownMs = stat.mtimeMs;
    folds.set(reviewId, kept);
    return kept;
  }

  function* counting(reviewId: string, sinceMs: number): Generator<undefined, Unread> {
    dropIdle();
    for (;;) {
      const file = eventsPath(options.dir, reviewId);
      const stat = fs.statSync(file, { throwIfNoEntry: false });
      if (stat === undefined || stat.mtimeMs < sinceMs) {
        forget(reviewId);
        return NONE;
      }
      const held = counts.get(reviewId);
      if (held?.ino === stat.ino && held.size === stat.size && held.mtimeMs === stat.mtimeMs && held.sinceMs === sinceMs) {
        return held.unread;
      }
      const kept = foldFor(reviewId, stat);
      if ((yield* foldUpTo(kept, file, stat.size)) === "replaced") {
        folds.delete(reviewId);
        continue;
      }
      const unread = tally(kept.fold, sinceMs);
      counts.set(reviewId, { ino: stat.ino, size: stat.size, mtimeMs: stat.mtimeMs, sinceMs, unread });
      return unread;
    }
  }

  return { counting, forget };
}
