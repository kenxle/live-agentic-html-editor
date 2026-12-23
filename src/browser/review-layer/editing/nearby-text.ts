/*
 * read-when: The bar takes a place where there is text.
 */

import { isInsideOverlay } from "../../../contract/markers.ts";

export const TEXTS_LOOKED_AT = 200 as const;

const SHOW_TEXT = 4;
const ELEMENT_NODE = 1;

interface Line {
  readonly top: number;
  readonly bottom: number;
}

function isElement(node: Node): node is Element {
  return node.nodeType === ELEMENT_NODE;
}

function boxesOf(text: Node): DOMRectList | null {
  const parent = text.parentElement;
  if (!/\S/.test(text.nodeValue ?? "") || !parent || isInsideOverlay(parent)) return null;
  const range = parent.ownerDocument.createRange();
  range.selectNodeContents(text);
  return range.getClientRects();
}

function nearest(
  from: Element,
  step: (walker: TreeWalker) => Node | null,
  isSkipped: (text: Node) => boolean,
  pick: (box: DOMRect, best: number | null) => number | null
): number | null {
  const walker = from.ownerDocument.createTreeWalker(from.ownerDocument.body, SHOW_TEXT);
  walker.currentNode = from;
  let looked = 0;
  for (let node = step(walker); node && looked < TEXTS_LOOKED_AT; node = step(walker)) {
    if (isSkipped(node)) continue;
    looked += 1;
    let best: number | null = null;
    for (const box of boxesOf(node) ?? []) {
      if (box.width || box.height) best = pick(box, best);
    }
    if (best !== null) return best;
  }
  return null;
}

export function textBottomAbove(first: Element, edge: number): number | null {
  return nearest(
    first,
    (walker) => walker.previousNode(),
    () => false,
    (box, best) => (box.bottom <= edge + 1 && (best === null || box.bottom > best) ? box.bottom : best)
  );
}

export function textTopBelow(last: Element, edge: number): number | null {
  return nearest(
    last,
    (walker) => walker.nextNode(),
    (node) => last.contains(node),
    (box, best) => (box.top >= edge - 1 && (best === null || box.top < best) ? box.top : best)
  );
}

export function caretLine(range: Range | null, view: Window): Line | null {
  if (!range) return null;
  const rects = range.getClientRects();
  for (let at = rects.length - 1; at >= 0; at -= 1) {
    const rect = rects[at];
    if (rect?.height) return { top: rect.top, bottom: rect.bottom };
  }
  let node: Node = range.startContainer;
  const child = isElement(node) ? node.childNodes[range.startOffset] : undefined;
  if (child && isElement(child)) node = child;
  let element = isElement(node) ? node : node.parentElement;
  while (element && element !== element.ownerDocument.body && view.getComputedStyle(element).display.startsWith("inline")) {
    element = element.parentElement;
  }
  const box = element?.getBoundingClientRect();
  return box && (box.height || box.width) ? { top: box.top, bottom: box.bottom } : null;
}
