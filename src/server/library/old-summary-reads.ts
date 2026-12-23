/*
 * read-when: Removing what only the old menu bar summary still asks of the Library's reader, after SV6c.
 */

import fs from "node:fs";
import { isJsonObject } from "../../contract/json-object.ts";
import type { LoggedEvent } from "../../contract/events.ts";
import { REPLY_STATUS } from "../../contract/record.ts";
import { isUnreadReply } from "../../domain/reply-unread.ts";
import { continuesFold, createFold, foldEvents, itemsOf } from "../store/review-fold.ts";
import type { ReviewFold } from "../store/review-fold.ts";
import { eventsPath } from "../store/state-dir.ts";
import type { Unread } from "./listed-parts.ts";

export const MENU_TITLE_MAX = 120;
export const MENU_PATH_HINT_MAX = 200;

const MENU_UNSAFE_CHARS = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/gu;
const NEWLINE = 0x0a;

export function menuText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const clean = value.replace(MENU_UNSAFE_CHARS, " ").replace(/\s+/g, " ").trim();
  if (clean === "") return null;
  const characters = Array.from(clean);
  return characters.length > max ? characters.slice(0, max).join("").trim() : clean;
}

interface Kept {
  readonly ino: number;
  readonly fold: ReviewFold;
  size: number;
  mtimeMs: number;
  consumed: number;
}

export type UnreadOf = (reviewId: string, sinceMs: number | undefined) => Unread;

function isEvent(value: unknown): value is LoggedEvent {
  return isJsonObject(value);
}

function eventsIn(text: string): LoggedEvent[] {
  const events: LoggedEvent[] = [];
  for (const line of text.split("\n")) {
    if (line.trim() === "") continue;
    try {
      const event: unknown = JSON.parse(line);
      if (isEvent(event)) events.push(event);
    } catch {
      continue;
    }
  }
  return events;
}

export function createUnreadFolds(dir: string): UnreadOf {
  const folds = new Map<string, Kept>();

  function range(file: string, from: number, to: number): Buffer {
    const bytes = Buffer.alloc(to - from);
    const fd = fs.openSync(file, "r");
    try {
      fs.readSync(fd, bytes, 0, bytes.length, from);
    } finally {
      fs.closeSync(fd);
    }
    return bytes;
  }

  function foldOf(file: string, stat: fs.Stats): ReviewFold {
    const kept = folds.get(file);
    if (kept !== undefined && kept.ino === stat.ino && kept.size === stat.size && kept.mtimeMs === stat.mtimeMs) return kept.fold;
    if (kept !== undefined && kept.ino === stat.ino && stat.size >= kept.consumed) {
      const tail = range(file, kept.consumed, stat.size);
      const cut = tail.lastIndexOf(NEWLINE) + 1;
      const events = eventsIn(tail.subarray(0, cut).toString("utf8"));
      if (continuesFold(kept.fold, events)) {
        foldEvents(kept.fold, events);
        kept.consumed += cut;
        kept.size = stat.size;
        kept.mtimeMs = stat.mtimeMs;
        return kept.fold;
      }
    }
    const whole = fs.readFileSync(file);
    const end = whole.lastIndexOf(NEWLINE) + 1;
    const fold = foldEvents(createFold(), eventsIn(whole.subarray(0, end).toString("utf8")));
    folds.set(file, { ino: stat.ino, size: stat.size, mtimeMs: stat.mtimeMs, consumed: end, fold });
    return fold;
  }

  return (reviewId, sinceMs) => {
    const out = { count: 0, questions: 0, newest_at: null };
    const cutoff = typeof sinceMs === "number" ? sinceMs : null;
    const file = eventsPath(dir, reviewId);
    let stat: fs.Stats;
    try {
      stat = fs.statSync(file);
    } catch {
      return out;
    }
    if (cutoff !== null && stat.mtimeMs < cutoff) return out;
    let items;
    try {
      items = itemsOf(foldOf(file, stat));
    } catch (error) {
      folds.delete(file);
      throw error;
    }
    let count = 0;
    let questions = 0;
    let newestMs: number | null = null;
    for (const item of items) {
      if (!isUnreadReply(item)) continue;
      const at = item.reply?.at;
      const atMs = typeof at === "string" ? Date.parse(at) : Number.NaN;
      if (cutoff !== null && (Number.isNaN(atMs) || atMs < cutoff)) continue;
      count += 1;
      if (item.reply?.status === REPLY_STATUS.QUESTION) questions += 1;
      if (!Number.isNaN(atMs) && (newestMs === null || atMs > newestMs)) newestMs = atMs;
    }
    return { count, questions, newest_at: newestMs === null ? null : new Date(newestMs).toISOString() };
  };
}
