/*
 * read-when: Finding the leaf blocks, an insert point, an editing host or a record's run on the live page, or when the DOM walk and the string reader disagree.
 */

import { OVERLAY_ROOT_ID, ROLE_CHROME, isFileTitle, roleOf } from "../../../contract/markers.ts";
import { PLACEMENT } from "../../../contract/record.ts";
import type { Item, Placement, RunBlock } from "../../../contract/record.ts";
import { cleanMarkup } from "../../../domain/clean-markup.ts";
import { isBlockTag, isDroppedSubtreeTag } from "../../../domain/html-syntax.ts";
import { blockWords } from "../../../domain/run-blocks.ts";
import { RUN_WALK_SLACK, matchRun, runClash } from "../../../domain/run-match.ts";
import type { MatchStatus } from "../../../domain/run-match.ts";

export interface BlockNode<N extends BlockNode<N>> {
  readonly nodeType: number;
  readonly textContent: string | null;
  readonly parentNode: NoInfer<N> | null;
  readonly firstChild: NoInfer<N> | null;
  readonly nextSibling: NoInfer<N> | null;
}
export interface BlockElement<N extends BlockNode<N>, E extends BlockElement<N, E>> extends BlockNode<N> {
  readonly tagName: string;
  readonly id: string;
  readonly innerHTML: string;
  readonly firstElementChild: E | null;
  readonly lastElementChild: E | null;
  readonly nextElementSibling: E | null;
  readonly previousElementSibling: E | null;
  readonly ownerDocument: BlockDocument<N, E>;
  getAttribute(name: string): string | null;
}
export interface BlockDocument<N extends BlockNode<N>, E extends BlockElement<N, E>> {
  readonly body: E | null;
  createRange(): PointRange<N>;
}
export interface PointRange<N> {
  setStart(node: N, offset: number): void;
  collapse(toStart: boolean): void;
  comparePoint(node: N, offset: number): number;
}
export interface InsertPoint<N> {
  readonly parent: N | null;
  readonly before: N | null;
}

export type RunSource = Pick<Item, "new_blocks" | "remove_blocks" | "placement">;
export interface RunBlockElements<E> {
  readonly index: number;
  readonly status: MatchStatus;
  readonly elements: readonly E[];
}
export interface RunElements<N, E> {
  readonly start: InsertPoint<N>;
  readonly blocks: readonly RunBlockElements<E>[];
}
export interface RunClashElement<E> {
  readonly index: number;
  readonly blocks: number;
  readonly element: E;
}

export interface LeafAbove<E> {
  readonly element: E;
  readonly words: string;
}

export const CONTAINER_TAGS = ["main", "body"] as const;

const ELEMENT_NODE = 1;
const TEXT_NODE = 3;
const COMMENT_NODE = 8;
const AFTER_POINT = 1;
const CONTAINER_NAMES: ReadonlySet<string> = new Set<string>(CONTAINER_TAGS);
const LIST_TAGS: ReadonlySet<string> = new Set(["ul", "ol"]);
const UNWRAPPABLE_PARENTS: ReadonlySet<string> = new Set(["body", "main", "html"]);
const NO_RUN_TAGS: ReadonlySet<string> = new Set(["td", "th", "dt", "dd", "figcaption"]);
const NO_RUN_HOSTS: ReadonlySet<string> = new Set(["tr", "tbody", "thead", "tfoot", "table", "dl", "ul", "ol"]);

type SiblingKind = "neutral" | "chrome" | "content";

function isElement<N extends BlockNode<N>, E extends N & BlockElement<N, E>>(node: N): node is E {
  return node.nodeType === ELEMENT_NODE;
}

function tagOf(el: { readonly tagName: string }): string {
  return el.tagName.toLowerCase();
}

function isWhitespaceText(node: { readonly nodeType: number; readonly textContent: string | null }): boolean {
  return node.nodeType === TEXT_NODE && !/\S/.test(node.textContent ?? "");
}

function isNeutral(node: { readonly nodeType: number; readonly textContent: string | null }): boolean {
  return node.nodeType === COMMENT_NODE || isWhitespaceText(node);
}

function isNotContent<N extends BlockNode<N>, E extends N & BlockElement<N, E>>(el: E): boolean {
  const tag = tagOf(el);
  if (isDroppedSubtreeTag(tag) || tag === "head") return true;
  return roleOf(el) === ROLE_CHROME || el.id === OVERLAY_ROOT_ID;
}

function hasBlockInside<N extends BlockNode<N>, E extends N & BlockElement<N, E>>(el: E): boolean {
  for (let child = el.firstElementChild; child !== null; child = child.nextElementSibling) {
    if (isNotContent<N, E>(child)) continue;
    if (isBlockTag(tagOf(child)) || hasBlockInside<N, E>(child)) return true;
  }
  return false;
}

function isLeaf<N extends BlockNode<N>, E extends N & BlockElement<N, E>>(el: E): boolean {
  const tag = tagOf(el);
  return isBlockTag(tag) && (LIST_TAGS.has(tag) || !hasBlockInside<N, E>(el));
}

