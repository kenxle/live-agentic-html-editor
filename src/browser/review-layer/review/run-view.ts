/*
 * read-when: A new fact is needed about an edit that added blocks.
 */

import { isHandEdit, isRevert } from "../../../contract/record.ts";
import type { Item, RunBlock } from "../../../contract/record.ts";
import { blockText, textOf } from "../../../domain/block-text.ts";
import { cleanMarkup } from "../../../domain/clean-markup.ts";
import { decodeEntities } from "../../../domain/html-syntax.ts";
import { blockWords, cleanBlock, isWritableBlockTag } from "../../../domain/run-blocks.ts";
import { anchorTypeName, anchorView, buildRunAfter, handedOverBlocks } from "../../../domain/run-record.ts";
import type { HandedOver } from "../../../domain/run-record.ts";
import { firstWords, normalizeText } from "../../../domain/text.ts";
import { listOf } from "../../../domain/values.ts";

export interface LaterRun {
  readonly item: Item;
  readonly handed: HandedOver;
}

const FIRST_WORDS = 6;
const TYPE_NAMES: ReadonlyMap<string, string> = new Map([
  ["p", "paragraph"],
  ["h1", "heading"],
  ["h2", "heading"],
  ["h3", "subheading"],
  ["h4", "small heading"],
  ["h5", "heading"],
  ["h6", "heading"],
  ["ul", "bulleted list"],
  ["ol", "numbered list"]
]);
const WAITING = "Your {n} new blocks after this {type} are waiting on this choice. Either answer keeps them.";
const WAITING_ONE = "Your 1 new block after this {type} is waiting on this choice. Either answer keeps it.";
const SHOWN = "Your {n} new blocks are on the page after this {type}. Either answer keeps them.";
const SHOWN_ONE = "Your 1 new block is on the page after this {type}. Either answer keeps it.";

export function isTakeBack(item: Item): boolean {
  return listOf(item.remove_blocks).length > 0;
}

export function exactWords(html: string): string {
  return normalizeText(decodeEntities(textOf(html)));
}

export function leafWords(leaf: { readonly innerHTML: string }): string {
  return blockWords(cleanMarkup(leaf.innerHTML));
}

function takeBackView(item: Item): Item {
  const removed = buildRunAfter("", listOf(item.remove_blocks)).after_html;
  const view = { ...anchorView(item) };
  if (!item.before_html?.endsWith(removed)) return view;
  const before = item.before_html.slice(0, item.before_html.length - removed.length);
  return { ...view, before_html: before, before: blockText(before) };
}

export function runAnchorView(item: Item): Item {
  if (isTakeBack(item)) return takeBackView(item);
  return {
    ...anchorView(item),
    after_history: listOf(item.after_history).map((entry) => {
      const html = entry.anchor_after_html ?? null;
      return { ...entry, after_html: html, after: html === null ? null : blockText(html) };
    })
  };
}

export function anchorUntouched(item: Item, view: Item): boolean {
  if (item.anchor_tag_after) return false;
  const before = view.before_html;
  if (typeof before !== "string" || view.after_html !== before) return false;
  return listOf(view.after_history).every(({ after_html: html }) => typeof html !== "string" || html === before);
}

export function runBlocksWritable(item: Item): boolean {
  const tag = item.anchor_tag_after ?? null;
  if (tag !== null && !isWritableBlockTag(tag)) return false;
  return listOf(item.new_blocks).every((block) => isWritableBlockTag(block.tag) && "html" in cleanBlock(block.tag, block.html));
}

export function laterRun(item: Item, items: readonly Item[]): LaterRun {
  const handed = handedOverBlocks(item, items);
  const blocks = listOf(item.new_blocks);
  if (![...blocks.keys()].some((index) => handed[index])) return { item, handed };
  const next = blocks.map((block, index): RunBlock => {
    const taken = handed[index];
    return typeof taken?.html === "string" ? { tag: taken.tag ?? block.tag, html: taken.html } : block;
  });
  return { item: { ...item, new_blocks: next }, handed };
}

export function laterRunsAmong(items: readonly Item[]): (item: Item) => LaterRun {
  const known = new Map<Item, LaterRun>();
  let byStart: Map<string, Item[]> | null = null;
  const startingFrom = (): ReadonlyMap<string, Item[]> => {
    if (byStart) return byStart;
    byStart = new Map();
    for (const item of items) {
      if (!isHandEdit(item) || isRevert(item)) continue;
      const words = blockWords(item.before_html ?? item.before);
      const same = byStart.get(words);
      if (same) same.push(item);
      else byStart.set(words, [item]);
    }
    return byStart;
  };
  return (item) => {
    const before = known.get(item);
    if (before) return before;
    const own = new Set([...listOf(item.new_blocks).map((block) => blockWords(block.html)), blockWords(item.anchor_after_html)]);
    const later = laterRun(item, [...own].flatMap((words) => startingFrom().get(words) ?? []));
    known.set(item, later);
    return later;
  };
}

export function showsEarlierRevision(item: Item, index: number, leafHtml: string): boolean {
  const current = item.new_blocks?.[index];
  if (!current) return false;
  const now = exactWords(current.html);
  const page = exactWords(cleanMarkup(leafHtml));
  if (page === now) return false;
  return listOf(item.after_history).some((entry) => {
    const prior = entry.rev === item.rev ? undefined : entry.new_blocks?.[index];
    return prior !== undefined && exactWords(prior.html) === page;
  });
}

export function runTagHint(item: Item, undone: Item | null): string | null {
  return undone?.anchor_tag_after || item.anchor_tag_after || null;
}

export function blockTypeName(tag: string): string {
  return TYPE_NAMES.get(tag) ?? "block";
}

export function firstWordsOf(html: string): string {
  return firstWords(textOf(html), FIRST_WORDS, "...");
}

export function runConflictLine(item: Item, shown: boolean): string {
  const count = listOf(item.new_blocks).length;
  const many = shown ? SHOWN : WAITING;
  const one = shown ? SHOWN_ONE : WAITING_ONE;
  return (count === 1 ? one : many.replace("{n}", String(count))).replace("{type}", anchorTypeName(item));
}
