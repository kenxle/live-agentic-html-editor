/*
 * read-when: A committed run does not wear its wash, or a moved tail does.
 */

import type { Item, RunBlock } from "../../../../contract/record.ts";
import type * as anchor from "../../anchoring/anchor.ts";
import type * as blocks from "../../anchoring/blocks.ts";
import type { Highlights } from "../../protection/highlight.ts";

export interface WashModules {
  readonly anchor: Pick<typeof anchor, "resolve">;
  readonly blocks: Pick<typeof blocks, "runElementsFor">;
  readonly highlight: { readonly shared: Pick<Highlights, "markChanged"> };
}

export function washIndexes(newBlocks: readonly RunBlock[] | undefined): readonly number[] {
  return (newBlocks ?? []).flatMap((block, index) => (block.from_anchor === true ? [] : [index]));
}

export function washRun(item: Item, page: Document, modules: WashModules): number {
  const indexes = washIndexes(item.new_blocks);
  const ref = item.region.ref;
  if (!indexes.length || !ref) return 0;
  let marked = 0;
  try {
    const found = modules.anchor.resolve<Element>(ref, page, {
      placement: item.placement ?? null,
      tagAfter: item.anchor_tag_after ?? null
    });
    if (!found.element) return 0;
    const run = modules.blocks.runElementsFor<Node, Element>(item, page, found.element);
    for (const block of run.blocks) {
      const element = block.elements[0];
      if (block.status !== "whole" || !indexes.includes(block.index) || !element) continue;
      const range = page.createRange();
      range.selectNodeContents(element);
      if (modules.highlight.shared.markChanged("run:" + item.id + ":" + String(block.index), range)) marked += 1;
    }
  } catch {
    return marked;
  }
  return marked;
}