function wordsOf(el: { readonly innerHTML: string }): string {
  return blockWords(cleanMarkup(el.innerHTML));
}

function holdsWords<E extends { readonly innerHTML: string }>(el: E, known: Map<E, boolean> | undefined): boolean {
  const found = known?.get(el) ?? wordsOf(el) !== "";
  known?.set(el, found);
  return found;
}

function offsetOf<N extends BlockNode<N>>(parent: N, before: N | null): number {
  let offset = 0;
  for (let node = parent.firstChild; node !== null && node !== before; node = node.nextSibling) offset += 1;
  return offset;
}

export function isContainerAnchor(anchor: { readonly tagName?: string } | null): boolean {
  return CONTAINER_NAMES.has(anchor?.tagName?.toLowerCase() ?? "");
}

function isPassedOver<N extends BlockNode<N>, E extends N & BlockElement<N, E>>(el: E): boolean {
  return isNotContent<N, E>(el) || isFileTitle(el);
}

function takeLeaves<N extends BlockNode<N>, E extends N & BlockElement<N, E>>(
  first: E | null,
  limit: number,
  out: E[],
  known?: Map<E, boolean>
): void {
  for (let el = first; el !== null && out.length < limit; el = el.nextElementSibling) {
    if (isPassedOver<N, E>(el)) continue;
    if (!isLeaf<N, E>(el)) takeLeaves<N, E>(el.firstElementChild, limit, out, known);
    else if (holdsWords(el, known)) out.push(el);
  }
}

function elementFrom<N extends BlockNode<N>, E extends N & BlockElement<N, E>>(node: N | null): E | null {
  for (let at = node; at !== null; at = at.nextSibling) if (isElement<N, E>(at)) return at;
  return null;
}

export function leafWalk<N extends BlockNode<N>, E extends N & BlockElement<N, E>>(
  root: (E & BlockElement<N, E>) | null,
  from?: InsertPoint<N> | null
): E[] {
  const out: E[] = [];
  if (root === null) return out;
  takeLeaves<N, E>(root.firstElementChild, Infinity, out);
  const parent = from?.parent ?? null;
  if (!from || parent === null) return out;
  const range = root.ownerDocument.createRange();
  range.setStart(parent, offsetOf(parent, from.before));
  range.collapse(true);
  return out.filter((el) => range.comparePoint(el, 0) === AFTER_POINT);
}

export function leavesAfter<N extends BlockNode<N>, E extends N & BlockElement<N, E>>(
  root: (E & BlockElement<N, E>) | null,
  from: InsertPoint<N>,
  limit: number,
  known?: Map<E, boolean>
): readonly E[] {
  const out: E[] = [];
  if (root === null) return out;
  if (from.parent === null) {
    takeLeaves<N, E>(root.firstElementChild, limit, out, known);
    return out;
  }
  const top: N = root;
  const levels: (N | null)[] = [];
  let next = from.before?.parentNode === from.parent ? from.before : null;
  for (let parent: N | null = from.parent; ; parent = parent.parentNode) {
    if (parent === null) return out;
    levels.push(next);
    if (parent === top) break;
    if (isElement<N, E>(parent) && (isPassedOver<N, E>(parent) || isLeaf<N, E>(parent))) levels.length = 0;
    next = parent.nextSibling;
  }
  for (const level of levels) takeLeaves<N, E>(elementFrom<N, E>(level), limit, out, known);
  return out;
}

function takeLeavesBack<N extends BlockNode<N>, E extends N & BlockElement<N, E>>(last: E | null, limit: number, out: LeafAbove<E>[]): number {
  let left = limit;
  for (let el = last; el !== null && left > 0; el = el.previousElementSibling) {
    if (isPassedOver<N, E>(el)) continue;
    if (!isLeaf<N, E>(el)) {
      left = takeLeavesBack<N, E>(el.lastElementChild, left, out);
      continue;
    }
    const words = wordsOf(el);
    out.push({ element: el, words });
    if (words !== "") left -= 1;
  }
  return left;
}

export function leavesAbove<N extends BlockNode<N>, E extends N & BlockElement<N, E>>(
  root: (E & BlockElement<N, E>) | null,
  below: E & BlockElement<N, E>,
  limit: number
): readonly LeafAbove<E>[] {
  const out: LeafAbove<E>[] = [];
  const top: N | null = root;
  let left = limit;
  for (let at: N | null = below; at !== null && at !== top; at = at.parentNode) {
    if (isElement<N, E>(at)) left = takeLeavesBack<N, E>(at.previousElementSibling, left, out);
  }
  return out;
}

function kindBesideAnchor<N extends BlockNode<N>, E extends N & BlockElement<N, E>>(node: N): SiblingKind {
  if (isNeutral(node)) return "neutral";
  if (!isElement<N, E>(node)) return "content";
  if (isNotContent<N, E>(node)) return "chrome";
  return isBlockTag(tagOf(node)) || hasBlockInside<N, E>(node) ? "content" : "chrome";
}

