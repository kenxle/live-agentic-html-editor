/*
 * read-when: The wrong block or list item is taken for the caret's.
 */

import { PLACEMENT } from "../../../contract/record.ts";
import type { Placement } from "../../../contract/record.ts";
import { hostFor } from "../anchoring/blocks.ts";

export interface NewBlock {
  element: Element;
  moved: string | null;
}
export interface OpenBlocks {
  readonly placement: Placement;
  readonly isContainer: boolean;
  anchor: () => Element;
  added: () => readonly NewBlock[];
  all: () => readonly Element[];
  blockAt: (node: Node | null) => Element | null;
  unitAt: (node: Node | null) => Element | null;
  unitBeside: (unit: Element, side: "previous" | "next") => Element | null;
  unitsBetween: (first: Element, last: Element) => readonly Element[];
  itemToDelete: (node: Node | null) => Element | null;
  host: () => Element | null;
  insertAfter: (block: Element, added: Element, moved: string | null) => void;
  replace: (old: Element, next: Element) => void;
  remove: (block: Element) => void;
  adopt: (anchor: Element, added: readonly Element[]) => void;
  touched: () => ReadonlySet<Element>;
  touch: (node: Node | null) => void;
  touchAll: () => void;
  settle: () => void;
}

const ELEMENT_NODE = 1;
const LIST_TAGS: ReadonlySet<string> = new Set(["UL", "OL"]);

function isElement(node: Node): node is Element {
  return node.nodeType === ELEMENT_NODE;
}

function isItem(node: Node | null): node is Element {
  return node !== null && isElement(node) && node.tagName === "LI";
}

function isList(node: Node | null): node is Element {
  return node !== null && isElement(node) && LIST_TAGS.has(node.tagName);
}

export function unitsOf(block: Element): readonly Element[] {
  if (!isList(block)) return [block];
  const items: Element[] = [];
  for (let child = block.firstElementChild; child; child = child.nextElementSibling) if (isItem(child)) items.push(child);
  return items.length > 0 ? items : [block];
}

export function anchorBlockFor(element: Element): Element {
  let node: Element | null = element;
  while (isItem(node)) node = node.parentElement;
  return isList(node) ? node : element;
}

export function createOpenBlocks(options: {
  readonly anchor: Element;
  readonly placement: Placement;
  readonly added: readonly NewBlock[];
}): OpenBlocks {
  const { placement } = options;
  const isContainer = placement === PLACEMENT.START_OF_CONTAINER;
  const touched = new Set<Element>();
  let anchor = options.anchor;
  let run: NewBlock[] = options.added.map((block) => ({ ...block }));

  const all = (): readonly Element[] => [...(isContainer ? [] : [anchor]), ...run.map(({ element }) => element)];
  const isOwn = (node: Node): boolean => (node === anchor && !isContainer) || run.some(({ element }) => element === node);

  const blockAt = (from: Node | null): Element | null => {
    for (let node = from; node; node = node.parentNode) if (isElement(node) && isOwn(node)) return node;
    return null;
  };

  const unitAt = (from: Node | null): Element | null => {
    const block = blockAt(from);
    if (!isList(block)) return block;
    for (let node = from; node && node !== block; node = node.parentNode) if (node.parentNode === block && isItem(node)) return node;
    return unitsOf(block)[0] === block ? block : null;
  };

  const touchAll = (): void => {
    for (const block of all()) touched.add(block);
  };

  touchAll();
  return {
    placement,
    isContainer,
    anchor: () => anchor,
    added: () => run,
    all,
    blockAt,
    unitAt,
    unitBeside: (unit, side) => {
      const block = blockAt(unit);
      if (!block) return null;
      const step = side === "next" ? 1 : -1;
      const units = unitsOf(block);
      const sibling = units[units.indexOf(unit) + step];
      if (sibling) return sibling;
      const blocks = all();
      const beside = blocks[blocks.indexOf(block) + step];
      return (beside && unitsOf(beside).at(side === "next" ? 0 : -1)) ?? null;
    },
    unitsBetween: (first, last) => {
      const units = all().flatMap(unitsOf);
      return units.slice(units.indexOf(first) + 1, units.indexOf(last));
    },
    itemToDelete: (from) => {
      let item = from;
      while (item && !isItem(item)) {
        if (isOwn(item)) return null;
        item = item.parentNode;
      }
      if (!isItem(item) || !blockAt(item)) return null;
      const list = item.parentNode;
      if (!isList(list)) return null;
      if (unitsOf(list).length > 1) return item;
      return !isOwn(list) && isItem(list.parentNode) ? list : null;
    },
    host: () => {
      const host = hostFor<Node, Element>(anchor, placement);
      return host && isElement(host) ? host : null;
    },
    insertAfter: (block, element, moved) => {
      const index = block === anchor ? 0 : run.findIndex((own) => own.element === block) + 1;
      run.splice(index, 0, { element, moved });
      touched.add(element);
    },
    replace: (old, next) => {
      if (old === anchor) anchor = next;
      for (const own of run) if (own.element === old) own.element = next;
      touched.delete(old);
      touched.add(next);
    },
    remove: (block) => {
      run = run.filter(({ element }) => element !== block);
      touched.delete(block);
    },
    adopt: (next, added) => {
      anchor = next;
      run = added.map((element, index) => ({ element, moved: run[index]?.moved ?? null }));
      touched.clear();
      touchAll();
    },
    touched: () => touched,
    touch: (node) => {
      const block = blockAt(node);
      if (block) touched.add(block);
    },
    touchAll,
    settle: () => {
      touched.clear();
    }
  };
}
