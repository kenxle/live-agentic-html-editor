/*
 * read-when: A reviewer's new block is missing, doubled, or in the wrong place.
 */

import type { Item, RunBlock } from "../../../contract/record.ts";
import { blockWords } from "../../../domain/run-blocks.ts";
import { SHORT_BLOCK_WORDS } from "../../../domain/run-match.ts";
import { listOf } from "../../../domain/values.ts";
import { insertPointAfter, runElementsFor } from "../anchoring/blocks.ts";
import type { RunBlockElements } from "../anchoring/blocks.ts";
import { clearBadges, setBadge } from "./card-marks.ts";
import { nextLeafAfter } from "./leaf-index.ts";
import { insertBlock, refillBlock, removeBlock, swapBlockTag } from "./page-write.ts";
import { missingEmphasis } from "./record-compare.ts";
import type { Replaying } from "./replay-context.ts";
import { runBelow } from "./run-anchor.ts";
import { blockTypeName, firstWordsOf, isTakeBack, leafWords, showsEarlierRevision } from "./run-view.ts";

export interface PlacedRun {
  readonly inserted: number;
  readonly removed: number;
  readonly rewritten: number;
  readonly elsewhere: number;
}
interface Fixed {
  readonly element: Element;
  readonly wrote: boolean;
}
interface Notes {
  wrongTag: string | null;
  elsewhere: string | null;
}

export const NOTHING_PLACED: PlacedRun = { inserted: 0, removed: 0, rewritten: 0, elsewhere: 0 };
const WRONG_TAG = "REPLAY_RUN_WRONG_TAG";
const ELSEWHERE = "REPLAY_RUN_PLACED_ELSEWHERE";
const LIST_TAGS: ReadonlySet<string> = new Set(["ul", "ol"]);
const swappedBack = new Map<string, readonly Element[]>();

export function wroteAny({ inserted, removed, rewritten }: PlacedRun): boolean {
  return inserted + removed + rewritten > 0;
}

function sayNotes(id: string, notes: Notes, on: Replaying): void {
  const standing = (swappedBack.get(id) ?? []).filter((element) => element.isConnected);
  if (standing.length > 0) swappedBack.set(id, standing);
  else swappedBack.delete(id);
  if (notes.wrongTag !== null) setBadge(id, { code: WRONG_TAG, detail: null, message: notes.wrongTag }, on);
  else if (standing.length === 0) clearBadges(id, [WRONG_TAG], on);
  if (notes.elsewhere !== null) setBadge(id, { code: ELSEWHERE, detail: null, message: notes.elsewhere }, on);
  else clearBadges(id, [ELSEWHERE], on);
}

function fixBlock(id: string, found: Element, block: RunBlock, isStale: boolean, notes: Notes): Fixed {
  const pageTag = found.tagName.toLowerCase();
  const swapped = pageTag === block.tag ? null : swapBlockTag(found, block.tag);
  const element = swapped ?? found;
  if (swapped) {
    swappedBack.set(id, [...(swappedBack.get(id) ?? []), swapped]);
    notes.wrongTag =
      "The agent placed '" + firstWordsOf(block.html) + "' as a " + blockTypeName(pageTag) +
      ". You wrote a " + blockTypeName(block.tag) + ", so Lahe sent it back.";
  }
  const isRebuilt = isStale || LIST_TAGS.has(pageTag) !== LIST_TAGS.has(block.tag);
  const refilled = (isRebuilt || missingEmphasis(block.html, element.innerHTML)) && refillBlock(element, block);
  return { element, wrote: swapped !== null || refilled };
}

function leavesOfEarlierRevisions(item: Item, anchor: Element): ReadonlyMap<number, Element> {
  const leaves = new Map<number, Element>();
  const current = listOf(item.new_blocks);
  for (const entry of listOf(item.after_history).toReversed()) {
    const prior = listOf(entry.new_blocks);
    if (entry.rev === item.rev || prior.length === 0) continue;
    const source = { new_blocks: [...prior], ...(item.placement ? { placement: item.placement } : {}) };
    for (const { index, status, elements } of runElementsFor<Node, Element>(source, anchor.ownerDocument, anchor).blocks) {
      const [leaf] = elements;
      if (status !== "whole" || !leaf || leaves.has(index)) continue;
      const now = current[index];
      if (now && blockWords(prior[index]?.html) !== blockWords(now.html)) leaves.set(index, leaf);
    }
  }
  return leaves;
}

function takeOff(item: Item, anchor: Element): number {
  if (runBelow({ item }, anchor).blocks === 0) return 0;
  const whole = runElementsFor<Node, Element>(item, anchor.ownerDocument, anchor).blocks.filter(({ status }) => status === "whole");
  const gone = whole.flatMap(({ elements }) => elements.slice(0, 1));
  for (const element of gone) removeBlock(element);
  return gone.length;
}

export function placeRun(item: Item, anchor: Element, on: Replaying): PlacedRun {
  const notes: Notes = { wrongTag: null, elsewhere: null };
  const placed = isTakeBack(item)
    ? { inserted: 0, removed: takeOff(item, anchor), rewritten: 0, elsewhere: 0 }
    : placeBlocks(item, anchor, on, notes);
  sayNotes(item.id, notes, on);
  return placed;
}

function placeBlocks(item: Item, anchor: Element, on: Replaying, notes: Notes): PlacedRun {
  const later = on.laterRun(item);
  const blocks = listOf(later.item.new_blocks);
  const tally = { inserted: 0, removed: 0, rewritten: 0, elsewhere: 0 };
  if (blocks.length === 0) return tally;
  const doc = anchor.ownerDocument;
  const found = runElementsFor<Node, Element>(later.item, doc, anchor);
  const seen = new Set<Element>(found.blocks.flatMap(({ elements }) => elements));
  const isAnyMissing = found.blocks.some(({ status }) => status === "missing");
  const earlier = isAnyMissing ? leavesOfEarlierRevisions(item, anchor) : new Map<number, Element>();
  let last: Element | null = null;

  const fix = (element: Element, block: RunBlock, isStale: boolean): Element => {
    const fixed = fixBlock(item.id, element, block, isStale, notes);
    if (fixed.wrote) tally.rewritten += 1;
    seen.add(fixed.element);
    return fixed.element;
  };

  const placeMissing = (index: number, block: RunBlock): Element | null => {
    const words = blockWords(block.html);
    const prior = earlier.get(index);
    if (prior?.isConnected && !seen.has(prior)) return fix(prior, block, true);
    const next: Element | null = last && nextLeafAfter(last);
    if (next && !seen.has(next) && leafWords(next) === words) return fix(next, block, false);
    if (words.split(" ").length >= SHORT_BLOCK_WORDS && on.leaves.holds(words, seen)) {
      tally.elsewhere += 1;
      notes.elsewhere = "'" + firstWordsOf(block.html) + "' is already further down the page, so Lahe did not add it again.";
      return null;
    }
    const inserted = insertBlock(last ? insertPointAfter<Node, Element>(last) : found.start, block, doc);
    if (!inserted) return null;
    tally.inserted += 1;
    seen.add(inserted);
    return inserted;
  };

  const placeOne = ({ index, status, elements }: RunBlockElements<Element>): Element | null => {
    const block = blocks[index];
    const shown = elements[elements.length - 1] ?? null;
    if (!block || later.handed[index]) return shown;
    if (status === "missing") return placeMissing(index, block);
    if (status !== "whole" || !shown) return shown;
    return fix(shown, block, showsEarlierRevision(item, index, shown.innerHTML));
  };

  for (const match of found.blocks) last = placeOne(match) ?? last;
  return tally;
}
