/*
 * read-when: "+ Write here" is offered at the wrong place, or hovering is slow.
 */

import { isInsideOverlay } from "../../../contract/markers.ts";
import { isBlockTag } from "../../../domain/html-syntax.ts";
import { leavesAfter } from "../anchoring/blocks.ts";
import type { InsertPoint } from "../anchoring/blocks.ts";
import type { Edges } from "../review/box-place.ts";

export interface PageGap extends Edges {
  readonly block: Element;
  readonly y: number;
}

export const LINE_SLACK = 10 as const;

const STEP = 6;
const COLUMNS: readonly number[] = [0, -20, 20, -40, 40];
const COLUMN_REACH = 40;
const BELOW_REACH = 64;
const BELOW_LINE = 14;
const LIST_TAGS: ReadonlySet<string> = new Set(["ul", "ol"]);

interface Pointer {
  readonly x: number;
  readonly y: number;
  readonly slack: number;
  readonly isStrict: boolean;
}

function leafAfter(body: HTMLElement, from: InsertPoint<Node>, known: Map<Element, boolean>): Element | null {
  return leavesAfter<Node, Element>(body, from, 1, known)[0] ?? null;
}

function visibleAfter(body: HTMLElement, block: Element, known: Map<Element, boolean>): Element | null {
  for (let at = block; ; ) {
    const next = leafAfter(body, { parent: at.parentNode, before: at.nextSibling }, known);
    if (!next || (!isInsideOverlay(next) && next.getClientRects().length > 0)) return next;
    at = next;
  }
}

function blockAround(body: HTMLElement, hit: Element): Element | null {
  let list: Element | null = null;
  let nearest: Element | null = null;
  for (let at: Element | null = hit; at && at !== body; at = at.parentElement) {
    const tag = at.tagName.toLowerCase();
    if (LIST_TAGS.has(tag)) list = at;
    if (!nearest && isBlockTag(tag)) nearest = at;
  }
  return list ?? nearest;
}

function gapUnder(body: HTMLElement, block: Element, pointer: Pointer, known: Map<Element, boolean>): PageGap | null {
  const { x, y, slack, isStrict } = pointer;
  const box = block.getBoundingClientRect();
  if (x < box.left - COLUMN_REACH || x > box.right + COLUMN_REACH) return null;
  const isBelowIt = isStrict ? y > box.bottom : y >= box.bottom - slack;
  if (!isBelowIt) return null;
  const next = visibleAfter(body, block, known)?.getBoundingClientRect();
  if (!next) {
    if (y > box.bottom + BELOW_REACH) return null;
    return { block, y: box.bottom + BELOW_LINE, top: box.bottom, bottom: box.bottom + BELOW_REACH, left: box.left, right: box.right };
  }
  if (next.top < box.bottom - 1 || (isStrict ? y >= next.top : y > next.top + slack)) return null;
  return {
    block,
    y: (box.bottom + next.top) / 2,
    top: box.bottom,
    bottom: next.top,
    left: Math.min(box.left, next.left),
    right: Math.max(box.right, next.right)
  };
}

function elementAt(page: Document, x: number, y: number): Element | null {
  const top = page.elementFromPoint(x, y);
  if (!top || !isInsideOverlay(top)) return top;
  return page.elementsFromPoint(x, y).find((element) => !isInsideOverlay(element)) ?? null;
}

export function gapAt(page: Document, x: number, y: number, options: { readonly strict: boolean }): PageGap | null {
  const pointer: Pointer = { x, y, slack: options.strict ? 0 : LINE_SLACK, isStrict: options.strict };
  const body = page.body;
  const endsTheSearch = new Map<Element, boolean>();
  const known = new Map<Element, boolean>();
  for (let above = y; above >= 0; above -= STEP) {
    for (const column of COLUMNS) {
      const hit = elementAt(page, x + column, above);
      const block = hit ? blockAround(body, hit) : null;
      if (!block) continue;
      let ends = endsTheSearch.get(block);
      if (ends === undefined) {
        const isLeaf = leafAfter(body, { parent: block.parentNode, before: block }, known) === block;
        const gap = isLeaf ? gapUnder(body, block, pointer, known) : null;
        if (gap) return gap;
        ends = isLeaf && y > block.getBoundingClientRect().top + LINE_SLACK;
        endsTheSearch.set(block, ends);
      }
      if (ends && column === 0) return null;
    }
  }
  return null;
}
