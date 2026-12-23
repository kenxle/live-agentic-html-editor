/*
 * read-when: The anchor engine reads the page too often, or needs a new fact about an element.
 */

import { blockTextFromNode } from "../../../domain/block-text.ts";
import { normalizeText } from "../../../domain/text.ts";
import { createFoundPlaces } from "./found-places.ts";
import type { PageChange } from "./page-change.ts";
import { tagOf } from "./page-element.ts";
import type { PageElement } from "./page-element.ts";
import { createFacts } from "./page-facts.ts";
import type { Family, Line, Place } from "./page-facts.ts";
import { createHeadings } from "./page-headings.ts";
import { createNames } from "./page-names.ts";
import type { PageNames } from "./page-names.ts";
import { forgetChanged } from "./page-renewal.ts";
import { isDrawing, isSkipped } from "./page-tree.ts";
import { createWords } from "./page-words.ts";
import { signatureOfElement } from "./signature.ts";
import type { SignatureSpelling } from "./signature.ts";
import { createSignatures } from "./signature-search.ts";
import type { SignatureSearch } from "./signature-search.ts";

export interface Siblings {
  readonly list: readonly PageElement[];
  readonly at: number;
  readonly after: number;
}
export interface Sides {
  readonly before: string;
  readonly after: string;
}
export interface PageStamp {
  readonly page: object;
  readonly places: object;
}
export interface PageReading extends PageNames {
  readonly scope: PageElement;
  words(element: PageElement): string;
  signature(element: PageElement, spelling: SignatureSpelling): string;
  innermostWithWords(words: string): readonly PageElement[];
  innermostWithSignature(signature: string, spelling: SignatureSpelling): readonly PageElement[];
  inner(element: PageElement): readonly PageElement[];
  siblings(element: PageElement): Siblings;
  tagOrdinal(element: PageElement): number;
  heading(element: PageElement): string | null;
  rings(element: PageElement): readonly PageElement[];
  sides(ring: PageElement): Sides;
  elements(): readonly PageElement[];
  withTag(tag: string): readonly PageElement[];
  textIn(element: PageElement): string;
  markupIn(element: MarkedUp): string;
  stamp(): PageStamp;
  renew(changes: readonly PageChange[]): PageReading;
}
export interface MarkedUp extends PageElement {
  readonly innerHTML: string;
}

interface TreeFacts {
  readonly rings: Map<PageElement, readonly PageElement[]>;
  elements: readonly PageElement[] | null;
  tags: ReadonlyMap<string, readonly PageElement[]> | null;
}

const NO_SIBLINGS: Siblings = { list: [], at: 0, after: 0 };
const NO_SIDES: Sides = { before: "", after: "" };

