/*
 * read-when: Changing when a file of a removed worktree stands for its copy in the main checkout.
 */

import fs from "node:fs";
import path from "node:path";
import { realOrNull } from "../store/real-paths.ts";
import { homeRoot, isWithin } from "./home-boundary.ts";
import { placesOf, recordedFiles } from "./recorded-files.ts";
import type { RecordedPaths } from "./recorded-files.ts";
import type { SiteEntry, SiteMode } from "./site-entry.ts";
import { indexOf } from "./site-index.ts";
import type { IndexedSite } from "./site-index.ts";
import { registryFor } from "./site-registry.ts";
import type { MoveRegistry } from "./site-registry.ts";

export interface MovedPlace {
  readonly copy: string;
  readonly twin: string;
  readonly mode: SiteMode;
}

interface Move {
  readonly site: SiteEntry;
  readonly twin: string;
}

interface Checked {
  readonly at: number;
  readonly twin: string | null;
}

interface Trusted {
  readonly root: string;
  readonly mode: SiteMode;
  readonly worktree: string;
  readonly main: string;
  readonly admin: string | null | undefined;
}

const MOVE_KEEP_MS = 10000;
const MOVES_KEPT = 512;
const moveCache = new Map<string, Checked>();
let rootMemo: Map<string, boolean> | null = null;
let nearMemo: Map<SiteEntry, { readonly registry: MoveRegistry; readonly moves: readonly Move[] }> | null = null;

function homeReal(): string {
  const home = homeRoot();
  return realOrNull(home) ?? path.resolve(home);
}

function gitdirIn(admin: string): string | null {
  try {
    return fs.readFileSync(path.join(admin, "gitdir"), "utf8").trim();
  } catch {
    return null;
  }
}

function namesIn(folder: string): string[] {
  try {
    return fs.readdirSync(folder);
  } catch {
    return [];
  }
}

function adminFolderOf(site: Trusted): string {
  if (typeof site.admin === "string" && site.admin !== "") return site.admin;
  const base = path.join(site.main, ".git", "worktrees");
  const wanted = path.join(site.worktree, ".git");
  const found = namesIn(base).find((name) => {
    const text = gitdirIn(path.join(base, name));
    return text !== null && text !== "" && path.resolve(base, name, text) === wanted;
  });
  return path.join(base, found ?? path.basename(site.worktree));
}

function gitSaysGone(site: Trusted): boolean {
  const admin = adminFolderOf(site);
  const text = gitdirIn(admin);
  return text === null || text === "" || !fs.existsSync(path.resolve(admin, text));
}

function isFolderAt(file: string): boolean {
  try {
    return fs.statSync(file).isDirectory();
  } catch {
    return false;
  }
}

