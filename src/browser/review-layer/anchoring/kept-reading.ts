/*
 * read-when: A page reading is kept too long or dropped too soon, or replay compares with what an element said before.
 */

import { blockTextFromNode } from "../../../domain/block-text.ts";
import type { PageChange } from "./page-change.ts";
import type { PageElement, PageRoot } from "./page-element.ts";
import { readPage } from "./page-reading.ts";
import type { MarkedUp, PageReading, PageStamp } from "./page-reading.ts";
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
  readonly MutationObserver: new (callback: (changes: readonly PageChange[]) => void) => PageObserver<Target>;
}
export interface WatchedRoot<Target> {
  readonly defaultView?: PageView<Target> | null;
  readonly ownerDocument?: { readonly defaultView?: PageView<Target> | null } | null;
}

interface Watcher {
  takeRecords(): readonly PageChange[];
}
export interface Session {
  readonly scope: PageElement;
  readonly watcher: Watcher | null;
  reading: PageReading;
}
interface Kept {
  readonly session: () => Session | null;
  readonly stop: () => void;
}
type Changed = (changes: readonly PageChange[]) => void;
export interface KeptReading {
  readonly onChanges: (listener: Changed) => void;
  readonly takeChanges: () => void;
  readonly stop: () => void;
}

export const EVERYTHING: { readonly childList: true; readonly characterData: true; readonly attributes: true; readonly subtree: true } = {
  childList: true,
  characterData: true,
  attributes: true,
  subtree: true
};

let open: Session | null = null;
let kept: Kept | null = null;

export function reread(session: Session): PageReading {
  session.reading = readPage(session.scope);
  return session.reading;
}

export function current(session: Session): PageReading {
  if (session.watcher) session.reading = session.reading.renew(session.watcher.takeRecords());
  return session.reading;
}

export function sessionFor(scope: PageElement): Session | null {
  if (open?.scope === scope) return open;
  const standing = kept?.session();
  return standing?.scope === scope ? standing : null;
}

export function viewOf<Target>(root: WatchedRoot<Target>): PageView<Target> | null {
  return root.defaultView ?? root.ownerDocument?.defaultView ?? null;
}

export function during<T>(session: Session, run: () => T): T {
  const outer = open;
  open = session;
  try {
    return run();
  } finally {
    open = outer;
  }
}

export function keepPageReading<Target extends PageRoot>(
  root: (Target & WatchedRoot<NoInfer<Target>>) | null | undefined
): KeptReading | null {
  const view = root ? viewOf<Target>(root) : null;
  if (!root || !view) return null;
  if (kept) kept.stop();
  const listeners: Changed[] = [];
  let session: Session | null = null;

  const hear = (changes: readonly PageChange[]): readonly PageChange[] => {
    if (changes.length > 0) for (const listener of listeners) listener(changes);
    return changes;
  };
  const observer = new view.MutationObserver((changes) => {
    renew(hear(changes));
  });
  const watcher: Watcher = { takeRecords: () => hear(observer.takeRecords()) };
  const renew = (changes: readonly PageChange[]): void => {
    if (!session) return;
    if (scopeOf<PageElement>(root) !== session.scope) session = null;
    else session.reading = session.reading.renew(changes);
  };
  observer.observe(root, EVERYTHING);

  const mine: Kept = {
    session: () => {
      const scope = scopeOf<PageElement>(root);
      if (!scope) return null;
      if (session?.scope !== scope) session = { scope, watcher, reading: readPage(scope) };
      return session;
    },
    stop: () => {
      observer.disconnect();
      session = null;
      if (kept === mine) kept = null;
    }
  };
  kept = mine;
  return {
    onChanges: (listener) => {
      listeners.push(listener);
    },
    takeChanges: () => {
      renew(watcher.takeRecords());
    },
    stop: mine.stop
  };
}

export function anySession(): Session | null {
  return open ?? kept?.session() ?? null;
}

export function watchedReading(): PageReading | null {
  const session = anySession();
  return session?.watcher ? current(session) : null;
}

export function pageStampOf(root: PageRoot | null): PageStamp | null {
  const scope = scopeOf<PageElement>(root);
  const session = scope ? sessionFor(scope) : null;
  return session?.watcher ? current(session).stamp() : null;
}

export function textAsCompared(element: PageElement): string {
  return watchedReading()?.textIn(element) ?? blockTextFromNode(element);
}

export function markupAsCompared(element: MarkedUp): string {
  return watchedReading()?.markupIn(element) ?? element.innerHTML;
}
