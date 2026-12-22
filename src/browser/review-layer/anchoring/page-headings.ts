/*
 * read-when: A comment names the wrong heading, or none.
 */

import { normalizeText } from "../../../domain/text.ts";
import { tagOf } from "./page-element.ts";
import type { PageElement } from "./page-element.ts";
import type { Siblings } from "./page-reading.ts";

export interface HeadingFacts {
  readonly scope: PageElement;
  words(element: PageElement): string;
  siblings(element: PageElement): Siblings;
  inner(element: PageElement): readonly PageElement[];
}

const HEADING_TAGS: ReadonlySet<string> = new Set(["h1", "h2", "h3", "h4", "h5", "h6"]);

export function createHeadings(facts: HeadingFacts): (element: PageElement) => string | null {
  const own = new Map<PageElement, string | null>();
  const within = new Map<PageElement, PageElement | null>();
  const behind = new Map<readonly PageElement[], readonly (PageElement | null)[]>();
  const ahead = new Map<readonly PageElement[], readonly number[]>();

  const headingWords = (element: PageElement): string | null => {
    const known = own.get(element);
    if (known !== undefined) return known;
    const read = HEADING_TAGS.has(tagOf(element)) ? normalizeText(element.textContent ?? "") || null : null;
    own.set(element, read);
    return read;
  };

  const lastWithin = (element: PageElement): PageElement | null => {
    const known = within.get(element);
    if (known !== undefined) return known;
    let found: PageElement | null = null;
    const inner = facts.inner(element);
    for (let i = inner.length - 1; i >= 0 && !found; i -= 1) {
      const child = inner[i];
      if (child) found = lastWithin(child) ?? (headingWords(child) === null ? null : child);
    }
    within.set(element, found);
    return found;
  };

  const nearestBehind = (list: readonly PageElement[]): readonly (PageElement | null)[] => {
    const known = behind.get(list);
    if (known) return known;
    const nearest: (PageElement | null)[] = [];
    let latest: PageElement | null = null;
    for (const sibling of list) {
      latest = headingWords(sibling) === null ? (lastWithin(sibling) ?? latest) : sibling;
      nearest.push(latest);
    }
    behind.set(list, nearest);
    return nearest;
  };

  const nextWorded = (list: readonly PageElement[]): readonly number[] => {
    const known = ahead.get(list);
    if (known) return known;
    const stops: number[] = [];
    let next = list.length;
    for (let i = list.length - 1; i >= 0; i -= 1) {
      const sibling = list[i];
      if (sibling && (headingWords(sibling) !== null || facts.words(sibling) !== "")) next = i;
      stops.push(next);
    }
    stops.reverse();
    ahead.set(list, stops);
    return stops;
  };

  return (element) => {
    let current: PageElement | null = element;
    while (current && current !== facts.scope) {
      const { list, at, after } = facts.siblings(current);
      if (after < list.length && facts.words(current) === "") {
        const stop = list[nextWorded(list)[after] ?? list.length];
        const forward = stop ? headingWords(stop) : null;
        if (forward !== null) return forward;
      }
      const backward = at > 0 ? nearestBehind(list)[at - 1] : null;
      if (backward) return headingWords(backward);
      current = current.parentElement;
    }
    return null;
  };
}
