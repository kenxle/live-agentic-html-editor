/*
 * read-when: Changing which new file a page that moved or was renamed pairs with.
 */

import fs from "node:fs";
import path from "node:path";
import { likely, realOrNull } from "../store/real-paths.ts";
import { isWithin } from "./home-boundary.ts";
import { namesFile, placeOf, sourceOrderOf, targetsOf } from "./recorded-files.ts";
import type { RecordedPaths } from "./recorded-files.ts";
import type { SiteEntry } from "./site-entry.ts";
import { indexOf } from "./site-index.ts";
import { registryFor } from "./site-registry.ts";
import type { MoveRegistry } from "./site-registry.ts";

export interface PairingReview extends RecordedPaths {
  readonly id: string;
}

interface Named {
  readonly real: string;
  readonly resolved: string;
  readonly later: boolean;
}

let pairMemo: Map<string, string | null> | null = null;

function pairMemoNow(): Map<string, string | null> {
  if (pairMemo === null) {
    pairMemo = new Map();
    setImmediate(() => {
      pairMemo = null;
    }).unref();
  }
  return pairMemo;
}

function namesPath(one: string, file: string): boolean {
  const resolved = path.resolve(one);
  if (resolved === file) return true;
  const base = path.basename(resolved);
  if (base !== path.basename(file) || path.join(likely(path.dirname(resolved)), base) !== file) return false;
  const folder = realOrNull(path.dirname(resolved));
  return folder !== null && path.join(folder, base) === file;
}

function sitesHolding(registry: MoveRegistry, file: string): SiteEntry[] {
  return indexOf(registry.sites)
    .containing(file)
    .map((item) => item.site)
    .filter((site) => (site.mode === "page-only" ? file === site.root : file !== site.root && isWithin(file, site.root)));
}

export function goneByPath(registry: MoveRegistry, file: string): boolean {
  const resolved = path.resolve(file);
  const real = realOrNull(resolved);
  if (real === null) return true;
  const holders = sitesHolding(registry, resolved);
  if (holders.length === 0) return false;
  return !holders.some((site) => {
    const root = realOrNull(site.root) ?? site.root;
    return site.mode === "page-only" ? real === root : isWithin(real, root);
  });
}

function fileAt(file: string): boolean {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

function pairable(registry: MoveRegistry, file: string): string | null {
  const real = realOrNull(file);
  if (real === null || isWithin(real, registry.stateDir) || !fileAt(real)) return null;
  return sitesHolding(registry, real).length > 0 ? real : null;
}

function pairInList(registry: MoveRegistry, list: readonly string[], gone: string): string | null {
  const at = list.findIndex((one) => namesPath(one, gone));
  if (at === -1) return null;
  const through = realOrNull(gone);
  const base = path.basename(gone);
  let linked: string | null = null;
  const named: Named[] = [];
  for (const [index, one] of list.entries()) {
    if (index === at || namesPath(one, gone)) continue;
    const resolved = path.resolve(one);
    let real: string | null = null;
    if (through !== null && index > at && linked === null) {
      real = realOrNull(resolved);
      if (real === through) linked = pairable(registry, resolved);
    }
    if (path.basename(resolved) !== base) continue;
    real ??= realOrNull(resolved);
    if (real === null || goneByPath(registry, resolved) || !fileAt(real)) continue;
    if (named.some((each) => each.real === real)) continue;
    named.push({ real, resolved, later: index > at });
  }
  if (linked !== null) return linked;
  const [only] = named;
  return named.length === 1 && only?.later === true ? pairable(registry, only.resolved) : null;
}

export function pairOf(registry: MoveRegistry, review: PairingReview, gone: string): string | null {
  if (gone === "") return null;
  const targets = targetsOf(review);
  const sources = sourceOrderOf(review);
  const key = [registry.stateDir, review.id, gone, targets.join("\u0001"), sources.join("\u0001")].join("\u0000");
  const memo = pairMemoNow();
  let found = memo.get(key);
  if (found === undefined) {
    found = pairInList(registry, targets, gone) ?? pairInList(registry, sources, gone);
    memo.set(key, found);
  }
  return found;
}

export function pairsInto(registry: MoveRegistry, review: PairingReview, target: string): boolean {
  return [targetsOf(review), sourceOrderOf(review)].some((list) => {
    const at = list.findIndex((one) => namesFile(placeOf(one), target));
    return list
      .slice(0, Math.max(at, 0))
      .some((one) => goneByPath(registry, one) && pairOf(registry, review, path.resolve(one)) === target);
  });
}

export function movedFileOf(dir: string, review: PairingReview, file: string): string | null {
  if (file === "") return null;
  const registry = registryFor(dir);
  return goneByPath(registry, file) ? pairOf(registry, review, path.resolve(file)) : null;
}
