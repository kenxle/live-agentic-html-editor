/*
 * read-when: Several anchors are looked up in a row, or an anchor is found by what the page said before a write.
 */

import { EVERYTHING, anySession, current, during, reread, sessionFor, viewOf } from "./kept-reading.ts";
import type { WatchedRoot } from "./kept-reading.ts";
import type { PageElement, PageRoot } from "./page-element.ts";
import { readPage } from "./page-reading.ts";
import type { PageReading } from "./page-reading.ts";
import { scopeOf } from "./page-tree.ts";

export function withPageReading<Target extends PageRoot, T>(
  root: (Target & WatchedRoot<NoInfer<Target>>) | null | undefined,
  run: () => T
): T {
  const scope = scopeOf<PageElement>(root);
  if (!root || !scope) return run();
  const standing = sessionFor(scope);
  if (standing) {
    if (!standing.watcher) reread(standing);
    return during(standing, run);
  }
  const view = viewOf<Target>(root);
  const watcher = view ? new view.MutationObserver(() => undefined) : null;
  watcher?.observe(root, EVERYTHING);
  try {
    return during({ scope, watcher, reading: readPage(scope) }, run);
  } finally {
    watcher?.disconnect();
  }
}

export function pageReadingOf(scope: PageElement): PageReading {
  const session = sessionFor(scope);
  if (!session) return readPage(scope);
  return session.watcher ? current(session) : reread(session);
}

export function elementReadingOf(scope: PageElement, options?: { readonly anyScope: boolean }): PageReading {
  const session = sessionFor(scope) ?? (options?.anyScope ? anySession() : null);
  return session ? current(session) : readPage(scope);
}
