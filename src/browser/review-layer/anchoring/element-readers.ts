/*
 * read-when: Asking for an element's heading, path, words or context from outside the anchor engine.
 */

import { fingerprintIn, pathIn } from "./identity.ts";
import { isInside } from "./page-element.ts";
import type { PageElement, TreeElement, TreeScope } from "./page-element.ts";
import { elementReadingOf, pageReadingOf } from "./reading-session.ts";
import type { Fingerprint } from "./reference.ts";
import { sidesAt } from "./candidates.ts";

export interface StoredSides {
  readonly prefix?: string | null;
  readonly suffix?: string | null;
  readonly context_level?: number | null;
}
export interface FoundSides {
  readonly prefix: string;
  readonly suffix: string;
}

export function headingOf(element: PageElement, scope: PageElement): string | null {
  return elementReadingOf(scope).heading(element);
}

export function pathOf(element: PageElement, scope: PageElement): string {
  return pathIn(elementReadingOf(scope), element);
}

export function fingerprintOf(element: PageElement, scope: PageElement): Fingerprint {
  return fingerprintIn(elementReadingOf(scope), element);
}

export function foundContextFor(element: PageElement, scope: PageElement, stored: StoredSides): FoundSides {
  const found = sidesAt(elementReadingOf(scope), element, {
    prefix: typeof stored.prefix === "string" ? stored.prefix : null,
    suffix: typeof stored.suffix === "string" ? stored.suffix : null,
    level: typeof stored.context_level === "number" && stored.context_level > 0 ? stored.context_level : 0
  });
  return { prefix: found.before, suffix: found.after };
}

export function wordsOf(element: PageElement): string {
  return elementReadingOf(element, { anyScope: true }).words(element);
}

export function signatureOf(element: PageElement): string {
  return elementReadingOf(element, { anyScope: true }).signature(element, "embedded");
}

export function findByStamp<E extends PageElement>(scope: TreeScope<E>, stamp: string): readonly E[] {
  const inside = (node: PageElement): node is E & TreeElement<E> => isInside<E>(scope, node);
  return pageReadingOf(scope).withStamp(stamp).filter(inside);
}
