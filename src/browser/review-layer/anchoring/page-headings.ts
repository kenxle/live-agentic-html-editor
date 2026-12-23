/*
 * read-when: A comment names the wrong heading, or none.
 */

import { normalizeText } from "../../../domain/text.ts";
import { tagOf } from "./page-element.ts";
import type { PageElement } from "./page-element.ts";
import type { PageFacts } from "./page-facts.ts";
import type { Siblings } from "./page-reading.ts";

export interface HeadingFacts {
  readonly scope: PageElement;
  readonly facts: PageFacts;
  words(element: PageElement): string;
  siblings(element: PageElement): Siblings;
  inner(element: PageElement): readonly PageElement[];
}

const HEADING_TAGS: ReadonlySet<string> = new Set(["h1", "h2", "h3", "h4", "h5", "h6"]);

export function createHeadings(source: HeadingFacts): (element: PageElement) => string | null {
  const { facts } = source;

  const headingWords = (element: PageElement): string | null => {
    const known = facts.of(element);
    known.headingWords ??= HEADING_TAGS.has(tagOf(element)) ? normalizeText(element.textContent ?? "") : "";
    return known.headingWords || null;
  };

  const readLastWithin = (element: PageElement): PageElement | null => {
    for (const child of source.inner(element).toReversed()) {
      const found = lastWithin(child) ?? (headingWords(child) === null ? null : child);
      if (found) return found;
    }
    return null;
  };

  const lastWithin = (element: PageElement): PageElement | null => {
    const known = facts.of(element);
    if (known.lastHeading === undefined) known.lastHeading = readLastWithin(element);
    return known.lastHeading;
  };

  const nearestBehind = (parent: PageElement, list: readonly PageElement[]): readonly (PageElement | null)[] => {
    const known = facts.of(parent);
    if (known.headingsBehind) return known.headingsBehind;
    let latest: PageElement | null = null;
    known.headingsBehind = list.map((sibling) => {
      latest = headingWords(sibling) === null ? (lastWithin(sibling) ?? latest) : sibling;
      return latest;
    });
    return known.headingsBehind;
  };

  const nextWorded = (parent: PageElement, list: readonly PageElement[]): readonly number[] => {
    const known = facts.of(parent);
    if (known.wordedAhead) return known.wordedAhead;
    const stops: number[] = [];
    let next = list.length;
    for (let i = list.length - 1; i >= 0; i -= 1) {
      const sibling = list[i];
      if (sibling && (headingWords(sibling) !== null || source.words(sibling) !== "")) next = i;
      stops.push(next);
    }
    known.wordedAhead = stops.reverse();
    return known.wordedAhead;
  };

  return (element) => {
    let current = element;
    while (current !== source.scope) {
      const parent = current.parentElement;
      if (!parent) return null;
      const { list, at, after } = source.siblings(current);
      if (after < list.length && source.words(current) === "") {
        const stop = list[nextWorded(parent, list)[after] ?? list.length];
        const forward = stop ? headingWords(stop) : null;
        if (forward !== null) return forward;
      }
      const backward = at > 0 ? nearestBehind(parent, list)[at - 1] : null;
      if (backward) return headingWords(backward);
      current = parent;
    }
    return null;
  };
}
