/*
 * read-when: An element does not fit the anchor engine's types.
 */

import type { TextSourceNode } from "../../../domain/block-text.ts";

export interface PageAttribute {
  readonly name: string;
  readonly value: string;
}
export interface DocumentOf<E> {
  readonly body: NoInfer<E> | null;
  readonly firstElementChild: E | null;
}
export interface PageElement extends TextSourceNode {
  readonly tagName: string;
  readonly localName: string;
  readonly textContent: string | null;
  readonly parentElement: PageElement | null;
  readonly children: ArrayLike<PageElement>;
  readonly childNodes: ArrayLike<TextSourceNode>;
  readonly attributes: ArrayLike<PageAttribute>;
  readonly ownerDocument: DocumentOf<PageElement>;
  getAttribute(name: string): string | null;
  setAttribute?(name: string, value: string): void;
}
export interface TreeElement<E> extends PageElement {
  readonly parentElement: (NoInfer<E> & PageElement) | null;
  readonly children: ArrayLike<E & TreeElement<E>>;
}
export type PageRoot = PageElement | DocumentOf<PageElement>;
export type TreeScope<E> = NoInfer<E> & TreeElement<E>;
export type TreeRoot<E> = TreeScope<E> | DocumentOf<E & TreeElement<E>>;

const LAHE_CLASS = "lahe-";

export function tagOf(element: PageElement): string {
  return element.tagName.toLowerCase();
}

export function classesOf(element: PageElement): readonly string[] {
  const tokens = (element.getAttribute("class") ?? "").split(/\s+/);
  return [...new Set(tokens.filter((token) => token !== "" && !token.startsWith(LAHE_CLASS)))];
}

export function isInside<E extends PageElement>(scope: TreeScope<E>, node: PageElement): node is E & TreeElement<E> {
  let current: PageElement | null = node;
  while (current) {
    if (current === scope) return true;
    current = current.parentElement;
  }
  return false;
}
