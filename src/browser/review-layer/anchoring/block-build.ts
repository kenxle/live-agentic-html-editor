/*
 * read-when: Building a block element from a record's tag and markup, or changing an element's tag in place.
 */

import { NOT_BOLD_TAG, NOT_ITALIC_TAG } from "../../../domain/formatting.ts";
import { cleanBlock, isWritableBlockTag } from "../../../domain/run-blocks.ts";

export interface BuildDocument<E, T> {
  createElement(tagName: string): E;
  createTextNode(data: string): T;
}
export interface BuildElement<E, T> {
  appendChild(child: E | T): unknown;
}

export interface SwapElement<E extends SwapElement<E, C>, C> {
  readonly nodeType: number;
  readonly tagName: string;
  readonly attributes: ArrayLike<{ readonly name: string; readonly value: string }>;
  readonly firstChild: C | null;
  readonly parentNode: { replaceChild(next: E, old: E): unknown } | null;
  readonly ownerDocument: { createElement(tagName: string): E };
  setAttribute(name: string, value: string): void;
  appendChild(child: C): unknown;
}

const ELEMENT_NODE = 1;
const BUILT_INLINE: ReadonlyMap<string, string> = new Map<string, string>([
  ["strong", "strong"],
  ["em", "em"],
  ["br", "br"],
  ["li", "li"],
  [NOT_BOLD_TAG, NOT_BOLD_TAG],
  [NOT_ITALIC_TAG, NOT_ITALIC_TAG]
]);
const TAG_SPLIT = /(<\/?[a-z-]+>)/;
const TAG_PART = /^<(\/?)([a-z-]+)>$/;

function decodeText(text: string): string {
  return text.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
}

export function writeBlock<E extends BuildElement<E, T>, T>(tag: string, html: string, doc: BuildDocument<E, T>): E | null {
  const name = tag.toLowerCase();
  if (!isWritableBlockTag(name)) return null;
  const cleaned = cleanBlock(name, html);
  if ("code" in cleaned) return null;
  const parts = cleaned.html.split(TAG_SPLIT).filter((part) => part !== "");
  if (parts.some((part) => isUnbuildable(part))) return null;

  const block = doc.createElement(name);
  const open: E[] = [];
  for (const part of parts) {
    const parent = open[open.length - 1] ?? block;
    const found = TAG_PART.exec(part);
    const inline = BUILT_INLINE.get(found?.[2] ?? "");
    if (found === null || inline === undefined) {
      parent.appendChild(doc.createTextNode(decodeText(part)));
      continue;
    }
    if (found[1] !== "") {
      open.pop();
      continue;
    }
    const child = doc.createElement(inline);
    parent.appendChild(child);
    if (inline !== "br") open.push(child);
  }
  return block;
}

function isUnbuildable(part: string): boolean {
  const name = TAG_PART.exec(part)?.[2];
  return name !== undefined && !BUILT_INLINE.has(name);
}

export function swapTag<E extends SwapElement<E, C>, C>(el: E | null, tag: string): E | null {
  const name = tag.toLowerCase();
  if (!isWritableBlockTag(name) || el === null || el.nodeType !== ELEMENT_NODE || el.parentNode === null) return null;
  if (el.tagName.toLowerCase() === name) return el;
  const next = el.ownerDocument.createElement(name);
  for (const attribute of Array.from(el.attributes)) next.setAttribute(attribute.name, attribute.value);
  while (el.firstChild !== null) next.appendChild(el.firstChild);
  el.parentNode.replaceChild(next, el);
  return next;
}
