/*
 * read-when: Undo says a passage is not on the page, or a second record appears for one block.
 */

import { isHandEdit, isRunRecord } from "../../../contract/record.ts";
import type { Item, RunBlock } from "../../../contract/record.ts";
import { writeBlock } from "../anchoring/block-build.ts";
import { leavesAfter, runElementsFor } from "../anchoring/blocks.ts";
import { withPageReading } from "../anchoring/reading-session.ts";
import { elementOf } from "../review/replay.ts";
import { letsGoOfBlock } from "./edit-record.ts";
import type { EditRecords } from "./edit-records.ts";
import { foldWords } from "./moved-words.ts";

export interface NewBlock {
  readonly element: Element;
  readonly moved: string | null;
}
export interface FoundEdit {
  readonly item: Item;
  readonly anchor: Element;
  readonly added: readonly NewBlock[];
}
export interface RecordFinder {
  remember: (id: string, anchor: Element, added?: readonly Element[]) => void;
  forget: (id: string) => void;
  placeOf: (item: Item) => Element | null;
  editOn: (block: Element) => FoundEdit | null;
  ownBlocks: (item: Item, anchor: Element) => readonly Element[];
}

interface Remembered {
  readonly anchor: Element;
  readonly added: readonly Element[];
}

export function createRecordFinder(options: {
  readonly document: Document | null;
  readonly records: Pick<EditRecords, "all" | "current">;
}): RecordFinder {
  const { document: page, records } = options;
  const remembered = new Map<string, Remembered>();

  const forgetGone = (): void => {
    for (const [id, { anchor, added }] of remembered) {
      if (!anchor.isConnected && !added.some((block) => block.isConnected)) remembered.delete(id);
    }
  };

  const placeOf = (item: Item): Element | null => {
    const known = remembered.get(item.id)?.anchor;
    if (known?.isConnected) return known;
    if (!page) return null;
    return elementOf(item, page, { placement: item.placement ?? null, tagAfter: item.anchor_tag_after ?? null });
  };

  const movedIn = (block: RunBlock | undefined): string | null => {
    if (!page || block?.from_anchor !== true) return null;
    return foldWords(writeBlock<Element, Text>(block.tag, block.html, page)?.textContent ?? "") || null;
  };

  const addedTo = (item: Item, anchor: Element): readonly NewBlock[] => {
    if (!isRunRecord(item)) return [];
    const found = new Map<Element, string | null>();
    for (const { index, elements } of runElementsFor<Node, Element>(item, page, anchor).blocks) {
      const moved = movedIn(item.new_blocks?.[index]);
      for (const element of elements) found.set(element, found.get(element) ?? moved);
    }
    return [...found].map(([element, moved]) => ({ element, moved }));
  };

  const holds = (item: Item): boolean => isHandEdit(item) && !letsGoOfBlock(item);
  const found = (item: Item, anchor: Element): FoundEdit => ({ item, anchor, added: addedTo(item, anchor) });

  const rememberedOn = (block: Element): FoundEdit | null => {
    for (const [id, { anchor, added }] of remembered) {
      if (anchor !== block && !added.some((own) => own.contains(block))) continue;
      const item = records.current(id);
      const at = item && holds(item) ? placeOf(item) : null;
      if (item && at) return found(item, at);
    }
    return null;
  };

  const searchedOn = (block: Element): FoundEdit | null => {
    const placed = records.all().filter(holds).flatMap((item) => {
      const anchor = placeOf(item);
      return anchor ? [{ item, anchor }] : [];
    });
    const own = placed.find(({ anchor }) => anchor === block);
    if (own) return found(own.item, own.anchor);
    for (const { item, anchor } of placed) {
      const edit = found(item, anchor);
      if (edit.added.some(({ element }) => element.contains(block))) return edit;
    }
    return null;
  };

  return {
    remember: (id, anchor, added = []) => {
      forgetGone();
      remembered.set(id, { anchor, added });
    },
    forget: (id) => {
      remembered.delete(id);
      forgetGone();
    },
    placeOf,
    editOn: (block) => rememberedOn(block) ?? withPageReading(page, () => searchedOn(block)),
    ownBlocks: (item, anchor) => {
      if (!isRunRecord(item)) return [];
      const known = remembered.get(item.id)?.added.filter((block) => block.isConnected && block !== anchor) ?? [];
      const own = new Set(known);
      const { start, blocks } = runElementsFor<Node, Element>(item, page, anchor);
      const count = blocks.reduce((total, { elements }) => total + elements.length, 0);
      const leaves = leavesAfter<Node, Element>(anchor.ownerDocument.body, start, count);
      let next = 0;
      let last: Element | null = null;
      for (const { elements } of blocks) {
        if (elements.length === 1 && elements[0] === last) continue;
        if (elements.length === 0 || elements.some((element, offset) => leaves[next + offset] !== element)) break;
        for (const element of elements) own.add(element);
        next += elements.length;
        last = elements.at(-1) ?? null;
      }
      return [...own];
    }
  };
}
