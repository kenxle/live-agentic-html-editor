/*
 * read-when: Enter, Backspace, paste or Delete item leaves the wrong blocks.
 */

import { ENTER } from "../../../domain/gestures.ts";
import type { EnterIntent } from "../../../domain/gestures.ts";
import { isBlockTag } from "../../../domain/html-syntax.ts";
import { swapTag } from "../anchoring/block-build.ts";
import { insertPointAfter, startPointIn } from "../anchoring/blocks.ts";
import { hasWords, writtenBlock } from "./block-reading.ts";
import { caretTo, caretToEnd, placeCaretIn, textsIn } from "./edit-caret.ts";
import type { CaretView, EditCaret } from "./edit-caret.ts";
import { tailTagFor } from "./key-rules.ts";
import { movedOffAnchor, movedOnSplit } from "./moved-words.ts";
import { unitsOf } from "./open-blocks.ts";
import type { NewBlock, OpenBlocks } from "./open-blocks.ts";
import { storedBlock } from "./run-fields.ts";
import type { Step, StepBlock } from "./step-history.ts";
import { write } from "./write-epoch.ts";

export interface WriteAt {
  readonly blocks: OpenBlocks;
  readonly view: CaretView;
  readonly anchorBefore: string | null;
}

const ELEMENT_NODE = 1;
const TEXT_NODE = 3;
const EDGE_SPACE = { start: /^[ \u00a0]+/, end: /[ \u00a0]+$/ } as const;

function isElement(node: Node): node is Element {
  return node.nodeType === ELEMENT_NODE;
}

function isBreak(node: Node | null): node is Element {
  return node !== null && isElement(node) && node.tagName === "BR";
}

function isEmptyText(node: Node): boolean {
  return node.nodeType === TEXT_NODE && node.nodeValue === "";
}

function isContent(node: Node): boolean {
  return isElement(node) || (node.nodeType === TEXT_NODE && node.nodeValue !== "");
}

export function ensureLine(element: Element): void {
  if (![...element.childNodes].some(isContent)) element.append(element.ownerDocument.createElement("br"));
}

function newParagraph(page: Document): Element {
  const paragraph = page.createElement("p");
  ensureLine(paragraph);
  return paragraph;
}

function placeAfter({ blocks }: WriteAt, block: Element, added: Element, moved: string | null): void {
  const { parent, before } =
    block !== blocks.anchor()
      ? { parent: block.parentNode, before: block.nextSibling }
      : blocks.isContainer
        ? startPointIn<Node, Element>(block)
        : insertPointAfter<Node, Element>(block);
  parent?.insertBefore(added, before);
  blocks.insertAfter(block, added, moved);
}

function takeOff(blocks: OpenBlocks, block: Element): void {
  blocks.remove(block);
  block.remove();
}

function trimEdge(element: Element, edge: "start" | "end"): void {
  const text = textsIn(element).at(edge === "start" ? 0 : -1);
  if (text) text.data = text.data.replace(EDGE_SPACE[edge], "");
}

function cutTail(range: Range, unit: Element, tag: string): Element {
  const page = unit.ownerDocument;
  const tail = page.createElement(tag);
  const rest = page.createRange();
  rest.setStart(range.endContainer, range.endOffset);
  rest.setEnd(unit, unit.childNodes.length);
  tail.append(rest.extractContents());
  trimEdge(unit, "end");
  trimEdge(tail, "start");
  ensureLine(tail);
  ensureLine(unit);
  return tail;
}

export function placeSplit(at: WriteAt, block: Element, tail: Element): void {
  const { blocks, anchorBefore } = at;
  const own = blocks.added().find(({ element }) => element === block);
  if (!own) {
    placeAfter(at, block, tail, movedOffAnchor(anchorBefore, tail.textContent));
    return;
  }
  const halves = movedOnSplit(own.moved, block.textContent, tail.textContent);
  own.moved = halves.head;
  placeAfter(at, block, tail, halves.tail);
}

function endsUnit(node: Node, unit: Element): boolean {
  for (let at: Node | null = node; at && at !== unit; at = at.parentNode) {
    for (let next = at.nextSibling; next; next = next.nextSibling) if (isContent(next)) return false;
  }
  return true;
}

function writeLine(range: Range, unit: Element, view: CaretView): void {
  const line = unit.ownerDocument.createElement("br");
  range.insertNode(line);
  if (endsUnit(line, unit)) line.after(unit.ownerDocument.createElement("br"));
  range.setStartAfter(line);
  caretTo(view, range.startContainer, range.startOffset);
}

