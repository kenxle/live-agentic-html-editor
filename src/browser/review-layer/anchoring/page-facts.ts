/*
 * read-when: The anchor engine keeps something about an element too long, or for an element that has left the page.
 */

import type { TextSourceNode } from "../../../domain/block-text.ts";
import type { FoundPlace } from "./found-places.ts";
import { isElementNode } from "./page-change.ts";
import type { PageElement } from "./page-element.ts";

export interface LoosePart {
  readonly kind: "loose";
  readonly text: string;
  readonly inline: readonly PageElement[];
  readonly isOdd: boolean;
}
export interface BlockPart {
  readonly kind: "block";
  readonly element: PageElement;
}
export type Part = LoosePart | BlockPart;
export interface Layout {
  readonly text: string;
  readonly parts: readonly Part[];
  readonly starts: readonly number[];
  readonly ends: readonly number[];
  readonly startOf: ReadonlyMap<PageElement, number>;
}
export interface Place {
  readonly at: number;
  readonly after: number;
  readonly tagOrdinal: number;
}
export interface Family {
  readonly list: readonly PageElement[];
  readonly places: ReadonlyMap<PageElement, Place>;
}
export interface Line {
  readonly text: string;
  readonly endBefore: readonly number[];
  readonly startFrom: readonly number[];
}
export interface Names {
  readonly stamp: string | null;
  readonly author: string | null;
  readonly group: string | null;
  readonly mayBeGroup: boolean;
}

export class NodeFacts {
  tag: string | undefined = undefined;
  skipped: boolean | undefined = undefined;
  drawing: boolean | undefined = undefined;
  children: readonly PageElement[] | undefined = undefined;
  inner: readonly PageElement[] | undefined = undefined;
  family: Family | undefined = undefined;
  parts: readonly Part[] | undefined = undefined;
  layout: Layout | undefined = undefined;
  line: Line | undefined = undefined;
  embedded: string | undefined = undefined;
  raw: string | undefined = undefined;
  names: Names | undefined = undefined;
  named: readonly PageElement[] | undefined = undefined;
  text: string | undefined = undefined;
  markup: string | undefined = undefined;
  headingWords: string | undefined = undefined;
  lastHeading: PageElement | null | undefined = undefined;
  headingsBehind: readonly (PageElement | null)[] | undefined = undefined;
  wordedAhead: readonly number[] | undefined = undefined;
  found: Set<FoundPlace> | undefined = undefined;
}

export interface PageFacts {
  readonly of: (node: TextSourceNode) => NodeFacts;
  readonly known: (node: TextSourceNode) => NodeFacts | undefined;
  readonly drop: (node: TextSourceNode) => void;
}

export function createFacts(scope: PageElement): PageFacts {
  const kept = new WeakMap<TextSourceNode, NodeFacts>();

  const keep = (node: TextSourceNode): NodeFacts => {
    const made = new NodeFacts();
    kept.set(node, made);
    return made;
  };

  const isUnderScope = (element: PageElement): boolean => {
    const above: PageElement[] = [];
    let at: PageElement | null = element;
    while (at && at !== scope && !kept.has(at)) {
      above.push(at);
      at = at.parentElement;
    }
    if (!at) return false;
    if (!kept.has(at)) keep(at);
    for (const parent of above.slice(1)) keep(parent);
    return true;
  };

  return {
    of: (node) => {
      const known = kept.get(node);
      if (known) return known;
      return isElementNode(node) && isUnderScope(node) ? keep(node) : new NodeFacts();
    },
    known: (node) => kept.get(node),
    drop: (node) => {
      kept.delete(node);
    }
  };
}
