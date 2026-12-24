/*
 * read-when: Focus comes back to the page, from the bar, a comment or the rail, and the caret is not where it was.
 */

import { isInsideOverlay } from "../../../contract/markers.ts";
import { blockFor } from "../anchoring/selection.ts";
import { liveRange } from "./edit-caret.ts";

export interface PageCaret {
  note: () => void;
  last: () => Range | null;
}

export function isNode(value: unknown): value is Node {
  return typeof value === "object" && value !== null && "nodeType" in value;
}

export function isFocusable(element: Element | null): element is Element & HTMLOrSVGElement {
  return element !== null && "focus" in element;
}

export function onPageOnly<Ev extends Event>(handle: (event: Ev) => void): (event: Ev) => void {
  return (event) => {
    if (!isInsideOverlay(isNode(event.target) ? event.target : null)) handle(event);
  };
}

export function pageBlockOf({ startContainer }: Range): Element | null {
  const element = startContainer instanceof Element ? startContainer : startContainer.parentElement;
  return blockFor(element) ?? element;
}

function isOnPage({ startContainer, startOffset }: Range, page: Document): boolean {
  const element = startContainer instanceof Element ? startContainer : startContainer.parentElement;
  const isBesideOverlay = isInsideOverlay(startContainer.childNodes[startOffset] ?? null);
  return page.body.contains(element) && !isInsideOverlay(element) && !isBesideOverlay;
}

export function createPageCaret(view: Window | null): PageCaret {
  let last: Range | null = null;
  return {
    note: () => {
      const range = view && liveRange(view);
      if (range && isOnPage(range, view.document)) last = range.cloneRange();
    },
    last: () => last
  };
}
