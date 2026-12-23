/*
 * read-when: An edit that spans several blocks is not put back after a redraw.
 */

import { cleanMarkup } from "../../../domain/clean-markup.ts";
import { isWritableBlockTag } from "../../../domain/run-blocks.ts";
import { swapTag, writeBlock } from "../anchoring/block-build.ts";
import { insertPointAfter, startPointIn } from "../anchoring/blocks.ts";
import { currentRange } from "../anchoring/selection.ts";
import { offsetWithin, placeCaret, textLengthOf } from "./caret-offset.ts";

export type Touched = ReadonlySet<Node> | "all";
export interface RunEntry {
  readonly element: Element;
  readonly tag: string;
  readonly html: string;
  readonly text: string;
}
export interface RunSpot {
  readonly block: number;
  readonly offset: number;
}
export interface RunCaret {
  readonly start: RunSpot;
  readonly end: RunSpot;
}
export interface RunSnapshot {
  readonly kind: "run";
  readonly container: boolean;
  readonly entries: readonly RunEntry[];
  readonly caret: RunCaret | null;
}
export interface BuiltRun {
  readonly anchor: Element;
  readonly run: readonly Element[];
}

function entryOf(element: Element): RunEntry {
  return { element, tag: element.tagName, html: element.innerHTML, text: element.textContent };
}

function isTouched(touched: Touched, element: Element): boolean {
  return touched === "all" || touched.has(element);
}

export function takeRunSnapshot(blocks: readonly Element[], container: boolean): RunSnapshot {
  return { kind: "run", container, entries: blocks.map(entryOf), caret: runCaretIn(blocks) };
}

export function rereadRun(snapshot: RunSnapshot, blocks: readonly Element[], touched: Touched): RunSnapshot {
  const known = new Map(snapshot.entries.map((entry) => [entry.element, entry]));
  const entries = blocks.map((block) => (isTouched(touched, block) ? entryOf(block) : (known.get(block) ?? entryOf(block))));
  return { ...snapshot, entries, caret: runCaretIn(blocks) };
}

function saysTheSame(entry: RunEntry, block: Element): boolean {
  return block.textContent === entry.text && block.tagName === entry.tag && block.innerHTML === entry.html;
}

export function runIsWhole(snapshot: RunSnapshot, blocks: readonly Element[], touched: Touched): boolean {
  if (blocks.length !== snapshot.entries.length) return false;
  return snapshot.entries.every((entry, i) => {
    const block = blocks[i];
    if (!block?.isConnected) return false;
    return (block === entry.element && !isTouched(touched, block)) || saysTheSame(entry, block);
  });
}

function spotIn(blocks: readonly Element[], node: Node, offset: number): RunSpot | null {
  for (const [block, element] of blocks.entries()) {
    const at = offsetWithin(element, node, offset);
    if (at !== null) return { block, offset: at };
  }
  return null;
}

export function runCaretIn(blocks: readonly Element[]): RunCaret | null {
  const range = currentRange();
  if (!range) return null;
  const start = spotIn(blocks, range.startContainer, range.startOffset);
  return start && { start, end: spotIn(blocks, range.endContainer, range.endOffset) ?? start };
}

function addEdgeSpaces(block: Element, text: string): void {
  const doc = block.ownerDocument;
  const isList = block.tagName === "UL" || block.tagName === "OL";
  const lead = /^\s*/.exec(text)?.[0] ?? "";
  const tail = /\s*$/.exec(text.slice(lead.length))?.[0] ?? "";
  if (lead !== "") ((isList && block.firstElementChild) || block).prepend(doc.createTextNode(lead));
  if (tail !== "") ((isList && block.lastElementChild) || block).append(doc.createTextNode(tail));
}

function rebuildBlock(entry: RunEntry, doc: Document): Element {
  const block = builtBlock(entry, doc);
  addEdgeSpaces(block, entry.text);
  return block;
}

function builtBlock(entry: RunEntry, doc: Document): Element {
  const html = cleanMarkup(entry.html);
  const built = entry.text === "" ? null : writeBlock<Element, Text>(entry.tag, html, doc);
  if (built) return built;
  const tag = entry.tag.toLowerCase();
  const plain = doc.createElement(isWritableBlockTag(tag) ? tag : "p");
  plain.innerHTML = html;
  return plain;
}

function putAnchorBack(entry: RunEntry, anchor: Element): Element {
  const restored = anchor.tagName === entry.tag ? anchor : (swapTag<Element, Node>(anchor, entry.tag) ?? anchor);
  if (restored.innerHTML !== entry.html) restored.innerHTML = cleanMarkup(entry.html, { keepWhitespace: true });
  return restored;
}

export function rebuildRun(snapshot: RunSnapshot, blocks: readonly Element[], anchor: Element): BuiltRun {
  const doc = anchor.ownerDocument;
  const [first, ...rest] = snapshot.entries;
  const added = snapshot.container ? snapshot.entries : rest;
  const run = added.map((entry) => rebuildBlock(entry, doc));
  for (const block of snapshot.container ? blocks : blocks.slice(1)) if (block !== anchor) block.remove();
  const restored = first && !snapshot.container ? putAnchorBack(first, anchor) : anchor;
  const { parent, before } = snapshot.container
    ? startPointIn<Node, Element>(restored)
    : insertPointAfter<Node, Element>(restored);
  for (const block of run) parent?.insertBefore(block, before);
  return { anchor: restored, run };
}

export function placeRunCaret(blocks: readonly Element[], caret: RunCaret | null): boolean {
  if (!caret) return true;
  const block = blocks[caret.start.block];
  if (!block) return false;
  const length = textLengthOf(block);
  const start = Math.min(caret.start.offset, length);
  const end = caret.end.block === caret.start.block ? Math.min(caret.end.offset, length) : start;
  return placeCaret(block, { start, end });
}
