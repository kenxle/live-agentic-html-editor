/*
 * read-when: An edit in a list item or a table cell is not put back after a redraw.
 */

import { focusOn, liveCaretIn, placeCaret, textLengthOf } from "./caret-offset.ts";
import type { TextSpot } from "./caret-offset.ts";

export interface BlockSnapshot {
  readonly kind: "block";
  readonly html: string;
  readonly text: string;
  readonly attributes: ReadonlyMap<string, string>;
  readonly caret: TextSpot | null;
}

const SURFACE_ATTRIBUTES = ["contenteditable", "spellcheck", "autocorrect", "autocapitalize", "tabindex", "role"] as const;

function surfaceOf(element: Element): ReadonlyMap<string, string> {
  const found = new Map<string, string>();
  for (const name of SURFACE_ATTRIBUTES) {
    const value = element.getAttribute(name);
    if (value !== null) found.set(name, value);
  }
  return found;
}

export function takeBlockSnapshot(element: Element): BlockSnapshot {
  return {
    kind: "block",
    html: element.innerHTML,
    text: element.textContent,
    attributes: surfaceOf(element),
    caret: liveCaretIn(element)
  };
}

export function blockIsWhole(snapshot: BlockSnapshot, element: Element): boolean {
  return element.isConnected && element.textContent === snapshot.text;
}

export function putBlockBack(snapshot: BlockSnapshot, element: Element): boolean {
  element.innerHTML = snapshot.html;
  for (const [name, value] of snapshot.attributes) {
    if (element.getAttribute(name) !== value) element.setAttribute(name, value);
  }
  focusOn(element);
  if (snapshot.caret === null) return true;
  return textLengthOf(element) > 0 && placeCaret(element, snapshot.caret);
}
