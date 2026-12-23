/*
 * read-when: Changing what the Library keeps between two asks, or when a row is out of date or costs too much to look at.
 */

import fs from "node:fs";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { isSafeId } from "../../contract/safe-id.ts";
import { isMissing } from "../store/found-file.ts";
import { isHeld, metaOnDisk, worldOf } from "../store/review-files.ts";
import type { ReviewMeta } from "../store/review-files.ts";
import { FILES, reviewsRoot } from "../store/state-dir.ts";
import type { PlacedReview, ReviewFacts } from "./listed-parts.ts";
import type { OldServers, OldServersSeen } from "./old-servers.ts";
import { placeReview } from "./placing.ts";
import type { ReviewReader } from "./review-facts.ts";
import type { SessionFacts, SessionsSeen } from "./sessions-seen.ts";
import type { LibrarySites } from "./sites.ts";
import { createSiteChanges, under } from "./site-changes.ts";

export const NEAR_REVIEWS = 200;
export const TURN_REVIEWS = 200;
export const TURN_MS = 20;

const TURN_PLACED = 20;

function nextTurn(): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}

export interface PlacedReviews {
  touched(id: string): void;
  ids(): readonly string[] | null;
  listFailed(): boolean;
  metaOf(id: string): ReviewMeta | null;
  now(id: string): PlacedReview;
  certain(id: string): boolean;
  filesRead(id: string): boolean;
  look(near: Iterable<string>): AsyncGenerator<undefined, ReadonlyMap<string, PlacedReview>>;
}

export interface PlacedReviewsOptions {
  readonly dir: string;
  readonly reader: ReviewReader;
  readonly sessions: SessionsSeen;
  readonly servers: OldServersSeen;
  readonly sites: LibrarySites;
  readonly clock?: (() => number) | undefined;
}

interface Entry {
  placed: PlacedReview;
  meta: ReviewMeta | null;
  certain: boolean;
  filesRead: boolean;
  readonly keys: string;
  readonly metaKey: string;
  readonly document: DocumentNow;
  readonly session: SessionFacts["state"];
  readonly servers: OldServers;
}

interface DocumentNow {
  readonly key: string | null;
  readonly paths: readonly string[];
}

function documentNow(placed: PlacedReview, meta: ReviewMeta | null): DocumentNow {
  const { sourcePath, servedPath, docPath } = placed.info;
  const files = [sourcePath, servedPath].filter((file) => file !== null);
  const paths = [docPath, ...files, placed.site?.root, placed.site?.file].filter((file) => typeof file === "string");
  const first = meta?.source_path;
  const followed = typeof first === "string" && first !== "" && first !== sourcePath;
  let key: string | null = files.length === 0 || followed ? null : "";
  for (const file of files) {
    const stat = statOrNull(file);
    let real: string | null = null;
    if (stat?.isFile() === true) {
      try {
        real = fs.realpathSync.native(file);
      } catch {
        real = null;
      }
    }
    if (real !== null) paths.push(real);
    key = key === null || stat === null || real === null ? null : key + String(stat.mtimeMs) + ":" + String(stat.size) + ":" + String(stat.ino) + ":" + real + "|";
  }
  return { key, paths: [...new Set(paths.map((file) => path.resolve(file)))] };
}

function withWorkOf(before: ReviewFacts, now: ReviewFacts): ReviewFacts {
  return { ...now, summary: before.summary, lastMs: before.lastMs, countsAsOfMs: before.countsAsOfMs };
}

function saysEverything(entry: Entry): boolean {
  return entry.document.key !== null && (entry.placed.openable === "yes" || entry.placed.kind !== "static");
}

