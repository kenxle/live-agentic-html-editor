/*
 * read-when: A press between two blocks ends the edit in place of starting to write there, or starts it twice.
 */

import { isInsideOverlay } from "../../../contract/markers.ts";
import { gapAt } from "./gap-finder.ts";
import { isOnScrollbar } from "./page-events.ts";

export interface GapPress {
  pressed: (event: MouseEvent) => boolean;
  takesClick: () => boolean;
}

export function createGapPress(options: {
  readonly document: Document;
  readonly window: Window;
  readonly isWanted: () => boolean;
  readonly write: (after: Element) => void;
}): GapPress {
  const { document: page, window: view, isWanted, write } = options;
  let heldAt: { readonly x: number; readonly y: number } | null = null;
  let isClickTaken = false;

  const gapUnder = (event: MouseEvent): Element | null => {
    const { target, clientX, clientY, button } = event;
    if (!isWanted() || button !== 0 || !(target instanceof Element)) return null;
    if (isInsideOverlay(target) || isOnScrollbar(event, page, view)) return null;
    const block = gapAt(page, clientX, clientY, { strict: true })?.block ?? null;
    return target.contains(block) ? block : null;
  };

  return {
    pressed: (event) => {
      const isSecondEvent = event.type === "mousedown" && heldAt?.x === event.clientX && heldAt.y === event.clientY;
      heldAt = null;
      if (isSecondEvent) {
        event.preventDefault();
        return true;
      }
      isClickTaken = false;
      const block = gapUnder(event);
      if (!block) return false;
      event.preventDefault();
      isClickTaken = true;
      if (event.type === "pointerdown") heldAt = { x: event.clientX, y: event.clientY };
      write(block);
      return true;
    },
    takesClick: () => {
      const was = isClickTaken;
      isClickTaken = false;
      return was;
    }
  };
}
