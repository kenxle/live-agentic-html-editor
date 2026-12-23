/*
 * read-when: The bar covers the text, or the page scrolls wrongly while writing.
 */

import type { Edges } from "../review/box-place.ts";
import type { Viewport } from "../review/box-size.ts";

export const BAR_ROOM = 40 as const;
export const BAR_GAP = 4 as const;
export const FRAME_PAD = 6 as const;
export const LINE_HALF = 14 as const;

const SIDE_MARGIN = 8;
const ROOM_SHARE = 0.45;
const REVEAL_MARGIN = 24;

export interface BarFacts {
  readonly viewport: Viewport;
  readonly frame: Edges;
  readonly barHeight: number;
  readonly textAbove: number | null;
  readonly textBelow: number | null;
  readonly caretLine: Pick<Edges, "top" | "bottom"> | null;
}
export interface BarSpot {
  readonly left: number;
  readonly top: number | null;
  readonly bottom: number | null;
  readonly side: "above" | "below";
}

function topBelow(facts: BarFacts): number {
  const { frame, barHeight, textBelow, caretLine, viewport } = facts;
  const spaceBelow = textBelow === null ? Infinity : textBelow - frame.bottom;
  const skip = spaceBelow >= LINE_HALF * 2 + barHeight + BAR_GAP * 3 ? LINE_HALF * 2 + BAR_GAP : 0;
  const top = Math.max(0, Math.min(frame.bottom + BAR_GAP + skip, viewport.height - barHeight - BAR_GAP));
  const coversCaret = caretLine !== null && caretLine.top < top + barHeight + BAR_GAP && caretLine.bottom + BAR_GAP > top;
  if (!coversCaret) return top;
  return caretLine.top >= barHeight + BAR_GAP * 3 ? BAR_GAP : caretLine.bottom + BAR_GAP;
}

export function barSpotFor(facts: BarFacts): BarSpot {
  const { frame, barHeight, textAbove, viewport } = facts;
  const left = Math.round(Math.max(SIDE_MARGIN, frame.left));
  if (frame.top - Math.max(0, textAbove ?? 0) >= barHeight + BAR_GAP * 2) {
    return { side: "above", left, top: null, bottom: Math.round(viewport.height - (frame.top - BAR_GAP)) };
  }
  return { side: "below", left, top: Math.round(topBelow(facts)), bottom: null };
}

export function scrollToReveal(line: Pick<Edges, "top" | "bottom">, viewportHeight: number, barHeight: number): number {
  const limit = viewportHeight - barHeight - BAR_GAP * 2 - REVEAL_MARGIN;
  if (line.bottom > limit) return line.bottom - limit;
  return line.top < 0 ? line.top - REVEAL_MARGIN : 0;
}

export function roomWanted(viewportHeight: number): number {
  return Math.round(Math.max(viewportHeight * ROOM_SHARE, BAR_ROOM + BAR_GAP * 2 + REVEAL_MARGIN * 3));
}
