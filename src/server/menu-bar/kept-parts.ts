/*
 * read-when: Changing when the menu bar looks at a review again, or how long it takes to know everything after a start.
 */

import fs from "node:fs";
import path from "node:path";
import type { PlacedReview, SummaryPart, Unread } from "../library/listed-parts.ts";
import { whyOf } from "../store/found-file.ts";
import { eventsPath, FILES, reviewsRoot } from "../store/state-dir.ts";
import type { UnreadReplies } from "./unread.ts";

export const FULL_PASS_BEATS = 40;

const ORDER_CHUNK = 500;
const SETTLE_MS = 2000;
const NONE: Unread = { count: 0, questions: 0, newest_at: null };

export type ReadPart = PlacedReview & {
  readonly notRead?: boolean | undefined;
  readonly partial?: boolean | undefined;
};

export interface PartReader {
  reviewIds(): readonly string[] | null;
  reviewPart(reviewId: string, options: { readonly since: number }): ReadPart;
}

export interface KeptParts {
  touched(reviewId: string): void;
  beat(sinceMs: number): void;
  work(until: () => boolean): boolean;
  left(): number;
  behind(): boolean;
  all(): Iterable<SummaryPart>;
  ready(): Iterable<string>;
  changedSessions(): ReadonlySet<string>;
  rebuilt(): readonly string[];
}

export interface KeptPartsOptions {
  readonly dir: string;
  readonly reader: PartReader;
  readonly unread: UnreadReplies;
  readonly log: (line: string) => void;
  readonly forgotten: (reviewId: string) => void;
}

interface Held {
  readonly stateKey: string | null;
  readonly docKey: string;
  readonly part: SummaryPart;
}

interface Ordering {
  readonly ids: readonly string[];
  readonly timed: { readonly id: string; readonly mtimeMs: number }[];
}

function statOrNone(file: string | null): fs.Stats | undefined {
  if (file === null || file === "") return undefined;
  try {
    return fs.statSync(file, { throwIfNoEntry: false });
  } catch {
    return undefined;
  }
}

function keyOf(stat: fs.Stats | undefined): string {
  return stat === undefined ? "-" : String(stat.size) + ":" + String(stat.mtimeMs) + ":" + String(stat.ino);
}

function docOf(part: SummaryPart): string | null {
  return part.site?.moved === true && part.site.file !== null ? part.site.file : part.info.docPath;
}

function folderKey(folder: string): string | null {
  const stat = fs.lstatSync(folder, { throwIfNoEntry: false });
  if (!stat?.isDirectory() || Date.now() - stat.mtimeMs <= SETTLE_MS) return null;
  return keyOf(stat);
}

function take(queue: Set<string>): string | undefined {
  const next = queue.values().next();
  if (next.done === true) return undefined;
  queue.delete(next.value);
  return next.value;
}

