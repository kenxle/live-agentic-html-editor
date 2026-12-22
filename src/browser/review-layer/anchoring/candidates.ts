/*
 * read-when: Changing which elements count as holding a saved comment's words.
 */

import { tagOf } from "./page-element.ts";
import type { PageElement } from "./page-element.ts";
import type { PageReading, Sides } from "./page-reading.ts";
import { isSkipped } from "./page-tree.ts";
import type { SavedProbe } from "./reference.ts";
import { MATCH } from "./uniqueness.ts";
import type { Candidate, ContextReference } from "./uniqueness.ts";

export interface SavedContext extends ContextReference {
  readonly prefix: string | null;
  readonly suffix: string | null;
  readonly level: number;
}

function probeText(probe: SavedProbe): string {
  if (probe.kind === "none") return "";
  return probe.kind === "words" ? probe.words : probe.signature;
}

function contentOf(reading: PageReading, element: PageElement, probe: SavedProbe): string {
  if (probe.kind === "none") return "";
  return probe.kind === "words" ? reading.words(element) : reading.signature(element, probe.spelling);
}

export function holdsProbe(reading: PageReading, element: PageElement, probe: SavedProbe): boolean {
  const text = probeText(probe);
  return text !== "" && contentOf(reading, element, probe).includes(text);
}

function innermostByWords(reading: PageReading, element: PageElement, probe: SavedProbe, found: PageElement[]): boolean {
  if (!holdsProbe(reading, element, probe)) return false;
  let below = false;
  for (const child of reading.children(element)) {
    if (isSkipped(child)) continue;
    if (innermostByWords(reading, child, probe, found)) below = true;
  }
  if (!below) found.push(element);
  return true;
}

function contains(outer: PageElement, inner: PageElement): boolean {
  let current = inner.parentElement;
  while (current) {
    if (current === outer) return true;
    current = current.parentElement;
  }
  return false;
}

export function elementsHolding(reading: PageReading, probe: SavedProbe): readonly PageElement[] {
  if (probe.kind === "none") return [];
  if (probe.kind === "words") {
    const found: PageElement[] = [];
    innermostByWords(reading, reading.scope, probe, found);
    return found;
  }
  const holding = [reading.scope, ...reading.elements()].filter((element) => holdsProbe(reading, element, probe));
  return holding.filter((element, at) => {
    const next = holding[at + 1];
    return !next || !contains(element, next);
  });
}

export function sidesAt(reading: PageReading, element: PageElement, context: SavedContext): Sides {
  const { prefix, suffix } = context;
  if (!prefix && !suffix) return { before: "", after: "" };
  const rings = reading.rings(element);
  const want = context.level > 0 ? Math.min(context.level, rings.length - 1) : 0;
  const ring = rings[want] ?? rings[0] ?? element;
  const sides = reading.sides(ring);
  return {
    before: prefix ? sides.before.slice(Math.max(0, sides.before.length - prefix.length)) : "",
    after: suffix ? sides.after.slice(0, suffix.length) : ""
  };
}

export function candidatesAmong(
  reading: PageReading,
  found: readonly PageElement[],
  probe: SavedProbe,
  context: SavedContext
): readonly Candidate<PageElement>[] {
  const text = probeText(probe);
  const rivals = found.length > 1;
  return found.map((element) => {
    const sides = rivals ? sidesAt(reading, element, context) : null;
    return {
      key: element,
      match: contentOf(reading, element, probe) === text ? MATCH.EXACT : MATCH.CONTAINS,
      prefix: sides ? sides.before : null,
      suffix: sides ? sides.after : null
    };
  });
}

export function climbToTag(reading: PageReading, bound: PageElement, tags: ReadonlySet<string>): PageElement {
  if (tags.size === 0 || tags.has(tagOf(bound))) return bound;
  const words = reading.words(bound);
  let hop = bound;
  while (hop !== reading.scope) {
    const parent = hop.parentElement;
    if (!parent || reading.words(parent) !== words) return bound;
    if (tags.has(tagOf(parent))) return parent;
    hop = parent;
  }
  return bound;
}