function fileAt(file: string): boolean {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

function twinOf(stateReal: string, site: Trusted): string | null {
  if (!gitSaysGone(site)) return null;
  const main = site.main;
  const realMain = realOrNull(main);
  if (realMain === null || realMain !== main) return null;
  if (!isFolderAt(path.join(realMain, ".git"))) return null;
  const home = homeReal();
  if (realMain === home || !isWithin(realMain, home)) return null;
  if (isWithin(realMain, stateReal)) return null;
  const relative = path.relative(site.worktree, site.root);
  if (relative === ".." || relative.startsWith(".." + path.sep) || path.isAbsolute(relative)) return null;
  const twin = realOrNull(relative === "" ? realMain : path.join(realMain, relative));
  if (twin === null || !isWithin(twin, realMain) || isWithin(twin, stateReal)) return null;
  const rightKind = site.mode === "page-only" ? fileAt(twin) : isFolderAt(twin);
  return rightKind ? twin : null;
}

function rootOnDisk(root: string): boolean {
  if (rootMemo === null) {
    rootMemo = new Map();
    setImmediate(() => {
      rootMemo = null;
    }).unref();
  }
  let there = rootMemo.get(root);
  if (there === undefined) {
    there = fs.existsSync(root);
    rootMemo.set(root, there);
  }
  return there;
}

function siteMove(stateReal: string, site: SiteEntry): Move | null {
  const { worktree_root: worktree, main_checkout: main } = site;
  if (typeof worktree !== "string" || typeof main !== "string" || worktree === "" || main === "") return null;
  if (rootOnDisk(worktree)) return null;
  const key = [stateReal, site.root, site.mode, worktree, main].join("\u0000");
  const now = Date.now();
  let checked = moveCache.get(key);
  if (checked === undefined || now - checked.at >= MOVE_KEEP_MS) {
    const trusted = { root: site.root, mode: site.mode, worktree, main, admin: site.worktree_admin };
    checked = { at: now, twin: twinOf(stateReal, trusted) };
    moveCache.set(key, checked);
    const [oldest] = moveCache.keys();
    if (moveCache.size > MOVES_KEPT && oldest !== undefined) moveCache.delete(oldest);
  }
  return checked.twin === null ? null : { site, twin: checked.twin };
}

function movesAmong(registry: MoveRegistry, items: readonly IndexedSite[]): Move[] {
  return items.flatMap((item) => {
    const move = siteMove(registry.stateDir, item.site);
    return move === null ? [] : [move];
  });
}

function movesFrom(registry: MoveRegistry, file: string): Move[] {
  return movesAmong(registry, indexOf(registry.sites).containing(file));
}

export function underATwin(registry: MoveRegistry, file: string): boolean {
  return movesAmong(registry, indexOf(registry.sites).worktreesOver(file)).some((move) =>
    move.site.mode === "page-only" ? file === move.twin : isWithin(file, move.twin)
  );
}

function movesNear(registry: MoveRegistry, site: SiteEntry): readonly Move[] {
  if (nearMemo === null) {
    nearMemo = new Map();
    setImmediate(() => {
      nearMemo = null;
    }).unref();
  }
  let held = nearMemo.get(site);
  if (held?.registry !== registry) {
    held = { registry, moves: movesAmong(registry, indexOf(registry.sites).worktreesNear(site.root)) };
    nearMemo.set(site, held);
  }
  return held.moves;
}

function copyThrough(move: Move, file: string, stateReal: string): string | null {
  if (file === "") return null;
  const site = move.site;
  let relative = "";
  if (site.mode === "page-only") {
    if (file !== site.root) return null;
  } else {
    if (file === site.root || !isWithin(file, site.root)) return null;
    relative = path.relative(site.root, file);
  }
  const real = realOrNull(relative === "" ? move.twin : path.join(move.twin, relative));
  if (real === null || !isWithin(real, move.twin) || isWithin(real, stateReal)) return null;
  return fileAt(real) ? real : null;
}

function copyAmong(moves: readonly Move[], file: string, stateReal: string): string | null {
  for (const move of moves) {
    const copy = copyThrough(move, file, stateReal);
    if (copy !== null) return copy;
  }
  return null;
}

export function movedCopyOnSite(registry: MoveRegistry, site: SiteEntry, file: string): string | null {
  const move = siteMove(registry.stateDir, site);
  return move === null ? null : copyThrough(move, file, registry.stateDir);
}

export function movedCopyIn(registry: MoveRegistry, file: string): string | null {
  return file === "" ? null : copyAmong(movesFrom(registry, file), file, registry.stateDir);
}

export function movedCopyOf(dir: string, file: string): string | null {
  return movedCopyIn(registryFor(dir), file);
}

function underAGoneRoot(moves: readonly Move[], file: string): boolean {
  return moves.some(({ site }) =>
    site.mode === "page-only" ? file === site.root : file !== site.root && isWithin(file, site.root)
  );
}

export function movedPlaceIn(registry: MoveRegistry, file: string): MovedPlace | null {
  if (file === "") return null;
  const resolved = path.resolve(file);
  const moves = movesFrom(registry, resolved);
  if (!underAGoneRoot(moves, resolved)) return null;
  for (const move of moves) {
    const copy = copyThrough(move, resolved, registry.stateDir);
    if (copy !== null) return { copy, twin: move.twin, mode: move.site.mode };
  }
  return null;
}

function translated(registry: MoveRegistry, one: string): string | null {
  const resolved = path.resolve(one);
  const moves = movesFrom(registry, resolved);
  if (!underAGoneRoot(moves, resolved) || fs.existsSync(resolved)) return null;
  return copyAmong(moves, resolved, registry.stateDir);
}

export function recordedThroughMove(registry: MoveRegistry, review: RecordedPaths, file: string): boolean {
  return recordedFiles(review).some((one) => translated(registry, one) === file);
}

export function recordsACopyOn(registry: MoveRegistry, site: SiteEntry, review: RecordedPaths): boolean {
  const near = movesNear(registry, site);
  if (near.length === 0) return false;
  return placesOf(review).files.some((place) => {
    const copy = underAGoneRoot(near, place.file) ? translated(registry, place.text) : null;
    if (copy === null) return false;
    return site.mode === "page-only" ? copy === site.root : isWithin(copy, site.root);
  });
}

export function moveOfSite(dir: string, name: string): { readonly twin: string } | null {
  const registry = registryFor(dir);
  const site = registry.sites.get(name);
  const move = site === null ? null : siteMove(registry.stateDir, site);
  return move === null ? null : { twin: move.twin };
}
