/*
 * read-when: The caret lands in the wrong place after Enter, a join or a type change.
 */

import { unitsOf } from "./open-blocks.ts";
import type { OpenBlocks } from "./open-blocks.ts";

export interface UnitSpot {
  readonly unit: number;
  readonly offset: number;
}
export interface EditCaret {
  readonly start: UnitSpot;
  readonly end: UnitSpot;
}
export type CaretView = Pick<Window, "document" | "getSelection">;
interface Point {
  readonly node: Node;
  readonly offset: number;
}

const TEXT_NODE = 3;

function isText(node: Node): node is Text {
  return node.nodeType === TEXT_NODE;
}

export function textsIn(node: Node): readonly Text[] {
  return isText(node) ? [node] : [...node.childNodes].flatMap(textsIn);
}

export function liveRange(view: CaretView): Range | null {
  const selection = view.getSelection();
  return selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;
}

export function select(view: CaretView, range: Range): void {
  const selection = view.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}

export function caretTo(view: CaretView, node: Node, offset: number): void {
  const range = view.document.createRange();
  range.setStart(node, offset);
  range.collapse(true);
  select(view, range);
}

export function selectFrom(view: CaretView, first: Element, last: Element): void {
  const range = view.document.createRange();
  range.setStart(first, 0);
  range.setEnd(last, last.childNodes.length);
  select(view, range);
}

export function caretToEnd(view: CaretView, element: Element): void {
  const last = textsIn(element).at(-1);
  caretTo(view, last ?? element, last?.data.length ?? 0);
}

export function isAtStart(range: Range, unit: Element): boolean {
  const before = unit.ownerDocument.createRange();
  before.setStart(unit, 0);
  before.setEnd(range.startContainer, range.startOffset);
  return before.toString() === "";
}

export function isAtEnd(range: Range, unit: Element): boolean {
  const after = unit.ownerDocument.createRange();
  after.setStart(range.endContainer, range.endOffset);
  after.setEnd(unit, unit.childNodes.length);
  return after.toString() === "";
}

function spotOf(blocks: OpenBlocks, units: readonly Element[], node: Node, offset: number): UnitSpot | null {
  const unit = blocks.unitAt(node);
  if (!unit) return null;
  const before = unit.ownerDocument.createRange();
  before.setStart(unit, 0);
  before.setEnd(node, offset);
  return { unit: units.indexOf(unit), offset: before.toString().length };
}

export function caretIn(blocks: OpenBlocks, range: Range | null): EditCaret | null {
  if (!range) return null;
  const units = blocks.all().flatMap(unitsOf);
  const start = spotOf(blocks, units, range.startContainer, range.startOffset);
  return start && { start, end: spotOf(blocks, units, range.endContainer, range.endOffset) ?? start };
}

function pointAt(units: readonly Element[], { unit: index, offset }: UnitSpot): Point | null {
  const unit = units[Math.min(units.length - 1, index)];
  if (!unit) return null;
  let left = offset;
  let last: Point = { node: unit, offset: 0 };
  for (const text of textsIn(unit)) {
    const { length } = text.data;
    if (left <= length) return { node: text, offset: left };
    left -= length;
    last = { node: text, offset: length };
  }
  return last;
}

export function placeCaretIn(blocks: OpenBlocks, caret: EditCaret, view: CaretView): boolean {
  const units = blocks.all().flatMap(unitsOf);
  const start = pointAt(units, caret.start);
  const end = pointAt(units, caret.end);
  if (!start || !end) return false;
  const range = view.document.createRange();
  range.setStart(start.node, start.offset);
  range.setEnd(end.node, end.offset);
  select(view, range);
  return true;
}
