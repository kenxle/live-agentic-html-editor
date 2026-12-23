/*
 * read-when: A mark for what the agent changed is on a block someone is working in, or slow.
 */

import type { Comments } from "../comments.ts";
import { blockCandidates, createPathReader, isVisuallyHidden } from "./block-scan.ts";
import { SNAPSHOT_MAX_BLOCKS, diffBlockTexts, isExcludedBlock } from "./changed-blocks.ts";
import type { BlockSnapshot } from "./changed-blocks.ts";

export function markWhatChanged(before: BlockSnapshot | null, on: {
  readonly document: Document;
  readonly comments: Pick<Comments, "highlights" | "openBoxes">;
  readonly isProtected: (element: Element) => boolean;
}): { readonly marked: number; readonly texts: readonly string[] | null } {
  const { document: doc, comments, isProtected } = on;
  const { highlights } = comments;
  const blocks = blockCandidates(doc);
  if (!highlights || blocks.length > SNAPSHOT_MAX_BLOCKS) return { marked: 0, texts: null };

  const texts = blocks.map((block) => block.text);
  const changed = diffBlockTexts(before, texts);
  const pathOf = createPathReader();
  const boxed = changed.length === 0 ? [] : comments.openBoxes().flatMap((box) => highlights.rangeFor(box.id)?.commonAncestorContainer ?? []);
  const isBusy = (el: Element): boolean => isProtected(el) || boxed.some((node) => el.contains(node));

  let marked = 0;
  for (const index of changed) {
    const block = blocks[index];
    if (!block?.el.isConnected) continue;
    const { el, text } = block;
    if (isExcludedBlock(before, text, pathOf(el)) || isVisuallyHidden(el) || isBusy(el)) continue;
    const range = doc.createRange();
    range.selectNodeContents(el);
    if (highlights.markChanged(String(index) + ":" + text, range)) marked += 1;
  }
  return { marked, texts };
}
