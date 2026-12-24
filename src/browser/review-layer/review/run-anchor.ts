/*
 * read-when: A split or a new block is written again on a page that has it, or goes after the wrong block.
 */

import type { Item, RunBlock } from "../../../contract/record.ts";
import { blockTextFromNode } from "../../../domain/block-text.ts";
import { priorAfters } from "../../../domain/item-revisions.ts";
import { blockWords } from "../../../domain/run-blocks.ts";
import { MATCH_STATUS, RUN_WALK_SLACK } from "../../../domain/run-match.ts";
import { foldTypography } from "../../../domain/text.ts";
import { listOf } from "../../../domain/values.ts";
import type { ResolveOptions } from "../anchoring/anchor.ts";
import { leavesAbove, leavesAfter, runClashFor, runElementsFor } from "../anchoring/blocks.ts";
import type { LeafAbove } from "../anchoring/blocks.ts";
import { elementsSaying, onlyOneInContext } from "../anchoring/exact-places.ts";
import { pageStampOf } from "../anchoring/kept-reading.ts";
import { readReference } from "../anchoring/reference.ts";
import { isGuessedRunAnchor } from "./probable-place.ts";
import { BRANCH, compare } from "./record-compare.ts";
import type { Verdict } from "./record-compare.ts";
import { createRecordMemory } from "./record-memory.ts";
import { bindings, boundPlace, placeOf, placesOf } from "./record-place.ts";
import type { CertainPlace, Place } from "./record-place.ts";
import type { Replaying } from "./replay-context.ts";
import { exactWords, isTakeBack, leafWords } from "./run-view.ts";
import { blockHolding } from "./swappable-block.ts";

interface Standing {
  readonly blocks: number;
  readonly isWhole: boolean;
  readonly elements: ReadonlySet<Element>;
}
interface Sought {
  readonly item: Item;
  readonly view: Item;
  readonly blocks: readonly RunBlock[];
  readonly says: readonly string[];
  readonly versions: ReadonlySet<string>;
  readonly on: Replaying;
}

const MOST_RIVALS = 50;
const NOTHING_STANDS: Standing = { blocks: 0, isWhole: false, elements: new Set() };
const runPlaces = createRecordMemory<Place>();

export function endRunPlacesPass(): void {
  runPlaces.endPass();
}

export function compareAnchor(view: Item, element: Element): { readonly verdict: Verdict; readonly theirs: string } {
  const theirs = view.kind === "format_only" ? element.innerHTML : blockTextFromNode(element);
  return { verdict: compare(view, { text: theirs, html: element.innerHTML }), theirs };
}

function certain(element: Element): CertainPlace {
  return { kind: "certain", element };
}

function soughtFor(item: Item, view: Item, on: Replaying): Sought {
  const isBack = isTakeBack(item);
  const known = isBack ? [view.before_html] : [view.after_html, ...priorAfters(view, "after_html")];
  const says = known.flatMap((html) => (typeof html === "string" ? [html] : []));
  return {
    item: isBack ? item : on.laterRun(item).item,
    view,
    blocks: listOf(isBack ? item.remove_blocks : on.laterRun(item).item.new_blocks),
    says,
    versions: new Set(says.map(blockWords)),
    on
  };
}

export function runBelow({ item }: Pick<Sought, "item">, anchor: Element): Standing {
  const doc = anchor.ownerDocument;
  const { start, blocks } = runElementsFor<Node, Element>(item, doc, anchor);
  const present = blocks.filter(({ status }) => status !== MATCH_STATUS.MISSING);
  const clash = runClashFor<Node, Element>(item, doc, anchor);
  const elements = new Set([...present.flatMap((block) => block.elements), ...(clash ? [clash.element] : [])]);
  const [next] = leavesAfter<Node, Element>(doc.body, start, 1);
  if (!next || !elements.has(next)) return NOTHING_STANDS;
  return { blocks: present.length, isWhole: blocks.every(({ status }) => status === MATCH_STATUS.WHOLE), elements };
}

function endsWithWords(text: string, words: string): boolean {
  return text === words || text.endsWith(" " + words);
}

function stoodBefore({ item, view }: Sought, words: string, above: LeafAbove<Element> | undefined): boolean {
  const saved = readReference(view.region.ref);
  const before = saved.kind === "region" ? foldTypography(saved.prefix ?? "") : "";
  if (words === "" || !endsWithWords(before, words)) return false;
  if (above === undefined || !endsWithWords(before, above.words)) return true;
  return isTakeBack(item) && above.words === words;
}

