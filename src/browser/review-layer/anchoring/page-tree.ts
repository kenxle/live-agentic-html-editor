/*
 * read-when: Changing which elements the anchor engine may look at, or where its search starts.
 */

import { AUTHOR_REGION_ATTR, isToolNode } from "../../../contract/markers.ts";
import type { TextSourceNode } from "../../../domain/block-text.ts";
import { tagOf } from "./page-element.ts";
import type { DocumentOf, PageElement, PageRoot, TreeScope } from "./page-element.ts";

export const SKIP_TAGS: {
  readonly script: 1;
  readonly style: 1;
  readonly template: 1;
  readonly noscript: 1;
  readonly head: 1;
  readonly link: 1;
  readonly meta: 1;
  readonly title: 1;
  readonly iframe: 1;
  readonly object: 1;
  readonly embed: 1;
  readonly svg: 1;
  readonly canvas: 1;
} = {
  script: 1,
  style: 1,
  template: 1,
  noscript: 1,
  head: 1,
  link: 1,
  meta: 1,
  title: 1,
  iframe: 1,
  object: 1,
  embed: 1,
  svg: 1,
  canvas: 1
};

const DRAWING_TAGS: ReadonlySet<string> = new Set(["svg", "canvas"]);
const ELEMENT_NODE = 1;

export function isSkipped(node: TextSourceNode): boolean {
  if (node.nodeType !== ELEMENT_NODE || node.tagName === undefined) return true;
  return Object.hasOwn(SKIP_TAGS, node.tagName.toLowerCase()) || isToolNode(node);
}

export function isDrawing(element: PageElement): boolean {
  return DRAWING_TAGS.has(tagOf(element)) && !isToolNode(element);
}

export function scopeOf<E extends PageElement>(root: E | DocumentOf<E> | null | undefined): E | null {
  if (!root) return null;
  if ("tagName" in root) return root;
  return root.body ?? root.firstElementChild ?? null;
}

export function scopeFor(element: PageElement, root: PageRoot | null | undefined): PageElement {
  const named = scopeOf(root) ?? element.ownerDocument.body;
  if (named) return named;
  let top = element;
  while (top.parentElement) top = top.parentElement;
  return top;
}

export function eachElement<E extends PageElement>(scope: TreeScope<E>, visit: (element: E) => void): void {
  for (const child of Array.from(scope.children)) {
    const drawing = isDrawing(child);
    if (!drawing && isSkipped(child)) continue;
    visit(child);
    if (!drawing) eachElement<E>(child, visit);
  }
}

export function authorNameOf(element: PageElement): string | null {
  return element.getAttribute(AUTHOR_REGION_ATTR);
}
