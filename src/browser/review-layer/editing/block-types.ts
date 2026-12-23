/*
 * read-when: Changing a block to a heading, list or paragraph goes wrong.
 */

import { OTHER_BLOCK_LABEL, blockTypeLabel } from "../../../domain/gestures.ts";
import type { BlockTag } from "../../../domain/gestures.ts";
import { swapTag } from "../anchoring/block-build.ts";
import { ensureLine, placeSplit } from "./block-writes.ts";
import type { WriteAt } from "./block-writes.ts";
import { caretIn, caretTo, liveRange, placeCaretIn } from "./edit-caret.ts";
import { allowedTypes } from "./key-rules.ts";
import { unitsOf } from "./open-blocks.ts";
import type { OpenBlocks } from "./open-blocks.ts";
import { write } from "./write-epoch.ts";

export interface TypeState {
  readonly label: string;
  readonly tag: string | null;
  readonly allowed: ReadonlySet<BlockTag>;
}

const LIST_TAGS: ReadonlySet<string> = new Set(["ul", "ol"]);

function tagOf(element: Element): string {
  return element.tagName.toLowerCase();
}

export function typeStateAt({ blocks }: Pick<WriteAt, "blocks">, unit: Element | null): TypeState {
  const block = blocks.blockAt(unit);
  if (!unit || !block) return { label: OTHER_BLOCK_LABEL, tag: null, allowed: new Set() };
  const blockTag = tagOf(block);
  const allowed = allowedTypes({ blockTag, isItem: tagOf(unit) === "li", isLastItem: !unit.nextElementSibling });
  return { label: blockTypeLabel(blockTag) ?? OTHER_BLOCK_LABEL, tag: blockTag, allowed };
}

function retag(blocks: OpenBlocks, block: Element, tag: BlockTag): Element {
  const next = swapTag<Element, Node>(block, tag) ?? block;
  blocks.replace(block, next);
  return next;
}

function wrapInItem(list: Element): void {
  const item = list.ownerDocument.createElement("li");
  item.append(...list.childNodes);
  ensureLine(item);
  list.append(item);
}

function takeItemOut(at: WriteAt, list: Element, item: Element): Element {
  if (unitsOf(list).length === 1) {
    const paragraph = retag(at.blocks, list, "p");
    item.replaceWith(...item.childNodes);
    ensureLine(paragraph);
    return paragraph;
  }
  const paragraph = list.ownerDocument.createElement("p");
  paragraph.append(...item.childNodes);
  ensureLine(paragraph);
  item.remove();
  at.blocks.touch(list);
  placeSplit(at, list, paragraph);
  return paragraph;
}

export function writeType(at: WriteAt, unit: Element, tag: BlockTag): void {
  const { blocks, view } = at;
  const block = blocks.blockAt(unit);
  if (!block) return;
  const caret = caretIn(blocks, liveRange(view));
  write("editing.type", () => {
    const wasList = LIST_TAGS.has(tagOf(block));
    if (wasList && tag === "p") {
      const isAlone = unitsOf(block).length === 1;
      const paragraph = takeItemOut(at, block, unit);
      if (!isAlone) {
        caretTo(view, paragraph, 0);
        return;
      }
    } else {
      const next = retag(blocks, block, tag);
      if (!wasList && LIST_TAGS.has(tag)) wrapInItem(next);
    }
    if (caret) placeCaretIn(blocks, caret, view);
  });
}