function isChromeWrapperOf<N extends BlockNode<N>, E extends N & BlockElement<N, E>>(parent: N, el: N): boolean {
  if (!isElement<N, E>(parent) || UNWRAPPABLE_PARENTS.has(tagOf(parent))) return false;
  let chrome = 0;
  for (let node: N | null = parent.firstChild; node !== null; node = node.nextSibling) {
    if (node === el) continue;
    const kind = kindBesideAnchor<N, E>(node);
    if (kind === "content") return false;
    if (kind === "chrome") chrome += 1;
  }
  return chrome > 0;
}

export function insertPointAfter<N extends BlockNode<N>, E extends N & BlockElement<N, E>>(anchor: E & BlockElement<N, E>): InsertPoint<N> {
  let current: N = anchor;
  for (;;) {
    const parent: N | null = current.parentNode;
    if (parent === null || !isChromeWrapperOf<N, E>(parent, current)) return { parent, before: current.nextSibling };
    current = parent;
  }
}

function isLeadingChrome<N extends BlockNode<N>, E extends N & BlockElement<N, E>>(node: N): boolean {
  if (isNeutral(node)) return true;
  if (!isElement<N, E>(node)) return false;
  if (isNotContent<N, E>(node) || isFileTitle(node)) return true;
  if (!isBlockTag(tagOf(node))) return false;
  let sawTitle = false;
  for (let child: N | null = node.firstChild; child !== null; child = child.nextSibling) {
    if (isNeutral(child)) continue;
    if (!isElement<N, E>(child)) return false;
    if (isFileTitle(child)) sawTitle = true;
    else if (!isNotContent<N, E>(child) && wordsOf(child) !== "") return false;
  }
  return sawTitle;
}

export function startPointIn<N extends BlockNode<N>, E extends N & BlockElement<N, E>>(container: E & BlockElement<N, E>): InsertPoint<N> {
  let node: N | null = container.firstChild;
  while (node !== null && isLeadingChrome<N, E>(node)) node = node.nextSibling;
  return { parent: container, before: node };
}

export function hostFor<N extends BlockNode<N>, E extends N & BlockElement<N, E>>(
  anchor: E & BlockElement<N, E>,
  placement?: Placement
): N | null {
  if (placement === PLACEMENT.START_OF_CONTAINER || isContainerAnchor(anchor)) return anchor;
  return insertPointAfter<N, E>(anchor).parent;
}

export function canHoldRun<N extends BlockNode<N>, E extends N & BlockElement<N, E>>(
  anchor: (E & BlockElement<N, E>) | null,
  placement?: Placement
): boolean {
  if (anchor === null || !isElement<N, E>(anchor) || NO_RUN_TAGS.has(tagOf(anchor))) return false;
  const host = hostFor<N, E>(anchor, placement);
  if (host === null || !isElement<N, E>(host)) return false;
  const tag = tagOf(host);
  return !NO_RUN_TAGS.has(tag) && !NO_RUN_HOSTS.has(tag);
}

function blockList(record: RunSource | null): readonly RunBlock[] {
  const removed = record?.remove_blocks;
  if (Array.isArray(removed) && removed.length > 0) return removed;
  const added = record?.new_blocks;
  return Array.isArray(added) ? added : [];
}

function runWalk<N extends BlockNode<N>, E extends N & BlockElement<N, E>>(
  record: RunSource | null,
  doc: BlockDocument<N, E> | null,
  anchor: E
) {
  const start =
    record?.placement === PLACEMENT.START_OF_CONTAINER ? startPointIn<N, E>(anchor) : insertPointAfter<N, E>(anchor);
  const list = blockList(record);
  const leaves = leavesAfter<N, E>(doc?.body ?? anchor.ownerDocument.body, start, list.length + RUN_WALK_SLACK);
  const described = leaves.map((el) => ({ tag: tagOf(el), html: cleanMarkup(el.innerHTML), words: wordsOf(el) }));
  return { list, start, leaves, described };
}

export function runElementsFor<N extends BlockNode<N>, E extends N & BlockElement<N, E>>(
  record: RunSource | null,
  doc: BlockDocument<N, E> | null,
  anchor: E & BlockElement<N, E>
): RunElements<N, E> {
  const walk = runWalk<N, E>(record, doc, anchor);
  return {
    start: walk.start,
    blocks: matchRun(walk.list, walk.described).map((match) => ({
      index: match.index,
      status: match.status,
      elements: match.leaves.flatMap((at) => walk.leaves.slice(at, at + 1))
    }))
  };
}

export function runClashFor<N extends BlockNode<N>, E extends N & BlockElement<N, E>>(
  record: RunSource | null,
  doc: BlockDocument<N, E> | null,
  anchor: E & BlockElement<N, E>
): RunClashElement<E> | null {
  if (Array.isArray(record?.remove_blocks) && record.remove_blocks.length > 0) return null;
  const walk = runWalk<N, E>(record, doc, anchor);
  const clash = runClash(walk.list, walk.described);
  if (clash === null) return null;
  const element = walk.leaves[clash.leaf];
  return element === undefined ? null : { index: clash.index, blocks: clash.blocks, element };
}
