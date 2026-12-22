/*
 * read-when: Several anchors are looked up in a row, or an anchor is found by what the page said before a write.
 */

import { STAMP_ATTR, TOOL_ATTR, isToolAttrName } from "../../../contract/markers.ts";
import type { PageElement, PageRoot } from "./page-element.ts";
import { readPage } from "./page-reading.ts";
import type { PageChange, PageReading } from "./page-reading.ts";
import { scopeOf } from "./page-tree.ts";

export interface PageObserver<Target> {
  observe(
    target: Target,
    options: {
      readonly childList: boolean;
      readonly characterData: boolean;
      readonly attributes: boolean;
      readonly subtree: boolean;
    }
  ): void;
  takeRecords(): readonly PageChange[];
  disconnect(): void;
}
export interface PageView<Target> {
  readonly MutationObserver: new (callback: () => void) => PageObserver<Target>;
}
export interface WatchedRoot<Target> {
  readonly defaultView?: PageView<Target> | null;
  readonly ownerDocument?: { readonly defaultView?: PageView<Target> | null } | null;
}

interface Watcher {
  takeRecords(): readonly PageChange[];
}
interface Session {
  readonly scope: PageElement;
  readonly watcher: Watcher | null;
  reading: PageReading;
}

let open: Session | null = null;

function counts(change: PageChange): boolean {
  if (change.type !== "attributes" || change.attributeName === null) return true;
  const name = change.attributeName;
  return !isToolAttrName(name) || name === STAMP_ATTR || name === TOOL_ATTR;
}

function reread(session: Session): PageReading {
  session.reading = readPage(session.scope);
  return session.reading;
}

function current(session: Session): PageReading {
  const changes = session.watcher?.takeRecords().filter(counts) ?? [];
  if (changes.length === 0) return session.reading;
  session.reading = session.reading.renew(changes) ?? readPage(session.scope);
  return session.reading;
}

export function withPageReading<Target extends PageRoot, T>(
  root: (Target & WatchedRoot<NoInfer<Target>>) | null | undefined,
  run: () => T
): T {
  const scope = scopeOf<PageElement>(root);
  if (!root || !scope) return run();
  if (open?.scope === scope) {
    if (!open.watcher) reread(open);
    return run();
  }
  const view = root.defaultView ?? root.ownerDocument?.defaultView;
  const watcher = view ? new view.MutationObserver(() => undefined) : null;
  watcher?.observe(root, { childList: true, characterData: true, attributes: true, subtree: true });
  const outer = open;
  open = { scope, watcher, reading: readPage(scope) };
  try {
    return run();
  } finally {
    open = outer;
    watcher?.disconnect();
  }
}

export function pageReadingOf(scope: PageElement): PageReading {
  if (open?.scope !== scope) return readPage(scope);
  return open.watcher ? current(open) : reread(open);
}

export function elementReadingOf(scope: PageElement, options?: { readonly anyScope: boolean }): PageReading {
  if (!open || (open.scope !== scope && !options?.anyScope)) return readPage(scope);
  return current(open);
}