export function createKeptParts(options: KeptPartsOptions): KeptParts {
  const { dir, reader, unread, log } = options;
  const root = reviewsRoot(dir);
  const cache = new Map<string, Held>();
  const paths = new Map<string, readonly [string, string, string]>();
  const touched = new Set<string>();
  const checks = new Set<string>();
  const unlooked = new Set<string>();
  const waiting = new Set<string>();
  const ready = new Set<string>();
  const notRead = new Set<string>();
  const partial = new Set<string>();
  const changed = new Set<string>();
  let ids: string[] = [];
  let known = new Set<string>();
  let rootKey: string | null = null;
  let listed = false;
  let listFailed = false;
  let ordering: Ordering | null = null;
  let current: Generator<undefined, void> | null = null;
  let rebuilt: string[] = [];
  let since = 0;
  let turn = 0;

  function filesOf(reviewId: string): readonly [string, string, string] {
    let held = paths.get(reviewId);
    if (held === undefined) {
      const events = eventsPath(dir, reviewId);
      const folder = path.dirname(events);
      held = [events, path.join(folder, FILES.review), path.join(folder, FILES.meta)];
      paths.set(reviewId, held);
    }
    return held;
  }

  function forget(reviewId: string): void {
    const held = cache.get(reviewId);
    if (held !== undefined) changed.add(held.part.info.sessionId);
    cache.delete(reviewId);
    paths.delete(reviewId);
    waiting.delete(reviewId);
    ready.delete(reviewId);
    unread.forget(reviewId);
    options.forgotten(reviewId);
  }

  function keep(reviewId: string, held: Held): void {
    const before = cache.get(reviewId);
    if (before !== undefined) changed.add(before.part.info.sessionId);
    changed.add(held.part.info.sessionId);
    cache.set(reviewId, held);
    rebuilt.push(reviewId);
    if (held.part.unread.count > 0) waiting.add(reviewId);
    else waiting.delete(reviewId);
    if (held.part.info.summary.ready > 0 && !held.part.info.summary.ended) ready.add(reviewId);
    else ready.delete(reviewId);
  }

  function* look(reviewId: string): Generator<undefined, void> {
    const before = cache.get(reviewId);
    try {
      const [events, review, meta] = filesOf(reviewId);
      const log = statOrNone(events);
      const stateKey = [keyOf(log), keyOf(statOrNone(review)), keyOf(statOrNone(meta)), String(since)].join("|");
      if (before?.stateKey === stateKey && (before.part.unread.count === 0 || before.docKey === keyOf(statOrNone(docOf(before.part))))) {
        notRead.delete(reviewId);
        return;
      }
      const read = reader.reviewPart(reviewId, { since: Infinity });
      if (read.notRead === true) throw new Error("one of its files could not be read just now");
      const older = log !== undefined && log.mtimeMs < since;
      const counted = older ? NONE : yield* unread.counting(reviewId, since);
      if (!known.has(reviewId)) {
        forget(reviewId);
        return;
      }
      const part: SummaryPart = { ...read, unread: counted };
      keep(reviewId, { stateKey: read.partial === true ? null : stateKey, docKey: keyOf(statOrNone(docOf(part))), part });
      notRead.delete(reviewId);
      if (read.partial === true) partial.add(reviewId);
      else partial.delete(reviewId);
    } catch (error) {
      if (before === undefined || !known.has(reviewId)) forget(reviewId);
      if (!known.has(reviewId)) return;
      if (!notRead.has(reviewId)) {
        const kept = before === undefined ? "left out" : "kept";
        log("summary: " + kept + " review " + reviewId + ", which could not be read: " + whyOf(error));
      }
      notRead.add(reviewId);
    }
  }

  function start(reviewId: string): void {
    touched.delete(reviewId);
    checks.delete(reviewId);
    unlooked.delete(reviewId);
    if (!known.has(reviewId)) {
      known.add(reviewId);
      ids.push(reviewId);
    }
    current = look(reviewId);
    advance();
  }

  function advance(): void {
    if (current?.next().done === true) current = null;
  }

  function order(next: Ordering): void {
    for (const id of next.ids.slice(next.timed.length, next.timed.length + ORDER_CHUNK)) {
      next.timed.push({ id, mtimeMs: statOrNone(path.join(root, id, FILES.events))?.mtimeMs ?? 0 });
    }
    if (next.timed.length < next.ids.length) return;
    next.timed.sort((a, b) => b.mtimeMs - a.mtimeMs || (a.id < b.id ? 1 : -1));
    for (const { id } of next.timed) if (known.has(id) && !cache.has(id) && !notRead.has(id) && !touched.has(id)) unlooked.add(id);
    ordering = null;
  }

  const busy = (): boolean =>
    current !== null || ordering !== null || touched.size > 0 || checks.size > 0 || unlooked.size > 0;

  function step(): void {
    if (current !== null) advance();
    else if (ordering !== null) order(ordering);
    else {
      const next = take(touched) ?? take(checks) ?? take(unlooked);
      if (next !== undefined) start(next);
    }
  }

  function list(): readonly string[] | null {
    const key = folderKey(root);
    if (listed && !listFailed && key !== null && key === rootKey) return null;
    let found: readonly string[] | null;
    try {
      found = reader.reviewIds();
    } catch (error) {
      if (!listed) throw error;
      found = null;
    }
    if (found === null) {
      if (!listed) throw new Error("the reviews folder could not be listed");
      listFailed = true;
      return null;
    }
    listFailed = false;
    rootKey = key;
    return found;
  }

  function drop(reviewId: string): void {
    if (cache.has(reviewId)) forget(reviewId);
    for (const queue of [touched, checks, unlooked, notRead, partial]) queue.delete(reviewId);
  }

  return {
    touched(reviewId) {
      unlooked.delete(reviewId);
      touched.add(reviewId);
    },
    beat(sinceMs) {
      const found = list();
      since = sinceMs;
      const slot = turn;
      turn = (turn + 1) % FULL_PASS_BEATS;
      if (!listed) {
        listed = true;
        ids = [...(found ?? [])];
        known = new Set(ids);
        touched.clear();
        ordering = { ids: [...ids], timed: [] };
        return;
      }
      if (found !== null) {
        const now = new Set(found);
        for (const id of found) if (!known.has(id)) touched.add(id);
        for (const id of ids) if (!now.has(id)) drop(id);
        ids = [...found];
        known = now;
      }
      const size = Math.ceil(ids.length / FULL_PASS_BEATS);
      for (const id of [...ids.slice(slot * size, (slot + 1) * size), ...waiting, ...notRead, ...partial]) {
        if (cache.has(id) || notRead.has(id)) checks.add(id);
      }
    },
    work(until) {
      while (busy()) {
        step();
        if (until()) break;
      }
      return busy();
    },
    left: () => (ordering?.ids.length ?? 0) + unlooked.size + touched.size + (current === null ? 0 : 1),
    behind: () => listFailed || notRead.size > 0,
    *all() {
      for (const id of ids) {
        const held = cache.get(id);
        if (held !== undefined) yield held.part;
      }
    },
    ready: () => ready,
    changedSessions() {
      const out = new Set(changed);
      changed.clear();
      return out;
    },
    rebuilt() {
      const out = rebuilt;
      rebuilt = [];
      return out;
    }
  };
}
