/*
 * read-when: Changing which reviews a new, changed or removed site makes the Library place again.
 */

import path from "node:path";
import type { IndexedSite } from "../sites/site-index.ts";
import type { LibrarySites } from "./sites.ts";

export interface SitesMoved {
  readonly roots: readonly string[];
  readonly portMoved: boolean;
}

export interface SiteChanges {
  note(): void;
  take(): SitesMoved;
}

interface Seen {
  readonly text: string;
  readonly roots: readonly string[];
}

export function under(file: string, roots: readonly string[]): boolean {
  return roots.some((root) => file === root || file.startsWith(root + path.sep));
}

function seenOf({ site }: IndexedSite): Seen {
  const { root, mode, entry, mounts, main_checkout, worktree_root, worktree_admin } = site;
  return {
    text: JSON.stringify([root, mode, entry, mounts, main_checkout, worktree_root, worktree_admin]),
    roots: [root, worktree_root].filter((one) => typeof one === "string")
  };
}

export function createSiteChanges(sites: LibrarySites): SiteChanges {
  let index: object | null = null;
  let port: number | null = null;
  let known: Map<string, Seen> | null = null;
  const roots = new Set<string>();
  let portMoved = false;

  return {
    note() {
      const now = sites.answersFrom();
      if (known !== null && now.port !== port) portMoved = true;
      port = now.port;
      if (now.sites === index) return;
      index = now.sites;
      const next = new Map(now.sites.all().map((entry) => [entry.name, seenOf(entry)]));
      if (known !== null) {
        for (const [name, seen] of next) {
          const before = known.get(name);
          if (before?.text === seen.text) continue;
          for (const root of [...seen.roots, ...(before?.roots ?? [])]) roots.add(root);
        }
        for (const [name, before] of known) if (!next.has(name)) before.roots.forEach((root) => roots.add(root));
      }
      known = next;
    },
    take() {
      const moved = { roots: [...roots], portMoved };
      roots.clear();
      portMoved = false;
      return moved;
    }
  };
}
