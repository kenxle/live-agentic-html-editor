/*
 * read-when: Changing what the Library keeps between two asks, or when a row is out of date or costs too much to look at.
 */

import fs from "node:fs";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { isHeld, metaOnDisk, worldOf } from "../store/review-files.ts";
import type { ReviewFiles, ReviewMeta } from "../store/review-files.ts";
import type { PlacedReview } from "./listed-parts.ts";
import type { OldServers, OldServersSeen } from "./old-servers.ts";
import { placeReview } from "./placing.ts";
import type { ReviewReader } from "./review-facts.ts";
import type { SessionFacts, SessionsSeen } from "./sessions-seen.ts";
import type { LibrarySites } from "./sites.ts";
import { createSiteChanges, under } from "./site-changes.ts";

export const NEAR_REVIEWS = 200;
export const TURN_REVIEWS = 200;
export const TURN_MS = 20;

const FILL_REVIEWS = 50;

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
  held(id: string): PlacedReview | null;
  certain(id: string): boolean;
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
  readonly keys: string;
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

function saysEverything(entry: Entry): boolean {
  return entry.document.key !== null && (entry.placed.openable === "yes" || entry.placed.kind !== "static");
}

export function createPlacedReviews(options: PlacedReviewsOptions): PlacedReviews {
  const { dir, reader, sessions, servers, sites } = options;
  const clock = options.clock ?? (() => performance.now());
  const entries = new Map<string, Entry>();
  const written = new Set<string>();
  const changes = createSiteChanges(sites);
  let world: ReviewFiles | null = null;
  let turnFrom = 0;

  function files(): ReviewFiles {
    world = worldOf(dir);
    return world;
  }

  function* place(id: string, meta: ReviewMeta | null): Generator<undefined, PlacedReview> {
    written.delete(id);
    changes.note();
    const keys = reader.keyOf(id);
    const read = yield* reader.reading(id, meta);
    const sessionId = read.facts.sessionId;
    const session = sessions.factsOf(sessionId).state;
    const found = servers.of(sessionId);
    const placed = placeReview(read.facts, { session, servers: found }, sites);
    const certain = read.certain && servers.certain(sessionId);
    const before = entries.get(id);
    if (!certain && before !== undefined) {
      before.certain = false;
      return before.placed;
    }
    const kept = before !== undefined && isDeepStrictEqual(before.placed, placed) ? before.placed : placed;
    entries.set(id, { placed: kept, meta, certain, keys, document: documentNow(kept, meta), session, servers: found });
    return kept;
  }

  function now(id: string): PlacedReview {
    const meta = isHeld(dir) ? worldOf(dir).of(id) : metaOnDisk(dir, id);
    const steps = place(id, meta);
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
    const { sessionId } = entry.placed.info;
    if (sessions.factsOf(sessionId).state !== entry.session || servers.of(sessionId) !== entry.servers) return true;
    if (entry.document.paths.some((file) => under(file, roots))) return true;
    if (!looked) return false;
    if (!saysEverything(entry) || reader.keyOf(id) !== entry.keys) return true;
    return documentNow(entry.placed, entry.meta).key !== entry.document.key;
  }

  async function* look(near: Iterable<string>): AsyncGenerator<undefined, ReadonlyMap<string, PlacedReview>> {
    let turnAt = clock();
    const over = (): boolean => clock() - turnAt >= TURN_MS;
    const current = files();
    if (!isHeld(dir)) {
      const filling = current.filling(FILL_REVIEWS);
      while (filling.next().done !== true) {
        if (!over()) continue;
        yield;
        await nextTurn();
        turnAt = clock();
      }
    }
    const ids = current.ids();
    if (ids === null) throw new Error("the reviews folder could not be listed");
    sessions.look([...entries.values()].map((entry) => entry.placed.info.sessionId));
    changes.note();
    const { roots, portMoved } = changes.take();
    const looked = toLook(ids, near);
    const out = new Map<string, PlacedReview>();
    for (const id of ids) {
      const entry = entries.get(id);
      const meta = current.held(id);
      if (entry !== undefined && !(portMoved && entry.placed.site !== null) && !outOfDate(id, entry, meta, roots, looked.has(id))) {
        entry.meta = meta;
        out.set(id, entry.placed);
      } else {
        const steps = place(id, meta);
        let step = steps.next();
        while (step.done !== true) {
          yield;
          await nextTurn();
          turnAt = clock();
          step = steps.next();
        }
        out.set(id, step.value);
      }
      if (!over()) continue;
      yield;
      await nextTurn();
      turnAt = clock();
    }
    for (const id of entries.keys()) if (!out.has(id)) entries.delete(id);
    return out;
  }

  return {
    touched: (id) => {
      written.add(id);
    },
    ids: () => files().ids(),
    listFailed: () => (world ?? files()).listFailed(),
    metaOf: (id) => (world ?? files()).held(id),
    now,
    held: (id) => entries.get(id)?.placed ?? null,
    certain: (id) => entries.get(id)?.certain ?? false,
    look
  };
}

export function statOrNull(file: string): fs.Stats | null {
  try {
    return fs.statSync(file);
  } catch {
    return null;
  }
}
