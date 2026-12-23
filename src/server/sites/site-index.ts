/*
 * read-when: Looking up which site holds a file, or adding a question that would loop over every site.
 */

import path from "node:path";
import type { NamedSite } from "./site-entry.ts";

export interface IndexedSite extends NamedSite {
  readonly at: number;
}

export interface SiteIndex {
  readonly size: number;
  all(): readonly IndexedSite[];
  withRoot(root: string): IndexedSite[];
  containing(file: string): IndexedSite[];
  mounting(file: string): IndexedSite | null;
  withPrefix(prefix: string): IndexedSite[];
  linking(file: string): IndexedSite[];
  worktreesOver(file: string): IndexedSite[];
  worktreesNear(root: string): IndexedSite[];
}

export interface ListedSites {
  list(): readonly NamedSite[];
  index?(): SiteIndex;
}

type Found = Map<string, IndexedSite[]>;

function add(map: Found, key: string, item: IndexedSite): void {
  const held = map.get(key);
  if (held === undefined) map.set(key, [item]);
  else held.push(item);
}

function keysOf(table: object | undefined): string[] {
  return Object.keys(table ?? {});
}

function holders(file: string): string[] {
  const found = [file];
  for (let at = file.lastIndexOf(path.sep); at !== -1; at = at > 0 ? file.lastIndexOf(path.sep, at - 1) : -1) {
    found.push(file.slice(0, at));
  }
  return found;
}

function inListOrder(items: IndexedSite[]): IndexedSite[] {
  return items.sort((a, b) => a.at - b.at);
}

function gather(map: Found, file: string): IndexedSite[] {
  return inListOrder(holders(file).flatMap((one) => map.get(one) ?? []));
}

export function createSiteIndex(list: readonly NamedSite[]): SiteIndex {
  const roots: Found = new Map();
  const mounted: Found = new Map();
  const prefixes: Found = new Map();
  const linked: Found = new Map();
  const checkouts: Found = new Map();
  list.forEach(({ name, site }, at) => {
    const item: IndexedSite = { at, name, site };
    add(roots, site.root, item);
    for (const prefix of keysOf(site.mounts)) {
      add(prefixes, prefix, item);
      const dir = site.mounts[prefix];
      if (site.mode !== "page-only" && typeof dir === "string") add(mounted, dir, item);
    }
    for (const file of keysOf(site.linked_files)) add(linked, file, item);
    const main = site.main_checkout;
    if (Boolean(site.worktree_root) && typeof main === "string" && main !== "") add(checkouts, main, item);
  });

  return {
    size: list.length,
    all: () => list.map(({ name, site }, at) => ({ at, name, site })),
    withRoot: (root) => [...(roots.get(root) ?? [])],
    containing: (file) => gather(roots, file),
    mounting: (file) => gather(mounted, file)[0] ?? null,
    withPrefix: (prefix) => [...(prefixes.get(prefix) ?? [])],
    linking: (file) => [...(linked.get(file) ?? [])],
    worktreesOver: (file) => gather(checkouts, file),
    worktreesNear: (root) => {
      const below = [...checkouts].flatMap(([main, held]) => (main.startsWith(root + path.sep) ? held : []));
      return inListOrder([...gather(checkouts, root), ...below]);
    }
  };
}

export function indexOf(sites: ListedSites): SiteIndex {
  return typeof sites.index === "function" ? sites.index() : createSiteIndex(sites.list());
}
