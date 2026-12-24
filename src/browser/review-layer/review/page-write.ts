/*
 * read-when: Changing what replay writes to the page.
 */

import { KIND } from "../../../contract/record.ts";
import type { Item, RunBlock } from "../../../contract/record.ts";
import { savedWords } from "../../../domain/block-text.ts";
import { cleanMarkup } from "../../../domain/clean-markup.ts";
import { swapTag, writeBlock } from "../anchoring/block-build.ts";
import { leafWalk, leavesAfter } from "../anchoring/blocks.ts";
import type { InsertPoint } from "../anchoring/blocks.ts";
import { write } from "../editing/write-epoch.ts";
import { probableElement } from "./probable-place.ts";
import { markupSaysAfter } from "./record-compare.ts";
import type { CertainPlace } from "./record-place.ts";
import type { SplitWritePlan } from "./split-region.ts";
import { keepTaken } from "./taken-blocks.ts";

export type WriteReason = "replay" | "replay.keep_mine";
type RegionPlan = Exclude<SplitWritePlan, { readonly kind: "nothing" }>;

type Written = () => readonly Element[];

const listeners = new Set<(come: Written) => void>();

export function onPageWrite(listener: (come: Written) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function told(come: Written): void {
  for (const listener of listeners) listener(come);
}

function leavesIn(element: Element): readonly Element[] {
  if (!element.isConnected) return [];
  const [first] = leavesAfter<Node, Element>(element.ownerDocument.body, { parent: element.parentNode, before: element }, 1);
  if (!first) return [];
  if (first.contains(element)) return [first];
  return element.contains(first) ? leafWalk<Node, Element>(element) : [];
}

function refuseGuess({ element }: CertainPlace, item: Item): void {
  if (probableElement(item.id) !== element) return;
  throw new Error(
    "replay: a probable place never receives a write. The point ladder serves the reviewer, " +
      "the write ladder serves the agent, and this record is still lost for the agent."
  );
}

function writeText(element: Element, text: string): void {
  const [first = "", ...rest] = text.split("\n");
  element.textContent = first;
  for (const line of rest) {
    element.appendChild(element.ownerDocument.createElement("br"));
    if (line !== "") element.appendChild(element.ownerDocument.createTextNode(line));
  }
}

function fill(element: Element, item: Item, plan: RegionPlan): void {
  if (plan.kind === "first") {
    if (plan.html) element.innerHTML = cleanMarkup(plan.html, { keepWhitespace: true });
    else writeText(element, plan.text);
  } else if (item.kind === KIND.DELETE) {
    if (element.parentNode) keepTaken(item.id, { block: element, parent: element.parentNode, next: element.nextSibling });
    element.remove();
  } else if (item.after_html !== null && (item.kind === KIND.FORMAT_ONLY || markupSaysAfter(item))) {
    element.innerHTML = cleanMarkup(item.after_html, { keepWhitespace: true });
  } else {
    writeText(element, savedWords(item.after ?? ""));
  }
}

function moveChildren(from: Element, to: Element): void {
  while (to.firstChild) to.firstChild.remove();
  while (from.firstChild) to.appendChild(from.firstChild);
}

function build(block: RunBlock, doc: Document): Element | null {
  return writeBlock<Element, Text>(block.tag, block.html, doc);
}

export function writeRegion(place: CertainPlace, item: Item, plan: RegionPlan, reason: WriteReason = "replay"): void {
  refuseGuess(place, item);
  const { element } = place;
  write(reason, () => {
    fill(element, item, plan);
  });
  told(() => leavesIn(element));
}

export function writeRunAnchor(place: CertainPlace, view: Item, tagAfter: string | null, reason: WriteReason = "replay"): Element {
  refuseGuess(place, view);
  const { element } = place;
  const html = view.after_html;
  const written = write(reason, () => {
    const built = html === null ? null : build({ tag: tagAfter ?? element.tagName, html }, element.ownerDocument);
    const target = (tagAfter ? swapTag<Element, ChildNode>(element, tagAfter) : null) ?? element;
    if (built) moveChildren(built, target);
    else fill(target, view, { kind: "whole" });
    return target;
  });
  told(() => [written]);
  return written;
}

export function swapBlockTag(element: Element, tag: string): Element | null {
  const swapped = write("replay", () => swapTag<Element, ChildNode>(element, tag));
  if (swapped) told(() => [swapped]);
  return swapped;
}

export function refillBlock(element: Element, block: RunBlock): boolean {
  const built = build(block, element.ownerDocument);
  if (!built) return false;
  write("replay", () => {
    moveChildren(built, element);
  });
  told(() => [element]);
  return true;
}

export function insertBlock({ parent, before }: InsertPoint<Node>, block: RunBlock, doc: Document): Element | null {
  const built = parent && build(block, doc);
  if (!built) return null;
  write("replay", () => {
    parent.insertBefore(built, before?.parentNode === parent ? before : null);
  });
  told(() => [built]);
  return built;
}

export function removeBlock(element: Element): void {
  write("replay", () => {
    element.remove();
  });
}

export function replaceLeaf(leaf: Element, blocks: readonly RunBlock[]): boolean {
  const built = blocks.map((block) => build(block, leaf.ownerDocument)).filter((element) => element !== null);
  if (built.length === 0 || built.length !== blocks.length) return false;
  write("replay", () => {
    leaf.replaceWith(...built);
  });
  told(() => built);
  return true;
}