export function createPlacedReviews(options: PlacedReviewsOptions): PlacedReviews {
  const { dir, reader, sessions, servers, sites } = options;
  const clock = options.clock ?? (() => performance.now());
  const entries = new Map<string, Entry>();
  const written = new Set<string>();
  const changes = createSiteChanges(sites);
  let listed: readonly string[] | null = null;
  let listFailed = false;
  let turnFrom = 0;

  function folders(): readonly string[] | null {
    let found: fs.Dirent[];
    try {
      found = fs.readdirSync(reviewsRoot(dir), { withFileTypes: true });
    } catch (error) {
      if (!isMissing(error)) {
        listFailed = true;
        return listed;
      }
      found = [];
    }
    listFailed = false;
    listed = found
      .filter((entry) => entry.isDirectory() && isSafeId(entry.name))
      .map((entry) => entry.name)
      .sort();
    return listed;
  }

  function ids(): readonly string[] | null {
    if (!isHeld(dir)) return folders();
    const world = worldOf(dir);
    listed = world.ids();
    listFailed = world.listFailed();
    return listed;
  }

  function metaKeyOf(id: string): string {
    if (isHeld(dir)) return "";
    const stat = statOrNull(path.join(reviewsRoot(dir), id, FILES.meta));
    return stat === null ? "-" : String(stat.mtimeMs) + ":" + String(stat.size) + ":" + String(stat.ino);
  }

  function heldMeta(id: string): ReviewMeta | null {
    return isHeld(dir) ? worldOf(dir).held(id) : null;
  }

  function* place(id: string, meta: ReviewMeta | null, fresh: boolean): Generator<undefined, PlacedReview> {
    written.delete(id);
    changes.note();
    const keys = reader.keyOf(id);
    const metaKey = metaKeyOf(id);
    const read = yield* reader.reading(id, meta);
    const before = entries.get(id);
    if (!read.certain && !read.metaRead && before !== undefined) {
      before.certain = false;
      before.filesRead = false;
      return before.placed;
    }
    const facts = read.certain || before === undefined ? read.facts : withWorkOf(before.placed.info, read.facts);
    const { sessionId } = facts;
    if (fresh) sessions.again(sessionId);
    const session = sessions.factsOf(sessionId).state;
    const found = servers.of(sessionId);
    const placed = placeReview(facts, { session, servers: found }, sites);
    const certain = read.certain && servers.certain(sessionId);
    const kept = before !== undefined && isDeepStrictEqual(before.placed, placed) ? before.placed : placed;
    entries.set(id, {
      placed: kept,
      meta,
      certain,
      filesRead: read.certain,
      keys,
      metaKey,
      document: documentNow(kept, meta),
      session,
      servers: found
    });
    return kept;
  }

  function now(id: string): PlacedReview {
    if (isHeld(dir)) worldOf(dir).mark(id);
    const meta = isHeld(dir) ? worldOf(dir).of(id) : null;
    const steps = place(id, meta, true);
    let step = steps.next();
    while (step.done !== true) step = steps.next();
    return step.value;
  }

  function toLook(ids: readonly string[], near: Iterable<string>): ReadonlySet<string> {
    const looked = new Set<string>();
    for (const id of near) {
      if (looked.size >= NEAR_REVIEWS) break;
      looked.add(id);
    }
    const others = ids.filter((id) => !looked.has(id));
    for (let i = 0; i < Math.min(TURN_REVIEWS, others.length); i += 1) {
      const id = others[turnFrom % others.length];
      turnFrom = (turnFrom + 1) % others.length;
      if (id !== undefined) looked.add(id);
    }
    return looked;
  }

  function outOfDate(id: string, entry: Entry, meta: ReviewMeta | null, roots: readonly string[], looked: boolean): boolean {
    if (!entry.certain || written.has(id)) return true;
    if (meta !== entry.meta && !isDeepStrictEqual(meta, entry.meta)) return true;
    if (metaKeyOf(id) !== entry.metaKey) return true;
    const { sessionId } = entry.placed.info;
    if (sessions.factsOf(sessionId).state !== entry.session || servers.of(sessionId) !== entry.servers) return true;
    if (entry.document.paths.some((file) => under(file, roots))) return true;
    if (!looked) return false;
    if (!saysEverything(entry) || reader.keyOf(id) !== entry.keys) return true;
    return documentNow(entry.placed, entry.meta).key !== entry.document.key;
  }

  async function* look(near: Iterable<string>): AsyncGenerator<undefined, ReadonlyMap<string, PlacedReview>> {
    let turnAt = clock();
    let placedThisTurn = 0;
    const over = (): boolean => clock() - turnAt >= TURN_MS || placedThisTurn >= TURN_PLACED;
    const turn = (): Promise<void> => {
      placedThisTurn = 0;
      return nextTurn().then(() => {
        turnAt = clock();
      });
    };
    const found = ids();
    if (found === null) throw new Error("the reviews folder could not be listed");
    sessions.look([...entries.values()].map((entry) => entry.placed.info.sessionId));
    changes.note();
    const { roots, portMoved } = changes.take();
    const looked = toLook(found, near);
    const out = new Map<string, PlacedReview>();
    for (const id of found) {
      const entry = entries.get(id);
      const meta = heldMeta(id);
      if (entry !== undefined && !(portMoved && entry.placed.site !== null) && !outOfDate(id, entry, meta, roots, looked.has(id))) {
        entry.meta = meta;
        out.set(id, entry.placed);
      } else {
        const steps = place(id, meta, false);
        let step = steps.next();
        while (step.done !== true) {
          if (over()) {
            yield;
            await turn();
          }
          step = steps.next();
        }
        out.set(id, step.value);
        placedThisTurn += 1;
      }
      if (!over()) continue;
      yield;
      await turn();
    }
    for (const id of entries.keys()) if (!out.has(id)) entries.delete(id);
    return out;
  }

  return {
    touched: (id) => {
      written.add(id);
    },
    ids,
    listFailed: () => listFailed,
    metaOf: (id) => (isHeld(dir) ? worldOf(dir).held(id) : metaOnDisk(dir, id)),
    now,
    certain: (id) => entries.get(id)?.certain ?? false,
    filesRead: (id) => entries.get(id)?.filesRead ?? false,
    look
  };
}

function statOrNull(file: string): fs.Stats | null {
  try {
    return fs.statSync(file);
  } catch {
    return null;
  }
}