function emptyTree(): TreeFacts {
  return { rings: new Map(), elements: null, tags: null };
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
  const facts = createFacts(scope);
  let tree = emptyTree();
  let signatures: SignatureSearch | null = null;
  let stamp: PageStamp = { page: {}, places: {} };

  const factsOf = facts.of;

  const skipped = (node: PageElement | Parameters<typeof isSkipped>[0]): boolean => {
    const known = factsOf(node);
    known.skipped ??= isSkipped(node);
    return known.skipped;
  };
  const drawing = (element: PageElement): boolean => {
    const known = factsOf(element);
    known.drawing ??= isDrawing(element);
    return known.drawing;
  };
  const tag = (element: PageElement): string => {
    const known = factsOf(element);
    known.tag ??= tagOf(element);
    return known.tag;
  };
  const children = (element: PageElement): readonly PageElement[] => {
    const known = factsOf(element);
    known.children ??= Array.from(element.children);
    return known.children;
  };
  const inner = (element: PageElement): readonly PageElement[] => {
    const known = factsOf(element);
    known.inner ??= children(element).filter((child) => !skipped(child));
    return known.inner;
  };

  const readFamily = (parent: PageElement): Family => {
    const list: PageElement[] = [];
    const places = new Map<PageElement, Place>();
    const seen = new Map<string, number>();
    for (const child of children(parent)) {
      const name = tag(child);
      const tagOrdinal = (seen.get(name) ?? 0) + 1;
      seen.set(name, tagOrdinal);
      const hidden = skipped(child);
      const at = list.length;
      places.set(child, { at, after: hidden ? at : at + 1, tagOrdinal });
      if (!hidden) list.push(child);
    }
    return { list, places };
  };
  const family = (parent: PageElement): Family => {
    const known = factsOf(parent);
    known.family ??= readFamily(parent);
    return known.family;
  };

  const text = createWords({ scope, facts, skipped, inner });
  const { words } = text;
  const found = createFoundPlaces(scope, facts, text);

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

  const climb = (element: PageElement): readonly PageElement[] => {
    const rings: PageElement[] = [];
    let current = element;
    while (current !== scope) {
      if (hasNeighbours(current)) rings.push(current);
      const parent = current.parentElement;
      if (!parent || parent === scope) break;
      current = parent;
    }
    return rings.length > 0 ? rings : [element];
  };
  const rings = (element: PageElement): readonly PageElement[] => {
    const known = tree.rings.get(element);
    if (known) return known;
    const made = climb(element);
    tree.rings.set(element, made);
    return made;
  };

  const sides = (ring: PageElement): Sides => {
    const parent = ring.parentElement;
    if (ring === scope || !parent) return NO_SIDES;
    const { list, at, after } = siblings(ring);
    const known = factsOf(parent);
    known.line ??= joinedLine(list.map((sibling) => normalizeText(words(sibling))));
    const { line } = known;
    return { before: line.text.slice(0, line.endBefore[at]), after: line.text.slice(line.startFrom[after]) };
  };

  const readElements = (): readonly PageElement[] => {
    const all: PageElement[] = [];
    const visit = (parent: PageElement): void => {
      for (const child of children(parent)) {
        const hidden = skipped(child);
        if (hidden && !drawing(child)) continue;
        all.push(child);
        if (!hidden) visit(child);
      }
    };
    visit(scope);
    return all;
  };
  const elements = (): readonly PageElement[] => {
    tree.elements ??= readElements();
    return tree.elements;
  };
  const everything = (): readonly PageElement[] => [scope, ...elements()];

  const signature = (element: PageElement, spelling: SignatureSpelling): string => {
    const known = factsOf(element);
    known[spelling] ??= signatureOfElement(element, spelling);
    return known[spelling];
  };

  const answers = {
    scope,
    words,
    signature,
    innermostWithWords: found.find,
    innermostWithSignature: (saved: string, spelling: SignatureSpelling): readonly PageElement[] => {
      signatures ??= createSignatures(everything(), signature);
      return signatures.innermostWith(saved, spelling);
    },
    inner,
    siblings,
    rings,
    sides,
    elements,
    heading: createHeadings({ scope, facts, words, siblings, inner }),
    tagOrdinal: (element: PageElement): number => {
      const parent = element.parentElement;
      return parent ? (family(parent).places.get(element)?.tagOrdinal ?? 0) : 0;
    },
    withTag: (name: string): readonly PageElement[] => {
      tree.tags ??= Map.groupBy(everything(), tag);
      return tree.tags.get(name) ?? [];
    },
    ...createNames({ scope, facts, children, skipped, drawing }),
    textIn: (element: PageElement): string => {
      const known = factsOf(element);
      known.text ??= blockTextFromNode(element);
      return known.text;
    },
    markupIn: (element: MarkedUp): string => {
      const known = factsOf(element);
      known.markup ??= element.innerHTML;
      return known.markup;
    },
    stamp: (): PageStamp => stamp
  };

  const view = (): PageReading => {
    const reading: PageReading = {
      ...answers,
      renew: (changes) => {
        if (changes.length === 0) return reading;
        const change = forgetChanged(changes, scope, facts, found);
        if (change.isMoved) tree = change.isStructure ? emptyTree() : { ...tree, rings: new Map() };
        if (change.isStructure || change.isSignature) signatures = null;
        stamp = { page: {}, places: change.isPlace ? {} : stamp.places };
        return change.isCounted ? view() : reading;
      }
    };
    return reading;
  };
  return view();
}
