/*
 * read-when: Writing to a node of the rail.
 */

import type { MakeElement } from "./turn.ts";

export interface TextHolder {
  textContent: string | null;
}
export interface AttributeHolder {
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
}
export interface Hideable {
  hidden: boolean | string;
}
export interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}
export interface Details {
  readonly node: HTMLDetailsElement;
  fill(lines: readonly (string | null | undefined)[]): void;
}

export function maker(doc: Document): MakeElement {
  return (tag, className, text) => {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
}

export function setText(node: TextHolder, text: string): boolean {
  if (node.textContent === text) return false;
  node.textContent = text;
  return true;
}

export function setAttribute(node: AttributeHolder, name: string, value: string | null): boolean {
  if (node.getAttribute(name) === value) return false;
  if (value === null) node.removeAttribute(name);
  else node.setAttribute(name, value);
  return true;
}

export function setHidden(node: Hideable, hidden: boolean): boolean {
  if (node.hidden === hidden) return false;
  node.hidden = hidden;
  return true;
}

export function boxOf(node: { getBoundingClientRect(): Box }): Box {
  const { x, y, width, height } = node.getBoundingClientRect();
  return { x, y, width, height };
}

export function createDetails(doc: Document): Details {
  const node = doc.createElement("details");
  node.className = "details";
  node.appendChild(maker(doc)("summary", "details__label", "Details"));
  return {
    node,
    fill: (lines) => {
      while (node.children.length > 1) node.lastElementChild?.remove();
      const said = lines.filter((line) => line !== null && line !== undefined && line !== "");
      for (const line of said) node.appendChild(maker(doc)("div", "details__line", line ?? ""));
      node.hidden = said.length === 0;
    }
  };
}
