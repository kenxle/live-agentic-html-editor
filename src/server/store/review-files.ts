/*
 * read-when: Reading every review's meta.json to answer one question, or changing who may write a meta.json.
 */

import fs from "node:fs";
import path from "node:path";
import { isJsonObject } from "../../contract/json-object.ts";
import { isSafeId } from "../../contract/safe-id.ts";
import { findJson, isMissing } from "./found-file.ts";
import { likely, refresh } from "./real-paths.ts";
import { appendLine, metaPath, reviewsRoot } from "./state-dir.ts";

export interface ReviewMeta {
  readonly id: string;
  readonly token: string;
  readonly target_path?: unknown;
  readonly target_paths?: unknown;
  readonly source_path?: unknown;
  readonly source_paths?: unknown;
  readonly agent_session_id?: unknown;
  readonly name?: unknown;
  readonly notes?: unknown;
  readonly only_recorded_pages?: unknown;
  readonly created_at?: unknown;
  readonly served_at?: unknown;
  readonly retired_at?: unknown;
  readonly [field: string]: unknown;
}

export interface HeldReview {
  readonly id: string;
  readonly meta: ReviewMeta;
}

export interface ReviewFiles {
  read(): readonly HeldReview[];
  filling(count: number): Generator<undefined, void>;
  held(id: string): ReviewMeta | null;
  of(id: string): ReviewMeta | null;
  recheck(): void;
  mark(id: string): void;
  cannotTell(): boolean;
  ids(): readonly string[] | null;
  listFailed(): boolean;
  unreadIds(): readonly string[];
}

export const WRITES_FILE = "meta-writes.log";
export const RECHECK = 32;
export const TICK_REVIEWS = 200;

const SETTLE_MS = 2000;

interface Kept {
  readonly key: string | null;
  readonly meta: ReviewMeta | null;
}

const worlds = new Map<string, ReviewFiles>();

function isReviewMeta(value: Record<string, unknown>): value is Record<string, unknown> & ReviewMeta {
  return typeof value["id"] === "string" && typeof value["token"] === "string";
}

export function parseMeta(id: string, value: unknown): ReviewMeta | null {
  if (!isJsonObject(value)) return null;
  const meta: Record<string, unknown> = { ...value, id: typeof value["id"] === "string" ? value["id"] : id };
  return isReviewMeta(meta) ? Object.freeze(meta) : null;
}

function statOrNull(file: string): fs.Stats | null {
  try {
    return fs.statSync(file);
  } catch {
    return null;
  }
}

type MetaFile =
  | { readonly state: "there"; readonly file: string; readonly key: string }
  | { readonly state: "none" }
  | { readonly state: "unreadable" };

function metaFileOf(dir: string, id: string): MetaFile {
  try {
    const file = metaPath(dir, id);
    const stat = fs.statSync(file);
    return { state: "there", file, key: String(stat.mtimeMs) + ":" + String(stat.size) + ":" + String(stat.ino) };
  } catch (error) {
    const refused = !(error instanceof Error && "code" in error);
    return { state: refused || isMissing(error) ? "none" : "unreadable" };
  }
}

export function metaOnDisk(dir: string, id: string): ReviewMeta | null {
  const at = metaFileOf(dir, id);
  if (at.state !== "there") return null;
  const found = findJson(at.file);
  return found.state === "read" ? parseMeta(id, found.value) : null;
}

function rootKeyOf(root: string): string | null {
  const stat = statOrNull(root);
  return stat !== null && Date.now() - stat.mtimeMs > SETTLE_MS ? String(stat.mtimeMs) + ":" + String(stat.ino) : null;
}

function pathsIn(meta: ReviewMeta | null): string[] {
  if (meta === null) return [];
  const listed: unknown[] = [meta.target_path, meta.source_path];
  const files = listed
    .concat(meta.target_paths, meta.source_paths)
    .flatMap((one) => (typeof one === "string" && path.isAbsolute(one) ? [path.resolve(one)] : []));
  return [...new Set(files)];
}

