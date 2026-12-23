/*
 * read-when: The anchor engine answers from before a change to the page, or a change makes it read more than it touched.
 */

import { CHOICE_MARKUP } from "../../../contract/choice.ts";
import { isBlockTag } from "../../../domain/html-syntax.ts";
import type { FoundPlaces } from "./found-places.ts";
import { countsAsChange, isElementNode, isSvg, useOfAttribute } from "./page-change.ts";
import type { ChangedNode, PageChange } from "./page-change.ts";
import type { PageElement } from "./page-element.ts";
import type { PageFacts } from "./page-facts.ts";
import { isDrawing, isSkipped } from "./page-tree.ts";
import { nameOf } from "./page-words.ts";

export interface Renewal {
  readonly isCounted: boolean;
  readonly isMoved: boolean;
  readonly isStructure: boolean;
  readonly isSignature: boolean;
  readonly isPlace: boolean;
}

const COMMENT_NODE = 8;

function holderOf(node: ChangedNode): PageElement | null {
  return isElementNode(node) ? node : node.parentElement;
}

export function forgetChanged(
  changes: readonly PageChange[],
  scope: PageElement,
  facts: PageFacts,
  found: FoundPlaces
): Renewal {
  const written = new Set<PageElement>();
  const wordedSeen = new Set<PageElement>();
  const wordedUnseen = new Set<PageElement>();
  const named = new Set<PageElement>();
  const hidden = new Map<PageElement, boolean>();
  const inside = new Map<PageElement, boolean>([[scope, true]]);
  let isCounted = false;
  let isMoved = false;
  let isStructure = false;
  let isSignature = false;
  let isPlace = false;

  const above = (element: PageElement): PageElement | null => (element === scope ? null : element.parentElement);

  const isInside = (element: PageElement): boolean => {
    const known = inside.get(element);
    if (known !== undefined) return known;
    const made = element.parentElement !== null && isInside(element.parentElement);
    inside.set(element, made);
    return made;
  };

  const isHidden = (element: PageElement): boolean => {
    const known = hidden.get(element);
    if (known !== undefined) return known;
    const parent = above(element);
    const made = (element !== scope && (facts.known(element)?.skipped ?? isSkipped(element))) || (parent !== null && isHidden(parent));
    hidden.set(element, made);
    return made;
  };

  const forgetWritten = (start: PageElement): void => {
    for (let at: PageElement | null = start; at && !written.has(at); at = above(at)) {
      written.add(at);
      const known = facts.known(at);
      if (known) {
        known.text = undefined;
        known.markup = undefined;
      }
    }
  };

  const forgetNamed = (start: PageElement): void => {
    for (let at: PageElement | null = start; at && !named.has(at); at = above(at)) {
      named.add(at);
      const known = facts.known(at);
      if (known) known.named = undefined;
    }
  };

  const forgetSignature = (element: PageElement): void => {
    const known = facts.known(element);
    if (known) {
      known.embedded = undefined;
      known.raw = undefined;
    }
    isSignature = true;
    isPlace = true;
  };

  const forgetDrawing = (start: PageElement): void => {
    for (let at: PageElement | null = start; at; at = above(at)) if (isSvg(at)) forgetSignature(at);
  };

  const forgetWords = (start: PageElement): void => {
    const isUnseen = isHidden(start);
    if (isUnseen) forgetDrawing(start);
    else isPlace = true;
    const worded = isUnseen ? wordedUnseen : wordedSeen;
    let below: PageElement | null = null;
    for (let at: PageElement | null = start; at; at = above(at)) {
      const known = facts.known(at);
      if (known) {
        known.headingWords = undefined;
        known.lastHeading = undefined;
        known.headingsBehind = undefined;
        known.wordedAhead = undefined;
      }
      if (!isUnseen || isHidden(at)) {
        const isPartChanged = !below || !isBlockTag(nameOf(below));
        if (isUnseen && isDrawing(at)) isPlace = true;
        if (isPartChanged && !isUnseen) found.partsChanged(at, known?.parts);
        if (known) {
          if (isPartChanged) known.parts = undefined;
          known.layout = undefined;
          known.line = undefined;
          if (!isUnseen) found.touched(known);
        }
      }
      if (worded.has(at) || (isUnseen && wordedSeen.has(at))) return;
      worded.add(at);
      below = at;
    }
  };

  const eachKnown = (top: PageElement, visit: (element: PageElement) => void): void => {
    const waiting = [top];
    for (let at = waiting.pop(); at; at = waiting.pop()) {
      const known = facts.known(at);
      if (!known) continue;
      found.touched(known);
      waiting.push(...Array.from(at.children));
      visit(at);
    }
  };

  const childrenChanged = ({ target, addedNodes, removedNodes }: PageChange): void => {
    if (!isElementNode(target)) return;
    const removed = Array.from(removedNodes).filter(isElementNode);
    const isElementMoved = removed.length > 0 || Array.from(addedNodes).some(isElementNode);
    for (const element of removed) {
      eachKnown(element, facts.drop);
      found.cameAnew(element);
    }
    if (!isInside(target)) return;
    if (!isElementMoved && [...Array.from(addedNodes), ...Array.from(removedNodes)].every(({ nodeType }) => nodeType === COMMENT_NODE)) return;
    const known = facts.known(target);
    if (known && isElementMoved) {
      known.children = undefined;
      known.inner = undefined;
      known.family = undefined;
    }
    forgetWords(target);
    if (!isElementMoved) return;
    isMoved = true;
    if (!isHidden(target)) isStructure = true;
    forgetNamed(target);
  };

  const roleChanged = (element: PageElement): void => {
    eachKnown(element, () => undefined);
    const known = facts.known(element);
    if (known) {
      known.skipped = undefined;
      known.drawing = undefined;
    }
    hidden.clear();
    wordedSeen.clear();
    wordedUnseen.clear();
    found.cameAnew(element);
    const parent = above(element);
    if (!parent) return;
    const around = facts.known(parent);
    if (around) {
      around.inner = undefined;
      around.family = undefined;
    }
    forgetWords(parent);
    forgetDrawing(element);
    isMoved = true;
    isStructure = true;
    forgetNamed(parent);
  };

  const namesChanged = (element: PageElement): void => {
    const known = facts.known(element);
    if (known) known.names = undefined;
    forgetNamed(element);
    isPlace = true;
  };

  const attributeChanged = (element: PageElement, name: string): void => {
    const use = useOfAttribute(name, element);
    if (use === "role") roleChanged(element);
    else if (use === "name") {
      namesChanged(element);
      forgetDrawing(element);
    }
    else if (use === "signature") forgetSignature(element);
    else if (use === "drawing") {
      forgetSignature(element);
      forgetDrawing(element);
    }
    if (name === "class" && element.getAttribute(CHOICE_MARKUP.NAME_ATTR) !== null) namesChanged(element);
  };

  for (const change of changes) {
    if (change.type === "childList") childrenChanged(change);
    const holder = holderOf(change.target);
    if (!holder || !isInside(holder)) continue;
    if (countsAsChange(change)) isCounted = true;
    forgetWritten(holder);
    if (change.type === "attributes") {
      if (change.attributeName !== null) attributeChanged(holder, change.attributeName);
    } else if (change.type !== "childList" && change.target.nodeType !== COMMENT_NODE) forgetWords(holder);
  }
  return { isCounted, isMoved, isStructure, isSignature, isPlace };
}