function mayBeEmptyAnchor({ view }: Sought, element: Element): boolean {
  const tag = element.tagName.toLowerCase();
  return tag === view.region.ref?.fingerprint?.tag || tag === view.anchor_tag_after;
}

function anchorAbove(sought: Sought, found: Element): Element | null {
  const block = blockHolding(found) ?? found;
  const words = leafWords(block);
  const at = sought.blocks.findLastIndex(({ html }) => words.includes(blockWords(html)));
  if (words === "" || at === -1) return null;
  const above = leavesAbove<Node, Element>(block.ownerDocument.body, block, at + 2 + RUN_WALK_SLACK);
  let best: { readonly element: Element; readonly blocks: number } | null = null;
  for (const [index, { element, words: says }] of above.entries()) {
    if (!sought.versions.has(says) || (says === "" && !mayBeEmptyAnchor(sought, element))) continue;
    if (stoodBefore(sought, says, above.slice(index + 1).find((leaf) => leaf.words !== ""))) continue;
    const below = runBelow(sought, element);
    if (!below.elements.has(block) || (isTakeBack(sought.item) && !below.isWhole)) continue;
    if (!best || below.blocks > best.blocks) best = { element, blocks: below.blocks };
  }
  return best?.element ?? null;
}

function leafAbove(element: Element): LeafAbove<Element> | undefined {
  return leavesAbove<Node, Element>(element.ownerDocument.body, element, 1).find(({ words }) => words !== "");
}

function rivalsOf({ says, blocks, on }: Sought): readonly Element[] {
  const texts = says.some((html) => blockWords(html) === "") ? blocks.slice(0, 1).map(({ html }) => html) : says;
  const found = new Set(texts.flatMap((html) => elementsSaying<Element>(exactWords(html), on.root)));
  return found.size > MOST_RIVALS ? [] : [...found].map((element) => blockHolding(element) ?? element);
}

function anchorAnywhere(sought: Sought): Element | null {
  let best: readonly Element[] = [];
  let most = 1;
  for (const rival of rivalsOf(sought)) {
    const words = leafWords(rival);
    const isAnchor = sought.versions.has(words) && !stoodBefore(sought, words, leafAbove(rival));
    const element = isAnchor ? rival : anchorAbove(sought, rival);
    const below = element && runBelow(sought, element);
    if (!below || below.blocks < most || (isTakeBack(sought.item) && !below.isWhole)) continue;
    best = below.blocks > most ? [element] : [...best, element];
    most = below.blocks;
  }
  if (isTakeBack(sought.item) && best.length > 1) return onlyOneInContext<Element>(sought.view.region.ref, best, sought.on.root);
  return closest(sought, best);
}

function closest({ item, view, on }: Sought, elements: readonly Element[]): Element | null {
  const [first, second] = elements;
  if (!first || !second) return first ?? null;
  const others = new Set(bindings.ids().flatMap((id) => (id === item.id ? [] : [bindings.live(id)])));
  const free = elements.filter((element) => !others.has(element));
  const [only, another] = free.length > 0 ? free : elements;
  if (only && !another) return only;
  return onlyOneInContext<Element>(view.region.ref, free.length > 0 ? free : elements, on.root) ?? only ?? first;
}

function search(item: Item, view: Item, on: Replaying, options: ResolveOptions): Place {
  const first = placeOf(view, on, options);
  if (first.kind === "no reference") return first;
  const sought = soughtFor(item, view, on);
  const isBack = isTakeBack(item);
  const known: Element[] = [];
  for (const { element } of first.kind === "certain" ? [first, ...placesOf(view, on, options)] : []) {
    if (known.includes(element)) continue;
    const above = anchorAbove(sought, element);
    if (above) return certain(above);
    if (compareAnchor(view, element).verdict.branch === BRANCH.CONTENT_CHANGED) continue;
    if (isBack) return certain(element);
    if (sought.versions.has(leafWords(element)) && runBelow(sought, element).blocks > 0) return certain(element);
    known.push(element);
  }
  const standing = anchorAnywhere(sought);
  const chosen = closest(sought, standing ? [standing, ...known] : known);
  return chosen ? certain(chosen) : first;
}

export function runPlaceOf(item: Item, view: Item, on: Replaying, options: ResolveOptions): Place {
  const bound = boundPlace(item);
  if (bound && !isGuessedRunAnchor(item.id, bound.element) && typeof view.after_html === "string") {
    if (leafWords(bound.element) === blockWords(view.after_html)) return bound;
  }
  const stamp = pageStampOf(on.root);
  const basis = stamp && [on.root, stamp.page, on.recordsToken(), options.placement ?? null, options.tagAfter ?? null];
  return runPlaces.recall(item.id, basis, () => search(item, view, on, options));
}
