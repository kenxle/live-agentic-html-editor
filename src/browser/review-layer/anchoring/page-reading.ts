/*
 * read-when: The anchor engine reads the page too often, or needs a new fact about an element.
 */

import { CHOICE_MARKUP } from "../../../contract/choice.ts";
import { AUTHOR_REGION_ATTR, STAMP_ATTR } from "../../../contract/markers.ts";
import { blockTextFromNode } from "../../../domain/block-text.ts";
import type { TextSourceNode } from "../../../domain/block-text.ts";
import { normalizeText } from "../../../domain/text.ts";
import { classesOf, tagOf } from "./page-element.ts";
import type { PageElement } from "./page-element.ts";
import { createHeadings } from "./page-headings.ts";
import { isDrawing, isSkipped } from "./page-tree.ts";
import { signatureOfElement } from "./signature.ts";
import type { SignatureSpelling } from "./signature.ts";

export interface Siblings {
  readonly list: readonly PageElement[];
  readonly at: number;
  readonly after: number;
}
export interface Sides {
  readonly before: string;
  readonly after: string;
}
export interface PageReading {
  readonly scope: PageElement;
  words(element: PageElement): string;
  signature(element: PageElement, spelling: SignatureSpelling): string;
  inner(element: PageElement): readonly PageElement[];
  siblings(element: PageElement): Siblings;
  tagOrdinal(element: PageElement): number;
  heading(element: PageElement): string | null;
  rings(element: PageElement): readonly PageElement[];
  sides(ring: PageElement): Sides;
  elements(): readonly PageElement[];
  withTag(tag: string): readonly PageElement[];
  withStamp(stamp: string): readonly PageElement[];
  withAuthorName(name: string): readonly PageElement[];
  choiceGroups(name: string): readonly PageElement[];
}

interface Place {
  readonly at: number;
  readonly after: number;
  readonly tagOrdinal: number;
}
interface Family {
  readonly list: readonly PageElement[];
  readonly places: ReadonlyMap<PageElement, Place>;
}
interface Line {
  readonly text: string;
  readonly endBefore: readonly number[];
  readonly startFrom: readonly number[];
}

const NO_SIBLINGS: Siblings = { list: [], at: 0, after: 0 };
const NO_SIDES: Sides = { before: "", after: "" };

function cached<K, V>(map: Map<K, V>, key: K, work: () => V): V {
  const known = map.get(key);
  if (known !== undefined) return known;
  const made = work();
  map.set(key, made);
  return made;
}

function index(
  elements: readonly PageElement[],
  keysOf: (element: PageElement) => readonly string[]
): ReadonlyMap<string, readonly PageElement[]> {
  const made = new Map<string, PageElement[]>();
  for (const element of elements) {
    for (const key of keysOf(element)) cached(made, key, (): PageElement[] => []).push(element);
  }
  return made;
}

function joinedLine(texts: readonly string[]): Line {
  const pieces: string[] = [];
  const endBefore = [0];
  const startOf: number[] = [];
  let length = 0;
  for (const text of texts) {
    if (text === "") {
      startOf.push(-1);
    } else {
      if (length > 0) length += 1;
      startOf.push(length);
      length += text.length;
      pieces.push(text);
    }
    endBefore.push(length);
  }
  const startFrom = [length];
  let next = length;
  for (let i = startOf.length - 1; i >= 0; i -= 1) {
    const start = startOf[i];
    if (start !== undefined && start >= 0) next = start;
    startFrom.push(next);
  }
  startFrom.reverse();
  return { text: pieces.join(" "), endBefore, startFrom };
}