function createWorld(dir: string, serving: boolean): ReviewFiles {
  let held = new Map<string, Kept>();
  const marked = new Set<string>();
  const unread = new Set<string>();
  const writesPath = path.join(dir, WRITES_FILE);
  let rootKey: string | null = null;
  let listed = false;
  let listFailed = false;
  let everListed = false;
  let logSize = 0;
  let at = 0;
  let out: HeldReview[] | null = null;
  let rechecked = false;
  let filled = false;

  function keepAsItWas(id: string, before: Kept | undefined): void {
    unread.add(id);
    held.set(id, { key: null, meta: before?.meta ?? null });
  }

  function keep(id: string, before: Kept | undefined, key: string | null, meta: ReviewMeta | null): void {
    unread.delete(id);
    if (meta !== null || (before !== undefined && before.meta !== null)) out = null;
    held.set(id, { key, meta });
  }

  function look(id: string): void {
    const before = held.get(id);
    const at = metaFileOf(dir, id);
    if (at.state === "unreadable") {
      keepAsItWas(id, before);
      return;
    }
    if (at.state === "none") {
      keep(id, before, null, null);
      return;
    }
    if (before?.key === at.key) return;
    const found = findJson(at.file);
    if (found.state === "unreadable") {
      keepAsItWas(id, before);
      return;
    }
    keep(id, before, found.state === "none" ? null : at.key, found.state === "read" ? parseMeta(id, found.value) : null);
  }

  function list(): string[] {
    const root = reviewsRoot(dir);
    const key = rootKeyOf(root);
    if (listed && key !== null && key === rootKey) return [];
    rootKey = key;
    listed = true;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(root, { withFileTypes: true });
    } catch (error) {
      if (!isMissing(error)) {
        listed = false;
        listFailed = true;
        return [];
      }
      entries = [];
    }
    listFailed = false;
    everListed = true;
    const before = held;
    const fresh: string[] = [];
    held = new Map();
    for (const entry of entries) {
      if (!entry.isDirectory() || !isSafeId(entry.name)) continue;
      const kept = before.get(entry.name);
      if (kept === undefined) fresh.push(entry.name);
      held.set(entry.name, kept ?? { key: null, meta: null });
    }
    if (fresh.length > 0 || held.size !== before.size) out = null;
    for (const id of unread) {
      if (!held.has(id)) unread.delete(id);
    }
    return fresh;
  }

  function writtenElsewhere(): string[] {
    const stat = statOrNull(writesPath);
    if (stat === null || stat.size === logSize) return [];
    if (stat.size < logSize) logSize = 0;
    const bytes = Buffer.alloc(stat.size - logSize);
    let fd: number | null = null;
    try {
      fd = fs.openSync(writesPath, "r");
      fs.readSync(fd, bytes, 0, bytes.length, logSize);
    } catch {
      return [];
    } finally {
      if (fd !== null) fs.closeSync(fd);
    }
    const text = bytes.toString("utf8");
    const whole = text.slice(0, text.lastIndexOf("\n") + 1);
    logSize += Buffer.byteLength(whole);
    return whole.split("\n").filter((id) => held.has(id));
  }

  function recheck(): void {
    const ids = [...held.keys()];
    for (let i = 0; i < Math.min(RECHECK, ids.length); i += 1) {
      const id = ids[at % ids.length];
      at = (at + 1) % ids.length;
      if (id === undefined) continue;
      look(id);
      pathsIn(held.get(id)?.meta ?? null).forEach(refresh);
    }
  }

  function recheckOnceATurn(): void {
    if (rechecked) return;
    rechecked = true;
    setImmediate(() => {
      rechecked = false;
    }).unref();
    recheck();
  }

  function* filling(count: number): Generator<undefined, void> {
    logSize = statOrNull(writesPath)?.size ?? 0;
    for (const [index, id] of list().entries()) {
      look(id);
      if (serving) pathsIn(held.get(id)?.meta ?? null).forEach(likely);
      if ((index + 1) % count === 0) yield;
    }
    filled = true;
  }

  function read(): readonly HeldReview[] {
    if (!filled) {
      const steps = filling(Infinity);
      while (steps.next().done !== true) continue;
    } else {
      list().forEach(look);
      [...marked].forEach(look);
      [...unread].forEach(look);
      writtenElsewhere().forEach(look);
      recheckOnceATurn();
    }
    marked.clear();
    out ??= [...held].flatMap(([id, one]) => (one.meta === null ? [] : [{ id, meta: one.meta }]));
    return out;
  }

  function metaHeld(id: string): ReviewMeta | null {
    return held.get(id)?.meta ?? null;
  }

  return {
    read,
    ids: () => {
      read();
      return everListed ? [...held.keys()].sort() : null;
    },
    listFailed: () => listFailed,
    filling,
    held: metaHeld,
    recheck,
    mark: (id) => {
      marked.add(id);
    },
    cannotTell: () => listFailed || unread.size > 0,
    unreadIds: () => [...unread],
    of: (id) => {
      read();
      return metaHeld(id);
    }
  };
}

export function hold(dir: string): void {
  const key = path.resolve(dir);
  if (!worlds.has(key)) worlds.set(key, createWorld(dir, true));
}

export function isHeld(dir: string): boolean {
  return worlds.has(path.resolve(dir));
}

export function release(dir: string): void {
  worlds.delete(path.resolve(dir));
}

export function worldOf(dir: string): ReviewFiles {
  return worlds.get(path.resolve(dir)) ?? createWorld(dir, false);
}

export async function tick(dir: string): Promise<void> {
  for (let done = 0; done < TICK_REVIEWS && isHeld(dir); done += RECHECK) {
    worldOf(dir).recheck();
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
  }
}

export function read(dir: string): readonly HeldReview[] {
  return worldOf(dir).read();
}

export function reviewIds(dir: string): readonly string[] | null {
  return worldOf(dir).ids();
}

export function cannotTell(dir: string): boolean {
  const world = worldOf(dir);
  world.read();
  return world.cannotTell();
}

export function metaOf(dir: string, id: string): ReviewMeta | null {
  return worldOf(dir).of(id);
}

export function wrote(dir: string, id: string): void {
  const world = worlds.get(path.resolve(dir));
  if (world !== undefined) {
    world.mark(id);
    return;
  }
  appendLine(path.join(dir, WRITES_FILE), id + "\n");
}
