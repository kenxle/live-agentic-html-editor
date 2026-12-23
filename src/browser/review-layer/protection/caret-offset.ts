/*
 * read-when: The caret lands in the wrong place after a redraw.
 */

import { currentRange } from "../anchoring/selection.ts";

export interface TextSpot {
  readonly start: number;
  readonly end: number;
}

interface NodeSpot {
  readonly node: Node;
  readonly offset: number;
}

const SHOW_TEXT = 4;

function lengthOf(text: Node): number {
  return text.nodeValue?.length ?? 0;
}

function textNodesIn(element: Element): Node[] {
  const walker = element.ownerDocument.createTreeWalker(element, SHOW_TEXT);
  const found: Node[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) found.push(node);
  return found;
}

function isBeforeSpot(text: Node, node: Node, offset: number): boolean {
  const next = node.childNodes[offset];
  if (next) return (next.compareDocumentPosition(text) & Node.DOCUMENT_POSITION_PRECEDING) !== 0;
  return node.contains(text) || (node.compareDocumentPosition(text) & Node.DOCUMENT_POSITION_PRECEDING) !== 0;
}

export function offsetWithin(element: Element, node: Node, offset: number): number | null {
  if (!element.contains(node)) return null;
  let total = 0;
  for (const text of textNodesIn(element)) {
    if (text === node) return total + offset;
    if (!isBeforeSpot(text, node, offset)) return total;
    total += lengthOf(text);
  }
  return total;
}

export function textLengthOf(element: Element): number {
  return textNodesIn(element).reduce((total, text) => total + lengthOf(text), 0);
}

export function liveCaretIn(element: Element): TextSpot | null {
  const range = currentRange();
  if (!range) return null;
  const start = offsetWithin(element, range.startContainer, range.startOffset);
  if (start === null) return null;
  return { start, end: offsetWithin(element, range.endContainer, range.endOffset) ?? start };
}

function nodeSpotAt(texts: readonly Node[], offset: number): NodeSpot | null {
  let left = offset;
  let last: NodeSpot | null = null;
  for (const node of texts) {
    const length = lengthOf(node);
    if (left <= length) return { node, offset: left };
    left -= length;
    last = { node, offset: length };
  }
  return last;
}

export function placeCaret(element: Element, spot: TextSpot): boolean {
  const texts = textNodesIn(element);
  const atStart = spot.start === 0 ? { node: element, offset: 0 } : null;
  const start = nodeSpotAt(texts, spot.start) ?? atStart;
  const selection = element.ownerDocument.defaultView?.getSelection();
  if (!start || !selection) return false;
  const end = nodeSpotAt(texts, spot.end) ?? start;
  const range = element.ownerDocument.createRange();
  range.setStart(start.node, start.offset);
  range.setEnd(end.node, end.offset);
  selection.removeAllRanges();
  selection.addRange(range);
  return true;
}

function canFocus(element: Element): element is HTMLElement {
  return "focus" in element;
}

export function focusOn(element: Element, options?: FocusOptions): void {
  if (canFocus(element)) element.focus(options);
}
