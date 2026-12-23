/*
 * read-when: The pill shows during a drag, does not show, or does not go away.
 */

import { isInsideOverlay } from "../../../contract/markers.ts";
import type { SelectionPill } from "./selection-pill.ts";

export const POPOVER_DELAY_MS = 150 as const;

export interface OfferClock {
  setTimeout(run: () => void, ms: number): number;
  clearTimeout(timer: number): void;
}
export interface OfferedSelection {
  readonly range: Range;
  readonly upward: boolean;
}
export interface PillOffer {
  selectionMoved: () => void;
  pressed: () => void;
  released: () => void;
  pointerMoved: (buttons: number) => void;
  withdraw: () => void;
  reset: () => void;
}

function isElement(node: Node): node is Element {
  return node.nodeType === 1;
}

function draggedUpward(page: Document, selection: Selection): boolean {
  const { anchorNode, focusNode, anchorOffset, focusOffset } = selection;
  if (!anchorNode || !focusNode) return false;
  try {
    const anchor = page.createRange();
    anchor.setStart(anchorNode, anchorOffset);
    anchor.setEnd(anchorNode, anchorOffset);
    return anchor.comparePoint(focusNode, focusOffset) < 0;
  } catch {
    return false;
  }
}

export function offeredSelection(page: Document, view: Window): OfferedSelection | null {
  const selection = view.getSelection();
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null;
  if (!selection.toString().trim()) return null;
  const range = selection.getRangeAt(0);
  const node = range.commonAncestorContainer;
  const element = isElement(node) ? node : node.parentElement;
  if (!element || isInsideOverlay(element) || element.closest("[contenteditable='true']")) return null;
  return { range, upward: draggedUpward(page, selection) };
}

export function createPillOffer(options: {
  readonly clock: OfferClock;
  readonly pill: Pick<SelectionPill, "show" | "hide" | "isShown" | "setDragging">;
  readonly isSelected: () => boolean;
  readonly offered: () => OfferedSelection | null;
  readonly isBusy: () => boolean;
}): PillOffer {
  const { clock, pill } = options;
  let held = false;
  let timer: number | null = null;

  const stopWaiting = (): void => {
    if (timer !== null) clock.clearTimeout(timer);
    timer = null;
  };

  const withdraw = (): void => {
    stopWaiting();
    if (pill.isShown()) pill.hide();
  };

  const offer = (): void => {
    timer = null;
    const found = options.isBusy() ? null : options.offered();
    if (found) pill.show(found.range, found.upward);
    else withdraw();
  };

  const selectionMoved = (): void => {
    if (!options.isSelected() || options.isBusy()) {
      withdraw();
      return;
    }
    stopWaiting();
    if (!held) timer = clock.setTimeout(offer, POPOVER_DELAY_MS);
  };

  const hold = (next: boolean): void => {
    held = next;
    pill.setDragging(next);
  };

  const released = (): void => {
    if (!held) return;
    hold(false);
    selectionMoved();
  };

  return {
    selectionMoved,
    pressed: () => {
      hold(true);
      withdraw();
    },
    released,
    pointerMoved: (buttons) => {
      if (buttons === 0) released();
    },
    withdraw,
    reset: () => {
      hold(false);
      withdraw();
    }
  };
}
