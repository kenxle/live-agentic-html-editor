/*
 * read-when: An element's words are read wrong, or a saved text is searched for in too many elements.
 */

import { rawTextOf } from "../../../domain/block-text.ts";
import type { TextSourceNode } from "../../../domain/block-text.ts";
import { isBlockTag, isDroppedSubtreeTag } from "../../../domain/html-syntax.ts";
import { normalizeText } from "../../../domain/text.ts";
import { isElementNode } from "./page-change.ts";
import type { PageElement } from "./page-element.ts";
import type { Layout, LoosePart, PageFacts, Part } from "./page-facts.ts";

export interface PageWords {
  readonly words: (node: TextSourceNode) => string;
  readonly layoutOf: (node: TextSourceNode) => Layout;
  readonly innermostWith: (text: string) => readonly PageElement[];
  readonly hasOdd: () => boolean;
}
export interface WordsSource {
  readonly scope: PageElement;
  readonly facts: PageFacts;
  readonly skipped: (node: TextSourceNode) => boolean;
  readonly inner: (element: PageElement) => readonly PageElement[];
}

const JOINS_THE_LETTER_BEFORE = /[\p{M}\u1160-\u11FF]/u;
const NO_STARTS: ReadonlyMap<PageElement, number> = new Map<PageElement, number>();

export function nameOf(node: TextSourceNode): string {
  return isElementNode(node) ? node.tagName.toLowerCase() : "";
}

function isWordless(node: TextSourceNode): boolean {
  const name = nameOf(node);
  return name === "br" || isDroppedSubtreeTag(name);
}

function partAt(layout: Layout, position: number): number {
  let low = 0;
  let high = layout.parts.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if ((layout.starts[middle] ?? 0) <= position) low = middle;
    else high = middle - 1;
  }
  return low;
}

export function createWords({ scope, facts, skipped, inner }: WordsSource): PageWords {
  let isAnyOdd = false;

  const holdsOdd = (element: PageElement): boolean =>
    layoutOf(element).parts.some((part) => (part.kind === "loose" ? part.isOdd : holdsOdd(part.element)));

  const looseFrom = (raw: string, inline: readonly PageElement[]): LoosePart | null => {
    const text = normalizeText(normalizeText(raw));
    if (text === "") return null;
    const isOdd =
      inline.length > 0 &&
      JOINS_THE_LETTER_BEFORE.test(raw) &&
      inline.some((child) => !text.includes(words(child)) || holdsOdd(child));
    if (isOdd) isAnyOdd = true;
    return { kind: "loose", text, inline, isOdd };
  };

  const readParts = (node: TextSourceNode): readonly Part[] => {
    const found: Part[] = [];
    let raw = "";
    let inline: PageElement[] = [];
    const endLoose = (): void => {
      const loose = raw === "" ? null : looseFrom(raw, inline);
      if (loose) found.push(loose);
      raw = "";
      inline = [];
    };
    for (let child = node.firstChild; child; child = child.nextSibling) {
      if (!isElementNode(child)) {
        raw += rawTextOf(child, skipped);
      } else if (!skipped(child)) {
        if (isBlockTag(nameOf(child))) {
          endLoose();
          found.push({ kind: "block", element: child });
        } else {
          raw += rawTextOf(child, skipped);
          inline.push(child);
        }
      }
    }
    endLoose();
    return found;
  };

  const partsOf = (node: TextSourceNode): readonly Part[] => {
    const known = facts.of(node);
    known.parts ??= isWordless(node) ? [] : readParts(node);
    return known.parts;
  };

  const layOut = (parts: readonly Part[]): Layout => {
    const texts: string[] = [];
    const starts: number[] = [];
    const ends: number[] = [];
    let startOf: Map<PageElement, number> | null = null;
    let length = 0;
    for (const part of parts) {
      const text = part.kind === "loose" ? part.text : words(part.element);
      if (text !== "") {
        if (length > 0) length += 1;
        texts.push(text);
      }
      starts.push(length);
      if (part.kind === "block") (startOf ??= new Map()).set(part.element, length);
      length += text.length;
      ends.push(length);
    }
    return { text: texts.length === 1 ? (texts[0] ?? "") : texts.join(" "), parts, starts, ends, startOf: startOf ?? NO_STARTS };
  };

  const layoutOf = (node: TextSourceNode): Layout => {
    const known = facts.of(node);
    known.layout ??= layOut(partsOf(node));
    return known.layout;
  };

  const words = (node: TextSourceNode): string => layoutOf(node).text;

  const childrenToAsk = (element: PageElement, layout: Layout, text: string, first: number): readonly PageElement[] => {
    if (layout.parts.some((part) => part.kind === "loose" && part.isOdd)) return inner(element);
    const ask: PageElement[] = [];
    let hit = first;
    while (hit !== -1) {
      const at = partAt(layout, hit);
      const part = layout.parts[at];
      const end = layout.ends[at] ?? 0;
      const isWithin = hit + text.length <= end;
      if (part && isWithin) ask.push(...(part.kind === "block" ? [part.element] : part.inline));
      hit = layout.text.indexOf(text, isWithin ? end - text.length + 1 : hit + 1);
    }
    return ask;
  };

  const innermostWith = (text: string): readonly PageElement[] => {
    const found: PageElement[] = [];
    const visit = (element: PageElement): boolean => {
      const layout = layoutOf(element);
      const first = layout.text.indexOf(text);
      if (first === -1) return false;
      let isBelow = false;
      for (const child of childrenToAsk(element, layout, text, first)) if (visit(child)) isBelow = true;
      if (!isBelow) found.push(element);
      return true;
    };
    visit(scope);
    return found;
  };

  return { words, layoutOf, innermostWith, hasOdd: () => isAnyOdd };
}