function endList(at: WriteAt, list: Element, item: Element): Element {
  const { blocks } = at;
  const paragraph = newParagraph(list.ownerDocument);
  item.remove();
  if (list.firstElementChild || list === blocks.anchor()) {
    placeAfter(at, list, paragraph, null);
    return paragraph;
  }
  list.replaceWith(paragraph);
  blocks.replace(list, paragraph);
  for (const own of blocks.added()) if (own.element === paragraph) own.moved = null;
  return paragraph;
}

function writeNewUnit(at: WriteAt, range: Range, unit: Element, block: Element, intent: EnterIntent): Element {
  if (intent === ENTER.NEW_ITEM) {
    const item = cutTail(range, unit, "li");
    unit.after(item);
    return item;
  }
  if (intent === ENTER.END_LIST) return endList(at, block, unit);
  if (intent === ENTER.SIBLING) {
    const paragraph = newParagraph(unit.ownerDocument);
    placeAfter(at, block, paragraph, null);
    return paragraph;
  }
  const tail = cutTail(range, unit, tailTagFor(unit.tagName.toLowerCase()));
  placeSplit(at, block, tail);
  return tail;
}

export function writeEnter(at: WriteAt, range: Range, intent: EnterIntent): void {
  const { blocks, view } = at;
  const unit = blocks.unitAt(range.startContainer);
  const block = blocks.blockAt(unit);
  if (!unit || !block) return;
  write("editing.enter_key", () => {
    range.deleteContents();
    blocks.touch(block);
    if (intent === ENTER.LINE) writeLine(range, unit, view);
    else caretTo(view, writeNewUnit(at, range, unit, block, intent), 0);
  });
}

function innerBlockOf(node: Node, cell: Element): Element {
  for (let at: Node | null = node; at && at !== cell; at = at.parentNode) {
    if (isElement(at) && isBlockTag(at.tagName.toLowerCase())) return at;
  }
  return cell;
}

export function writeBreakIn(cell: Element, range: Range, isLine: boolean, view: CaretView): void {
  write("editing.enter_key", () => {
    range.deleteContents();
    if (isLine) {
      writeLine(range, cell, view);
      return;
    }
    const inner = innerBlockOf(range.startContainer, cell);
    const page = cell.ownerDocument;
    const rest = page.createRange();
    rest.setStart(range.startContainer, range.startOffset);
    rest.setEnd(inner, inner.childNodes.length);
    const tail = page.createElement("p");
    tail.append(rest.extractContents());
    tail.normalize();
    ensureLine(tail);
    ensureLine(inner);
    if (inner === cell) cell.append(tail);
    else inner.after(tail);
    caretTo(view, tail, 0);
  });
}

function dropUnit(blocks: OpenBlocks, unit: Element): void {
  const block = blocks.blockAt(unit);
  if (!block || block === unit) {
    takeOff(blocks, unit);
    return;
  }
  blocks.touch(block);
  unit.remove();
  if (!block.firstElementChild && block !== blocks.anchor()) takeOff(blocks, block);
}

function lastShown(element: Element): Node | null {
  let last: Node | null = element.lastChild;
  while (last && isEmptyText(last)) last = last.previousSibling;
  return last;
}

export function mergeUnits(at: WriteAt, first: Element, second: Element): void {
  const { blocks, view } = at;
  write("editing.join", () => {
    const before = textsIn(first).at(-1);
    const offset = before?.data.length ?? 0;
    const line = lastShown(first);
    if (isBreak(line)) line.remove();
    if (isBreak(second.lastChild)) second.lastChild.remove();
    first.append(...second.childNodes);
    dropUnit(blocks, second);
    blocks.touch(first);
    ensureLine(first);
    caretTo(view, before ?? first, offset);
  });
}

export function deleteSpan(at: WriteAt, range: Range): void {
  const { blocks } = at;
  const first = blocks.unitAt(range.startContainer);
  const last = blocks.unitAt(range.endContainer);
  if (!first || !last) return;
  write("editing.delete_span", () => {
    blocks.touch(first);
    if (first === last) {
      range.deleteContents();
      ensureLine(first);
      return;
    }
    const between = blocks.unitsBetween(first, last);
    const head = first.ownerDocument.createRange();
    head.setStart(range.startContainer, range.startOffset);
    head.setEnd(first, first.childNodes.length);
    const tail = first.ownerDocument.createRange();
    tail.setStart(last, 0);
    tail.setEnd(range.endContainer, range.endOffset);
    head.deleteContents();
    tail.deleteContents();
    for (const unit of between) dropUnit(blocks, unit);
    mergeUnits(at, first, last);
  });
}

