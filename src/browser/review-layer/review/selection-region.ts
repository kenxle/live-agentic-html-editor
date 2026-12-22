/*
 * read-when: A comment on a selection is tied to the wrong element, or to the whole page.
 */

import { isBlockTag } from "../../../domain/html-syntax.ts";
import { isSkipped } from "../anchoring/page-tree.ts";

export const WHOLE_SELECTION_SHARE = 0.9;

interface Ends {
  readonly first: Text;
  readonly last: Text;
}

function isTextNode(node: Node): node is Text {
  return node.nodeType === 3;
}

function isElementNode(node: Node | null): node is Element {
  return node?.nodeType === 1;
}

function followingSubtree(node: Node): Node | null {
  let current: Node | null = node;
  while (current) {
    if (current.nextSibling) return current.nextSibling;
    current = current.parentNode;
  }
  return null;
}

function following(node: Node): Node | null {
  return node.firstChild ?? followingSubtree(node);
}

function preceding(node: Node): Node | null {
  if (!node.previousSibling) return node.parentNode;
  let current = node.previousSibling;
  while (current.lastChild) current = current.lastChild;
  return current;
}

function selectedPart(node: Text, range: Range): string {
  const from = node === range.startContainer ? range.startOffset : 0;
  const to = node === range.endContainer ? range.endOffset : node.data.length;
  return node.data.slice(from, to);
}

function isSelectedText(node: Node, range: Range): node is Text {
  return isTextNode(node) && /\S/.test(selectedPart(node, range));
}

function startNodeOf(range: Range): Node | null {
  const { startContainer, startOffset } = range;
  if (isTextNode(startContainer)) return startContainer;
  return startContainer.childNodes[startOffset] ?? followingSubtree(startContainer);
}

function stopNodeOf(range: Range): Node | null {
  const { endContainer, endOffset } = range;
  if (isTextNode(endContainer)) return followingSubtree(endContainer);
  return endContainer.childNodes[endOffset] ?? followingSubtree(endContainer);
}

function lastNodeOf(range: Range): Node | null {
  const { endContainer, endOffset } = range;
  if (isTextNode(endContainer)) return endContainer;
  if (endOffset === 0) return preceding(endContainer);
  let current = endContainer.childNodes[endOffset - 1] ?? null;
  while (current?.lastChild) current = current.lastChild;
  return current;
}

function selectedEnds(range: Range): Ends | null {
  const stop = stopNodeOf(range);
  let node = startNodeOf(range);
  while (node && node !== stop && !isSelectedText(node, range)) node = following(node);
  if (!node || node === stop || !isSelectedText(node, range)) return null;
  const first = node;
  let back = lastNodeOf(range);
  while (back && back !== first && !isSelectedText(back, range)) back = preceding(back);
  return { first, last: back && isTextNode(back) ? back : first };
}

function elementAround(node: Node | null): Element | null {
  let current = node;
  while (current && !isElementNode(current)) current = current.parentNode;
  return current && isElementNode(current) ? current : null;
}

function innermostBlockOf(node: Node): Element | null {
  let element = elementAround(node);
  while (element) {
    if (isBlockTag(element.tagName.toLowerCase())) return element;
    element = element.parentElement;
  }
  return null;
}

function skippedAncestor(node: Node, holder: Element): Element | null {
  let outermost: Element | null = null;
  let current = node.parentNode;
  while (current && current !== holder && isElementNode(current)) {
    if (isSkipped(current)) outermost = current;
    current = current.parentNode;
  }
  return outermost;
}

function countedChars(text: string): number {
  return text.replace(/\s+/g, "").length;
}

function countBetween(from: Node | null, stop: Node | null, count: (node: Text) => boolean): void {
  let node = from;
  while (node && node !== stop) {
    if (isElementNode(node) && isSkipped(node)) {
      node = followingSubtree(node);
      continue;
    }
    if (isTextNode(node) && !count(node)) return;
    node = following(node);
  }
}

function selectsNearlyAllOf(range: Range, holder: Element, ends: Ends): boolean {
  const skippedFirst = skippedAncestor(ends.first, holder);
  const skippedLast = skippedAncestor(ends.last, holder);
  const from = skippedFirst ? followingSubtree(skippedFirst) : ends.first;
  const to = skippedLast ?? followingSubtree(ends.last);
  let selected = 0;
  if (!skippedFirst || skippedFirst !== skippedLast) {
    countBetween(from, to, (node) => {
      selected += countedChars(selectedPart(node, range));
      return true;
    });
  }
  if (selected === 0) return false;

  let outside = 0;
  const stillNearlyAll = (): boolean => selected >= (selected + outside) * WHOLE_SELECTION_SHARE;
  const countOutside = (text: string): boolean => {
    outside += countedChars(text);
    return stillNearlyAll();
  };
  if (!skippedFirst && ends.first === range.startContainer) countOutside(ends.first.data.slice(0, range.startOffset));
  if (!skippedLast && ends.last === range.endContainer) countOutside(ends.last.data.slice(range.endOffset));
  const after = skippedLast ?? ends.last;
  const end = followingSubtree(holder);
  if (stillNearlyAll()) countBetween(holder.firstChild, skippedFirst ?? ends.first, (node) => countOutside(node.data));
  if (stillNearlyAll()) countBetween(followingSubtree(after), end, (node) => countOutside(node.data));
  return stillNearlyAll();
}

export function selectionElementOf(range: Range | null | undefined): Element | null {
  if (!range) return null;
  const ends = selectedEnds(range);
  if (!ends) return elementAround(range.commonAncestorContainer);
  const tight = ends.first.ownerDocument.createRange();
  tight.setStart(ends.first, 0);
  tight.setEnd(ends.last, 0);
  const holder = elementAround(tight.commonAncestorContainer);
  if (!holder) return null;
  const firstBlock = innermostBlockOf(ends.first);
  const lastBlock = innermostBlockOf(ends.last);
  if (firstBlock && lastBlock && firstBlock !== lastBlock && !firstBlock.contains(lastBlock)) {
    return selectsNearlyAllOf(range, holder, ends) ? holder : firstBlock;
  }
  return holder;
}
