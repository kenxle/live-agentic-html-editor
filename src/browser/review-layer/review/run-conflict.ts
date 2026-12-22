/*
 * read-when: A conflict on an edit that added blocks says or keeps the wrong thing.
 */

import type { Item, RunBlock } from "../../../contract/record.ts";
import { acceptedPageTexts } from "../../../domain/accepted-page-texts.ts";
import { textOf } from "../../../domain/block-text.ts";
import { cleanMarkup } from "../../../domain/clean-markup.ts";
import { bumpRev } from "../../../domain/item-revisions.ts";
import type { ItemChanges } from "../../../domain/item-revisions.ts";
import { cleanBlock, isWritableBlockTag } from "../../../domain/run-blocks.ts";
import { anchorTypeName, buildRunAfter, runChangeText } from "../../../domain/run-record.ts";
import { foldTypography, normalizeText } from "../../../domain/text.ts";
import { listOf } from "../../../domain/values.ts";
import { runClashFor } from "../anchoring/blocks.ts";
import type { RunClashElement } from "../anchoring/blocks.ts";
import { flagConflict } from "./conflicts.ts";
import { placeRun, wroteAny } from "./place-run.ts";
import { counters } from "./replay-context.ts";
import type { Outcome, Replaying } from "./replay-context.ts";
import { blockTypeName, runConflictLine } from "./run-view.ts";

export interface HeldAnchor {
  readonly element: Element;
  readonly theirs: string;
  readonly displaced: boolean;
}

const ANCHOR_NOTE =
  "The page's {type} changed after you edited it, so Lahe did not write your version over it. Your new text is kept.";
const BLOCK_NOTE =
  "On the page, your new {type} has words you did not write. Lahe changed nothing. Pick the version that stands.";

function leafText(leaf: Element): string {
  return normalizeText(leaf.textContent);
}

function plainText(html: string): string {
  return normalizeText(textOf(html));
}

export function clashingBlocks(item: Item, clash: RunClashElement<Element>): readonly RunBlock[] {
  return listOf(item.new_blocks).slice(clash.index, clash.index + clash.blocks);
}

export function clashAccepted(item: Item, clash: RunClashElement<Element>): boolean {
  const words = foldTypography(leafText(clash.element));
  return acceptedPageTexts(item).some((text) => foldTypography(text) === words);
}

export function holdRun(item: Item, view: Item, { element, theirs, displaced }: HeldAnchor, on: Replaying): Outcome {
  const shown = !runClashFor<Node, Element>(on.laterRun(item).item, element.ownerDocument, element);
  const wrote = shown && wroteAny(placeRun(item, element, on));
  if (wrote) counters.regionsWritten += 1;
  const note = {
    line: runConflictLine(item, shown),
    blocks: listOf(item.new_blocks).map(({ tag, html }) => ({ tag, words: plainText(html) }))
  };
  const message = ANCHOR_NOTE.replace("{type}", anchorTypeName(item));
  const outcome = flagConflict(view, element, { theirs, displaced, run: true, note, shown, message }, on);
  return outcome.kind === "conflict" ? { ...outcome, wrote } : outcome;
}

export function holdBlockClash(item: Item, anchor: Element, clash: RunClashElement<Element>, on: Replaying): Outcome {
  const mine = clashingBlocks(item, clash);
  const yours = mine.map(({ html }) => plainText(html)).join("\n\n");
  const message = BLOCK_NOTE.replace("{type}", blockTypeName(mine[0]?.tag ?? ""));
  const theirs = leafText(clash.element);
  return flagConflict(item, anchor, { theirs, displaced: false, run: true, blockClash: true, yours, message }, on);
}

function revised(item: Item, changes: Pick<ItemChanges, "new_blocks" | "anchor_after_html" | "anchor_tag_after">): Item {
  const { anchor_after_html: anchorHtml, new_blocks: blocks } = { ...item, ...changes };
  const built = buildRunAfter(anchorHtml, blocks);
  const next = bumpRev(item, { ...changes, after_html: built.after_html, after: built.after });
  next.change = runChangeText(next);
  return next;
}

export function takePageBlock(item: Item, clash: RunClashElement<Element>): Item {
  const blocks = listOf(item.new_blocks);
  const [first] = clashingBlocks(item, clash);
  if (!first) return item;
  const pageTag = clash.element.tagName.toLowerCase();
  const tag = isWritableBlockTag(pageTag) ? pageTag : first.tag;
  const cleaned = cleanBlock(tag, cleanMarkup(clash.element.innerHTML));
  const escaped = leafText(clash.element).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const taken = { ...first, tag, html: "html" in cleaned ? cleaned.html : escaped };
  const next = [...blocks.slice(0, clash.index), taken, ...blocks.slice(clash.index + clash.blocks)];
  return revised(item, { new_blocks: next });
}

export function takePageAnchor(item: Item, anchor: Element): Item {
  return revised(item, { anchor_after_html: cleanMarkup(anchor.innerHTML), anchor_tag_after: null });
}
