/*
 * read-when: A comment box opens over its passage, the rail or the edit bar.
 */

import { RAIL_ALLOWANCE_PROP, SURFACE_ID } from "../protection/surface-names.ts";
import { BOX_WIDTH } from "./box-size.ts";
import type { Corner, Viewport } from "./box-size.ts";

export interface Edges {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}
export interface PlaceFacts {
  readonly passage: Edges | null;
  readonly columnRight: number | null;
  readonly editBar: Edges | null;
  readonly railRoom: number;
  readonly viewport: Viewport;
}
export const RAIL_ROOM_DEFAULT = 340 as const;

const MARGIN = 16;
const GUTTER_GAP = 14;
const BELOW_GAP = 10;
const UNPLACED = 24;
const HEIGHT_ESTIMATE = 180;

function beside(facts: PlaceFacts, rightLimit: number): Corner {
  const { passage, columnRight } = facts;
  if (!passage) return { top: UNPLACED, left: UNPLACED };
  if (columnRight !== null && columnRight + GUTTER_GAP <= rightLimit) {
    return { top: passage.top, left: columnRight + GUTTER_GAP };
  }
  return { top: passage.bottom + BELOW_GAP, left: passage.left };
}

function clearOf(bar: Edges | null, corner: Corner): number {
  if (!bar) return corner.top;
  const overlapsX = corner.left < bar.right && bar.left < corner.left + BOX_WIDTH;
  const overlapsY = corner.top < bar.bottom && bar.top < corner.top + HEIGHT_ESTIMATE;
  return overlapsX && overlapsY ? bar.bottom + BELOW_GAP : corner.top;
}

export function cornerFor(facts: PlaceFacts): Corner {
  const { viewport, passage } = facts;
  const rightLimit = Math.max(MARGIN, viewport.width - BOX_WIDTH - MARGIN - facts.railRoom);
  const wanted = beside(facts, rightLimit);
  const left = Math.max(MARGIN, Math.min(wanted.left, rightLimit));
  let top = wanted.top;
  if (top > viewport.height - HEIGHT_ESTIMATE) {
    top = Math.max(MARGIN, (passage ? passage.top : viewport.height) - HEIGHT_ESTIMATE);
  }
  top = Math.max(MARGIN, top);
  return { top: clearOf(facts.editBar, { top, left }), left };
}

export function railRoomOf(page: Document | null, view: Window | null): number {
  const host = page?.getElementById(SURFACE_ID);
  if (!host || !view) return RAIL_ROOM_DEFAULT;
  const room = parseFloat(view.getComputedStyle(host).getPropertyValue(RAIL_ALLOWANCE_PROP));
  return Number.isFinite(room) && room >= 0 ? room : RAIL_ROOM_DEFAULT;
}

function isElement(node: Node): node is Element {
  return node.nodeType === 1;
}

function elementAround(range: Range): Element | null {
  const node = range.commonAncestorContainer;
  return isElement(node) ? node : node.parentElement;
}

function barIn(surface: ShadowRoot): Edges | null {
  const bar = surface.querySelector<HTMLElement>(".lahe-edit-bar");
  if (!bar || bar.style.display === "none") return null;
  const box = bar.getBoundingClientRect();
  return box.width && box.height ? box : null;
}

export function placeBeside(box: HTMLElement, range: Range | null, surface: ShadowRoot, view: Window): void {
  const passage = range?.getBoundingClientRect() ?? null;
  const around = range ? elementAround(range) : null;
  const columnRight = passage ? Math.max(passage.right, around?.getBoundingClientRect().right ?? passage.right) : null;
  const corner = cornerFor({
    passage,
    columnRight,
    editBar: barIn(surface),
    railRoom: railRoomOf(box.ownerDocument, view),
    viewport: { width: view.innerWidth, height: view.innerHeight }
  });
  box.style.top = String(Math.round(corner.top)) + "px";
  box.style.left = String(Math.round(corner.left)) + "px";
}
