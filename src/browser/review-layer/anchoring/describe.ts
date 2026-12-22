/*
 * read-when: A card's label is wrong, or an agent is shown the wrong thing for a commented element.
 */

import type { Subject } from "../../../contract/record.ts";
import { AUTHOR_REGION_ATTR } from "../../../contract/markers.ts";
import { isEmbeddedValue } from "../../../domain/embedded-value.ts";
import { isBlockTag } from "../../../domain/html-syntax.ts";
import { normalizeText } from "../../../domain/text.ts";
import { describedIn, subjectMarkup } from "./element-markup.ts";
import { tagOf } from "./page-element.ts";
import type { PageElement, PageRoot } from "./page-element.ts";
import type { PageReading } from "./page-reading.ts";
import { scopeFor } from "./page-tree.ts";
import { elementReadingOf, pageReadingOf } from "./reading-session.ts";
import type { RegionDescriptor } from "./regions.ts";

export const NEAR_MAX = 160 as const;
export interface ElementDescriptor extends RegionDescriptor {
  readonly ordinal: number;
  readonly tag: string;
}

function fileName(value: string): string | null {
  if (isEmbeddedValue(value)) return null;
  const last = value.split("#")[0]?.split("?")[0]?.split("/").at(-1) ?? "";
  return last === "" ? null : normalizeText(last);
}

function contentName(element: PageElement): string | null {
  const tag = tagOf(element);
  if (tag === "img") {
    return fileName(element.getAttribute("src") ?? "") ?? (normalizeText(element.getAttribute("alt") ?? "") || null);
  }
  return tag === "svg" ? describedIn(element, "title") || null : null;
}

function ordinalUnderHeading(reading: PageReading, element: PageElement): number {
  const heading = reading.heading(element);
  const alike = reading
    .withTag(tagOf(element))
    .filter((other) => other !== reading.scope && reading.heading(other) === heading);
  return alike.indexOf(element) + 1 || 1;
}

export function descriptorFor(element: PageElement, root?: PageRoot | null): ElementDescriptor {
  const reading = pageReadingOf(scopeFor(element, root));
  return {
    authorName: element.getAttribute(AUTHOR_REGION_ATTR),
    id: element.getAttribute("id"),
    ariaLabel: element.getAttribute("aria-label"),
    name: contentName(element),
    heading: reading.heading(element),
    ordinal: ordinalUnderHeading(reading, element),
    tag: tagOf(element),
    text: reading.words(element) || null
  };
}

function nearText(reading: PageReading, element: PageElement): string | null {
  const ring = reading.rings(element)[0];
  if (!ring || ring === reading.scope) return null;
  const { list, at, after } = reading.siblings(ring);
  for (const sibling of list.slice(after)) {
    const words = reading.words(sibling);
    if (words !== "") return words.slice(0, NEAR_MAX);
  }
  for (const sibling of list.slice(0, at).reverse()) {
    const words = reading.words(sibling);
    if (words !== "") return words.slice(0, NEAR_MAX);
  }
  return null;
}

export function subjectFor(element: PageElement, root?: PageRoot | null): Required<Subject> {
  const reading = pageReadingOf(scopeFor(element, root));
  return {
    tag: tagOf(element),
    src: element.getAttribute("src"),
    alt: element.getAttribute("alt"),
    html: subjectMarkup(element),
    near: nearText(reading, element)
  };
}

export function isContainerOfBlocks(element: PageElement): boolean {
  const reading = elementReadingOf(element, { anyScope: true });
  let node = element;
  for (;;) {
    const worded = reading.inner(node).filter((child) => isBlockTag(tagOf(child)) && reading.words(child) !== "");
    const [only, second] = worded;
    if (second) return true;
    if (!only || reading.words(only) !== reading.words(node)) return false;
    node = only;
  }
}