export function writeText({ blocks, view }: WriteAt, range: Range, words: string): void {
  write("editing.plain_text", () => {
    const text = view.document.createTextNode(words);
    range.deleteContents();
    range.insertNode(text);
    if (isBreak(text.nextSibling) && !text.nextSibling.nextSibling) text.nextSibling.remove();
    blocks.touch(text);
    caretTo(view, text, words.length);
  });
}

export function deleteItem({ blocks, view }: WriteAt, item: Element): void {
  const { nextElementSibling: below } = item;
  const above = item.tagName === "LI" ? item.previousElementSibling : item.parentElement;
  write("editing.delete_item", () => {
    blocks.touch(item);
    item.remove();
    if (above) caretToEnd(view, above);
    else if (below) caretTo(view, below, 0);
  });
}

export function deleteAdded({ blocks, view }: WriteAt, block: Element): void {
  const list = blocks.all();
  const above = list[list.indexOf(block) - 1];
  write("editing.delete_new_block", () => {
    takeOff(blocks, block);
    if (above) caretToEnd(view, above);
  });
}

export function addParagraphAfter(at: WriteAt, block: Element): Element {
  const paragraph = newParagraph(block.ownerDocument);
  write("editing.write_here", () => {
    placeAfter(at, block, paragraph, null);
    caretTo(at.view, paragraph, 0);
  });
  return paragraph;
}

export function takeOutEmpty(blocks: OpenBlocks): void {
  write("editing.tidy", () => {
    for (const { element, moved } of [...blocks.added()]) {
      for (const unit of unitsOf(element)) if (unit !== element && !hasWords(unit)) unit.remove();
      if (!storedBlock(writtenBlock(element, moved))) takeOff(blocks, element);
    }
  });
}

function isSameStep(own: StepBlock | undefined, wanted: StepBlock | undefined): boolean {
  return own !== undefined && own.tag === wanted?.tag && own.html === wanted.html;
}

function putAnchor(blocks: OpenBlocks, now: StepBlock, wanted: StepBlock): void {
  if (isSameStep(now, wanted)) return;
  const anchor = blocks.anchor();
  const shown = swapTag<Element, Node>(anchor, wanted.tag) ?? anchor;
  if (shown !== anchor) blocks.replace(anchor, shown);
  shown.innerHTML = wanted.html;
  blocks.touch(shown);
}

function putAdded(at: WriteAt, now: readonly StepBlock[], wanted: readonly StepBlock[]): void {
  const { blocks } = at;
  const shared = Math.min(now.length, wanted.length);
  let head = 0;
  while (head < shared && isSameStep(now[head], wanted[head])) head += 1;
  let tail = 0;
  while (tail < shared - head && isSameStep(now.at(-1 - tail), wanted.at(-1 - tail))) tail += 1;
  for (const { element } of blocks.added().slice(head, now.length - tail)) takeOff(blocks, element);
  let last = blocks.added()[head - 1]?.element ?? blocks.anchor();
  for (const { tag, html, moved } of wanted.slice(head, wanted.length - tail)) {
    const block = blocks.anchor().ownerDocument.createElement(tag);
    block.innerHTML = html;
    placeAfter(at, last, block, moved);
    last = block;
  }
  for (const [index, own] of blocks.added().entries()) putMoved(blocks, own, wanted[index]?.moved ?? null);
}

function putMoved(blocks: OpenBlocks, own: NewBlock, moved: string | null): void {
  if (own.moved === moved) return;
  own.moved = moved;
  blocks.touch(own.element);
}

export function writeStep(
  at: WriteAt,
  now: Pick<Step<EditCaret>, "anchor" | "blocks">,
  wanted: Step<EditCaret>
): void {
  write("editing.history", () => {
    if (now.anchor && wanted.anchor) putAnchor(at.blocks, now.anchor, wanted.anchor);
    putAdded(at, now.blocks, wanted.blocks);
    if (wanted.caret) placeCaretIn(at.blocks, wanted.caret, at.view);
  });
}
