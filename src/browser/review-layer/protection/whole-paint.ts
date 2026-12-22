/*
 * read-when: A comment washes a whole section, or a wash is refused that should show.
 */

import type { TextSourceNode } from "../../../domain/block-text.ts";
import { normalizeText } from "../../../domain/text.ts";
import { isContainerOfBlocks } from "../anchoring/describe.ts";
import { wordsOf } from "../anchoring/element-readers.ts";
import type { PageElement } from "../anchoring/page-element.ts";

export interface SpanningRange {
  readonly startContainer: TextSourceNode;
  readonly endContainer: object;
  readonly startOffset: number;
  readonly endOffset: number;
}

const ELEMENT_NODE = 1;
const MAX_TEXT_RATIO = 2;

function isElement(node: TextSourceNode): node is PageElement {
  return node.nodeType === ELEMENT_NODE;
}

export function refusesWholeElement(element: PageElement, quote: string | null | undefined): boolean {
  if (typeof quote !== "string") return false;
  const tooLong = wordsOf(element).length > normalizeText(quote).length * MAX_TEXT_RATIO;
  return tooLong && isContainerOfBlocks(element);
}

export function refusesWholePaint(range: Range | SpanningRange, quote: string | null | undefined): boolean {
  const start: TextSourceNode = range.startContainer;
  if (start !== range.endContainer || !isElement(start)) return false;
  if (range.startOffset !== 0 || range.endOffset !== start.childNodes.length) return false;
  return refusesWholeElement(start, quote);
}
