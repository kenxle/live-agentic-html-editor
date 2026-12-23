/*
 * read-when: Changing which reviews the server holds, how it finds a new one, or the order in which a change is written.
 */

import fs from "node:fs";
import path from "node:path";
import type { WireEvent } from "../../contract/events.ts";
import { isSafeId } from "../../contract/safe-id.ts";
import type { SafeId } from "../../contract/safe-id.ts";
import type { EventLog } from "./event-log.ts";
import type { ReadyFile } from "./ready-file.ts";
import { worldOf, wrote } from "./review-files.ts";
import type { ReviewFiles } from "./review-files.ts";
import { keepDamaged, readReview, reviewFromLog } from "./review-reading.ts";
import { reviewOf } from "./review-record.ts";
import type { Review } from "./review-record.ts";
import { ensureReviewDir, eventsPath, FILES, metaPath, reviewDir, reviewsRoot, writeAtomic } from "./state-dir.ts";

export const RESCAN_INTERVAL_MS = 3000;
export const RESCAN_TRACKED_MAX = 64;

export interface Change {
  readonly review: Review;
  readonly events: readonly WireEvent[];
  readonly said: readonly string[];
}

export interface ReviewShelf {
  get(id: unknown): Review | null;
  list(): string[];
  all(): Iterable<Review>;
  ensureKnown(id: unknown): Review | null;
  load(id: string): Review | null;
  unread(id: SafeId): string | null;
  loading(count: number): Generator<undefined, void>;
  commit(change: Change): Review;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function otherName(id: string, onDisk: string): string | null {
  const name = path.basename(onDisk);
  return name === id ? null : name;
}

function sameOwnerAndOrigins(one: Review, other: Review): boolean {
  return (
    one.agent_session_id === other.agent_session_id &&
    one.origins.length === other.origins.length &&
    one.origins.every((origin, at) => origin === other.origins[at])
  );
}

function ownerOnly(folder: string): boolean {
  if (process.platform === "win32") return true;
  try {
    return (fs.statSync(folder).mode & 0o077) === 0;
  } catch {
    return false;
  }
}

export function createReviewShelf(options: {
  readonly dir: string;
  readonly log: EventLog;
  readonly ready: ReadyFile;
  readonly now: () => number;
}): ReviewShelf {
  const { dir, log, ready, now } = options;
  const held = new Map<string, Review>();
  const looked = new Map<string, number>();

  function loud(message: string): void {
    log.helperLog("STARTUP ERROR: " + message);
    console.error("[lahe] STARTUP ERROR: " + message);
  }

  function keep(review: Review): Review {
    const before = held.get(review.id);
    held.set(review.id, review);
    if (before === undefined) ready.now();
    else if (!sameOwnerAndOrigins(before, review)) ready.soon();
    return review;
  }

  function misnamed(id: SafeId): string | null {
    let onDisk: string;
    try {
      onDisk = fs.realpathSync.native(reviewDir(dir, id));
    } catch {
      return null;
    }
    const name = otherName(id, onDisk);
    return name === null ? null : "its folder on the disk is named " + JSON.stringify(name);
  }

  function writeMeta(id: SafeId, meta: object): void {
    ensureReviewDir(dir, id);
    writeAtomic(metaPath(dir, id), JSON.stringify(meta, null, 2) + "\n");
    wrote(dir, id);
  }

  function unreadableAtStart(id: string, why: string): null {
    loud(
      "review " + id + ": its " + FILES.meta + " could not be read just now (" + why + "). Nothing was changed, and it is read again when it is asked for"
    );
    return null;
  }

  function recover(id: SafeId, why: string): Review | null {
    loud("review " + id + ": " + why);
    let review: Review | null;
    try {
      review = reviewFromLog(id, log.read(id));
    } catch (error) {
      loud("review " + id + " could not be recovered (" + why + "): the log is unreadable (" + messageOf(error) + ")");
      return null;
    }
    if (review === null) {
      loud("review " + id + " could not be recovered (" + why + "): the log has no REVIEW_CREATED token, so its edits are unreachable");
      return null;
    }
    try {
      keepDamaged(dir, id);
      const { token, origins, agent_session_id, created_at, notes } = review;
      writeMeta(id, { id, token, origins, agent_session_id, created_at, ...(notes && { notes }) });
    } catch (error) {
      loud("review " + id + " was recovered from its log but its " + FILES.meta + " could not be rewritten (" + messageOf(error) + ")");
    }
    log.helperLog(
      "review " + id + " recovered from its log after " + why +
        ". Its pages, its source, --only and any retirement are not in the log. Run lahe review on its file to record them again"
    );
    return keep(review);
  }

  function take(id: SafeId, nowMs: number): Review | null {
    const found = readReview(dir, id, nowMs);
    switch (found.state) {
      case "read":
        return keep(found.review);
      case "unreadable":
        return unreadableAtStart(id, found.why);
      case "damaged":
        return recover(id, found.why);
      case "none":
        return null;
    }
  }

  function get(id: unknown): Review | null {
    return typeof id === "string" ? (held.get(id) ?? null) : null;
  }

  function learn(id: SafeId): Review | null {
    const refused = (why: string): null => {
      log.helperLog("not learning review " + JSON.stringify(id) + ": " + why);
      return null;
    };
    let folder: string;
    let meta: string;
    try {
      folder = reviewDir(dir, id);
      meta = metaPath(dir, id);
    } catch (error) {
      return refused(messageOf(error));
    }
    if (!fs.existsSync(meta)) return null;
    if (!ownerOnly(folder)) return refused("its folder is not owner-only");
    const other = misnamed(id);
    if (other !== null) return refused(other);
    const found = readReview(dir, id, now());
    if (found.state === "none") return null;
    if (found.state !== "read") return refused(found.why);
    log.helperLog("review " + id + " learned from disk without a restart");
    return keep(found.review);
  }

  function ensureKnown(id: unknown): Review | null {
    const known = get(id);
    if (known !== null || !isSafeId(id)) return known;
    const at = now();
    const last = looked.get(id);
    if (last !== undefined && at - last < RESCAN_INTERVAL_MS) return null;
    if (looked.size >= RESCAN_TRACKED_MAX) {
      const oldest = looked.keys().next();
      if (oldest.done !== true) looked.delete(oldest.value);
    }
    looked.set(id, at);
    return learn(id);
  }

  function load(id: string): Review | null {
    const known = get(id);
    if (known !== null || !isSafeId(id)) return known;
    const other = misnamed(id);
    if (other === null) return take(id, Number.POSITIVE_INFINITY);
    log.helperLog("not loading review " + JSON.stringify(id) + ": " + other);
    return null;
  }

  function holdsWholeLine(id: SafeId): boolean {
    return fs.readFileSync(eventsPath(dir, id)).includes("\n");
  }

  function unread(id: SafeId): string | null {
    const other = misnamed(id);
    if (other !== null) return other;
    const found = readReview(dir, id, Number.POSITIVE_INFINITY);
    if (found.state === "read" || found.state === "none") return null;
    if (found.state === "unreadable") return found.why;
    try {
      return fs.existsSync(metaPath(dir, id)) || holdsWholeLine(id) ? found.why : null;
    } catch (error) {
      return messageOf(error);
    }
  }

  function loadEntry(entry: fs.Dirent, files: ReviewFiles): void {
    if (!entry.isDirectory()) return;
    const id = entry.name;
    if (!isSafeId(id)) {
      log.helperLog("ignoring a review directory whose name is not a safe id: " + JSON.stringify(id));
      return;
    }
    const meta = files.held(id);
    if (meta !== null && meta.token !== "") keep(reviewOf(id, meta));
    else take(id, now());
  }

  function* loading(count: number): Generator<undefined, void> {
    const root = reviewsRoot(dir);
    if (!fs.existsSync(root)) return;
    const files = worldOf(dir);
    yield* files.filling(count);
    const entries = fs.readdirSync(root, { withFileTypes: true });
    for (const [at, entry] of entries.entries()) {
      loadEntry(entry, files);
      if ((at + 1) % count === 0) yield;
    }
  }

  function commit({ review, events, said }: Change): Review {
    if (events.length > 0) log.append(review.id, events);
    const next = Object.freeze(review);
    if (held.get(review.id) !== next) writeMeta(next.id, next);
    keep(next);
    for (const line of said) log.helperLog(line);
    return next;
  }

  return {
    get,
    list: () => [...held.keys()].sort(),
    all: () => held.values(),
    ensureKnown,
    load,
    unread,
    loading,
    commit
  };
}