export function readPage(scope: PageElement): PageReading {
  const skippedNodes = new Map<TextSourceNode, boolean>();
  const drawings = new Map<PageElement, boolean>();
  const childLists = new Map<PageElement, readonly PageElement[]>();
  const innerLists = new Map<PageElement, readonly PageElement[]>();
  const families = new Map<PageElement, Family>();
  const ringLists = new Map<PageElement, readonly PageElement[]>();
  const lines = new Map<PageElement, Line>();
  const wordsRead = new Map<PageElement, string>();
  const signatures: Readonly<Record<SignatureSpelling, Map<PageElement, string>>> = { embedded: new Map(), raw: new Map() };
  let reached: readonly PageElement[] | null = null;
  let byTag: ReadonlyMap<string, readonly PageElement[]> | null = null;
  let byStamp: ReadonlyMap<string, readonly PageElement[]> | null = null;
  let byChoice: ReadonlyMap<string, readonly PageElement[]> | null = null;
  let byAuthor: ReadonlyMap<string, readonly PageElement[]> | null = null;

  const skipped = (node: TextSourceNode): boolean => cached(skippedNodes, node, () => isSkipped(node));
  const drawing = (element: PageElement): boolean => cached(drawings, element, () => isDrawing(element));

  const words = (element: PageElement): string =>
    cached(wordsRead, element, () =>
      normalizeText(blockTextFromNode(element, { skip: (node) => node !== element && skipped(node) }))
    );

  const children = (element: PageElement): readonly PageElement[] =>
    cached(childLists, element, () => Array.from(element.children));

  const inner = (element: PageElement): readonly PageElement[] =>
    cached(innerLists, element, () => children(element).filter((child) => !skipped(child)));

  const family = (parent: PageElement): Family =>
    cached(families, parent, () => {
      const list: PageElement[] = [];
      const places = new Map<PageElement, Place>();
      const seen = new Map<string, number>();
      for (const child of children(parent)) {
        const tag = tagOf(child);
        const tagOrdinal = (seen.get(tag) ?? 0) + 1;
        seen.set(tag, tagOrdinal);
        const hidden = skipped(child);
        const at = list.length;
        places.set(child, { at, after: hidden ? at : at + 1, tagOrdinal });
        if (!hidden) list.push(child);
      }
      return { list, places };
    });

  const siblings = (element: PageElement): Siblings => {
    const parent = element.parentElement;
    if (!parent) return NO_SIBLINGS;
    const { list, places } = family(parent);
    const place = places.get(element);
    return place ? { list, at: place.at, after: place.after } : NO_SIBLINGS;
  };

  const hasNeighbours = (element: PageElement): boolean => {
    const { list, at, after } = siblings(element);
    return list.length + (at === after ? 1 : 0) > 1;
  };

  const rings = (element: PageElement): readonly PageElement[] => cached(ringLists, element, () => climb(element));

  const climb = (element: PageElement): readonly PageElement[] => {
    const found: PageElement[] = [];
    let current = element;
    while (current !== scope) {
      if (hasNeighbours(current)) found.push(current);
      const parent = current.parentElement;
      if (!parent || parent === scope) break;
      current = parent;
    }
    return found.length > 0 ? found : [element];
  };

  const sides = (ring: PageElement): Sides => {
    const parent = ring.parentElement;
    if (ring === scope || !parent) return NO_SIDES;
    const { list, at, after } = siblings(ring);
    const line = cached(lines, parent, () => joinedLine(list.map((sibling) => normalizeText(words(sibling)))));
    return { before: line.text.slice(0, line.endBefore[at]), after: line.text.slice(line.startFrom[after]) };
  };

  const elements = (): readonly PageElement[] => {
    if (reached) return reached;
    const found: PageElement[] = [];
    const visit = (parent: PageElement): void => {
      for (const child of children(parent)) {
        const hidden = skipped(child);
        if (hidden && !drawing(child)) continue;
        found.push(child);
        if (!hidden) visit(child);
      }
    };
    visit(scope);
    reached = found;
    return found;
  };

  const everything = (): readonly PageElement[] => [scope, ...elements()];
  const named = (map: ReadonlyMap<string, readonly PageElement[]>, key: string): readonly PageElement[] => map.get(key) ?? [];

  const headings = createHeadings({ scope, words, siblings, inner });

  return {
    scope,
    words,
    signature: (element, spelling) => cached(signatures[spelling], element, () => signatureOfElement(element, spelling)),
    inner,
    siblings,
    rings,
    sides,
    elements,
    heading: headings,
    tagOrdinal: (element) => {
      const parent = element.parentElement;
      return parent ? (family(parent).places.get(element)?.tagOrdinal ?? 0) : 0;
    },
    withTag: (tag) => {
      byTag ??= index(everything(), (element) => [tagOf(element)]);
      return named(byTag, tag);
    },
    withStamp: (stamp) => {
      byStamp ??= index(everything(), (element) => {
        const value = element.getAttribute(STAMP_ATTR);
        return value ? [value] : [];
      });
      return named(byStamp, stamp);
    },
    withAuthorName: (name) => {
      byAuthor ??= index(elements(), (element) => {
        const value = skipped(element) ? null : element.getAttribute(AUTHOR_REGION_ATTR);
        return value === null ? [] : [value];
      });
      return named(byAuthor, name);
    },
    choiceGroups: (name) => {
      byChoice ??= index(everything(), (element) => {
        const value = element.getAttribute(CHOICE_MARKUP.NAME_ATTR);
        return value !== null && classesOf(element).includes(CHOICE_MARKUP.GROUP_CLASS) ? [value] : [];
      });
      return named(byChoice, name);
    }
  };
}
