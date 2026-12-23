/*
 * read-when: Changing what counts as one block of the page, or the scan of a long page is slow.
 */

import { isInsideOverlay } from "../../../../contract/markers.ts";
import type { MarkedNode } from "../../../../contract/markers.ts";
import { normalizeText } from "../../../../domain/text.ts";
import { BLOCK_TAGS } from "../../anchoring/selection.ts";

export const MAX_BLOCKS_SCANNED = 4000;
export const MAX_TAGS_SCANNED = 12000;

export interface ScanElement extends MarkedNode {
  readonly textContent: string | null;
  contains(other: ScanElement | null): boolean;
}

export interface ScanDocument<E extends ScanElement> {
  querySelectorAll(selector: string): ArrayLike<E>;
}

export interface PageBlock<E = Element> {
  readonly el: E;
  readonly text: string;
}

export interface PathElement {
  readonly nodeType: number;
  readonly tagName: string;
  readonly parentElement: PathElement | null;
  readonly previousElementSibling: PathElement | null;
  readonly nextElementSibling: PathElement | null;
}

export interface BoxedElement {
  getClientRects(): ArrayLike<unknown>;
  getBoundingClientRect(): { readonly width: number; readonly height: number };
}

const BLOCK_SELECTOR = BLOCK_TAGS.join(",");
const REGION_SELECTOR = "[aria-live],[role]";
const LIVE_ROLES: ReadonlySet<string> = new Set(["status", "alert", "log"]);
const ELEMENT_NODE = 1;
const MAX_CLIMB = 60;
const MAX_PATH_STEPS = 40;

function matching<E extends ScanElement>(doc: ScanDocument<E>, selector: string): E[] {
  try {
    return Array.from(doc.querySelectorAll(selector));
  } catch {
    return [];
  }
}

function isLiveRegion(node: MarkedNode): boolean {
  if (typeof node.getAttribute !== "function") return false;
  if (node.getAttribute("aria-live") !== null) return true;
  return LIVE_ROLES.has((node.getAttribute("role") ?? "").toLowerCase());
}

function isAtOrUnder(node: MarkedNode | null, matches: (node: MarkedNode) => boolean): boolean {
  let current: MarkedNode | null | undefined = node;
  for (let step = 0; step < MAX_CLIMB && current?.nodeType === ELEMENT_NODE; step += 1) {
    if (matches(current)) return true;
    current = current.parentNode;
  }
  return false;
}

export function isInsideMirror(el: MarkedNode | null): boolean {
  return isAtOrUnder(el, isLiveRegion);
}

export function isVisuallyHidden(el: BoxedElement): boolean {
  try {
    if (el.getClientRects().length === 0) return false;
    const rect = el.getBoundingClientRect();
    return rect.width <= 1 && rect.height <= 1;
  } catch {
    return false;
  }
}

function wordsOf(el: ScanElement): string {
  try {
    return normalizeText(el.textContent ?? "");
  } catch {
    return "";
  }
}

export function isTooLongToScan<E extends ScanElement>(doc: ScanDocument<E>): boolean {
  return matching(doc, BLOCK_SELECTOR).length > MAX_TAGS_SCANNED;
}

export function blockCandidates<E extends ScanElement = Element>(doc: ScanDocument<E> | null | undefined): PageBlock<E>[] {
  if (!doc) return [];
  const tags = matching(doc, BLOCK_SELECTOR);
  const regions = new Set<MarkedNode>(matching(doc, REGION_SELECTOR).filter(isLiveRegion));
  const inRegion = (el: E): boolean => regions.size > 0 && isAtOrUnder(el, (node) => regions.has(node));
  const firstUnscanned = tags[MAX_TAGS_SCANNED] ?? null;
  const leaves: PageBlock<E>[] = [];
  let following = firstUnscanned;
  for (let i = Math.min(tags.length, MAX_TAGS_SCANNED) - 1; i >= 0; i -= 1) {
    const el = tags[i];
    if (el === undefined || isInsideOverlay(el) || inRegion(el)) continue;
    if (following !== null && el.contains(following)) continue;
    const text = wordsOf(el);
    if (text === "") continue;
    leaves.push({ el, text });
    following = el;
  }
  return leaves.reverse().slice(0, MAX_BLOCKS_SCANNED + 1);
}

export function blockTextsIn<E extends ScanElement = Element>(doc: ScanDocument<E> | null | undefined): string[] {
  return blockCandidates(doc).map((block) => block.text);
}

function placeAmongSiblings(node: PathElement): number {
  let place = 0;
  for (let sibling = node.previousElementSibling; sibling !== null; sibling = sibling.previousElementSibling) {
    if (sibling.tagName === node.tagName) place += 1;
  }
  return place;
}

function pathOf(el: PathElement | null, placeOf: (node: PathElement) => number): string {
  const steps: string[] = [];
  let node = el;
  while (node !== null && node.nodeType === ELEMENT_NODE && node.tagName !== "BODY" && steps.length < MAX_PATH_STEPS) {
    steps.push(node.tagName + "[" + String(placeOf(node)) + "]");
    node = node.parentElement;
  }
  return steps.reverse().join("/");
}

export function createPathReader(): (el: PathElement | null) => string {
  const places = new Map<PathElement, number>();

  function placeSiblingsOf(node: PathElement): void {
    let first = node;
    while (first.previousElementSibling !== null) first = first.previousElementSibling;
    const counted = new Map<string, number>();
    for (let at: PathElement | null = first; at !== null; at = at.nextElementSibling) {
      const place = counted.get(at.tagName) ?? 0;
      places.set(at, place);
      counted.set(at.tagName, place + 1);
    }
  }

  function placeOf(node: PathElement): number {
    if (!places.has(node)) placeSiblingsOf(node);
    return places.get(node) ?? 0;
  }

  return (el) => pathOf(el, placeOf);
}

export function blockPath(el: PathElement | null): string {
  return pathOf(el, placeAmongSiblings);
}
