/*
 * read-when: Changing which elements count as holding a saved comment's words.
 */

import { tagOf } from "./page-element.ts";
import type { PageElement } from "./page-element.ts";
import type { PageReading, Sides } from "./page-reading.ts";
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

export function elementsHolding(reading: PageReading, probe: SavedProbe): readonly PageElement[] {
  if (probe.kind === "none") return [];
  if (probe.kind === "words") return reading.innermostWithWords(probe.words);
  return reading.innermostWithSignature(probe.signature, probe.spelling);
}

export function ringSides(reading: PageReading, element: PageElement, level: number): Sides {
  const rings = reading.rings(element);
  const want = level > 0 ? Math.min(level, rings.length - 1) : 0;
  return reading.sides(rings[want] ?? rings[0] ?? element);
}

export function sidesAt(reading: PageReading, element: PageElement, context: SavedContext): Sides {
  const { prefix, suffix } = context;
  if (!prefix && !suffix) return { before: "", after: "" };
  const sides = ringSides(reading, element, context.level);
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
