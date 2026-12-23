/*
 * read-when: A saved text is found where it no longer is, a second copy is missed, or a change makes every record search the page.
 */

import type { PageElement } from "./page-element.ts";
import type { NodeFacts, PageFacts, Part } from "./page-facts.ts";
import type { PageWords } from "./page-words.ts";

export interface FoundPlace {
  readonly text: string;
  readonly elements: readonly PageElement[];
  askedAt: number;
}
export interface FoundPlaces {
  readonly find: (text: string) => readonly PageElement[];
  readonly touched: (facts: NodeFacts) => void;
  readonly partsChanged: (element: PageElement, before: readonly Part[] | undefined) => void;
  readonly cameAnew: (element: PageElement) => void;
}
interface Stretch {
  readonly start: number;
  readonly end: number;
}

export const MOST_CHANGED_PLACES = 1000;
export const CHANGES_KEPT_UNASKED = 8;

const NEVER_IN_WORDS = "\u0000";
const SMALLEST_MARGIN = 256;

function isSamePart(before: Part | undefined, now: Part | undefined): boolean {
  if (!before || !now) return false;
  if (before.kind === "loose" || now.kind === "loose") return before.kind === now.kind;
  return before.element === now.element;
}

function marginFor(text: string): number {
  let margin = SMALLEST_MARGIN;
  while (margin < text.length + 2) margin *= 4;
  return margin;
}

export function createFoundPlaces(scope: PageElement, facts: PageFacts, words: PageWords): FoundPlaces {
  const byText = new Map<string, FoundPlace>();
  const changed = new Map<PageElement, readonly Part[] | null>();
  let changes = 0;

  const forget = (place: FoundPlace): void => {
    byText.delete(place.text);
    for (const element of place.elements) facts.known(element)?.found?.delete(place);
  };

  const forgetAll = (): void => {
    for (const place of [...byText.values()]) forget(place);
    changed.clear();
  };

  const note = (element: PageElement, before: readonly Part[] | null): void => {
    if (byText.size === 0) return;
    changed.set(element, before);
    if (changed.size > MOST_CHANGED_PLACES) forgetAll();
  };

  const startOf = (element: PageElement): number | null => {
    let start = 0;
    let at = element;
    while (at !== scope) {
      const parent = at.parentElement;
      const within = parent ? words.layoutOf(parent).startOf.get(at) : undefined;
      if (!parent || within === undefined) return null;
      start += within;
      at = parent;
    }
    return start;
  };

  const stretchesIn = (element: PageElement, before: readonly Part[] | null): readonly Stretch[] => {
    const offset = startOf(element);
    if (offset === null) return [];
    const { text, parts, starts, ends } = words.layoutOf(element);
    if (!before) return [{ start: offset, end: offset + text.length }];
    const most = Math.min(before.length, parts.length);
    let first = 0;
    while (first < most && isSamePart(before[first], parts[first])) first += 1;
    let last = 0;
    while (last < most - first && isSamePart(before[before.length - 1 - last], parts[parts.length - 1 - last])) last += 1;
    const joint = first > 0 ? (ends[first - 1] ?? 0) : 0;
    const found: Stretch[] = [{ start: offset + joint, end: offset + (ends[parts.length - last - 1] ?? joint) }];
    parts.forEach((part, at) => {
      if (part.kind === "loose") found.push({ start: offset + (starts[at] ?? 0), end: offset + (ends[at] ?? 0) });
    });
    return found;
  };

  const textAround = (stretches: readonly Stretch[], margin: number): string => {
    const page = words.words(scope);
    const pieces: string[] = [];
    let from = -1;
    let to = -1;
    for (const { start, end } of stretches) {
      const low = Math.max(0, start - margin);
      if (low > to) {
        if (to > from) pieces.push(page.slice(from, to));
        from = low;
      }
      to = Math.max(to, end + margin);
    }
    if (to > from) pieces.push(page.slice(from, to));
    return pieces.join(NEVER_IN_WORDS);
  };

  const settle = (): void => {
    if (changed.size === 0) return;
    const stretches = [...changed]
      .flatMap(([element, before]) => stretchesIn(element, before))
      .sort((a, b) => a.start - b.start);
    changed.clear();
    changes += 1;
    if (words.hasOdd()) {
      forgetAll();
      return;
    }
    const around = new Map<number, string>();
    for (const place of [...byText.values()]) {
      const margin = marginFor(place.text);
      const text = around.get(margin) ?? textAround(stretches, margin);
      around.set(margin, text);
      if (text.includes(place.text) || changes - place.askedAt > CHANGES_KEPT_UNASKED) forget(place);
    }
  };

  return {
    find: (text) => {
      settle();
      const known = byText.get(text);
      if (known) {
        known.askedAt = changes;
        return known.elements;
      }
      const place: FoundPlace = { text, elements: words.innermostWith(text), askedAt: changes };
      byText.set(text, place);
      for (const element of place.elements) (facts.of(element).found ??= new Set()).add(place);
      return place.elements;
    },
    touched: ({ found }) => {
      if (found) for (const place of [...found]) forget(place);
    },
    partsChanged: (element, before) => {
      if (!changed.has(element)) note(element, before ?? null);
    },
    cameAnew: (element) => {
      note(element, null);
    }
  };
}
