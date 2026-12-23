/*
 * read-when: New blocks are missing from a record, or a change is called no change.
 */

import { KIND, PLACEMENT, hasRunFields } from "../../../contract/record.ts";
import type { Item, Kind, Placement, RunBlock } from "../../../contract/record.ts";
import { blockText } from "../../../domain/block-text.ts";
import { cleanMarkup } from "../../../domain/clean-markup.ts";
import { COMPARISON_MODE, equalsInMode } from "../../../domain/comparison.ts";
import { cleanBlock } from "../../../domain/run-blocks.ts";
import { isOnlyMovedWords } from "./moved-words.ts";

export interface BlockVersion {
  readonly text: string | null;
  readonly html: string | null;
}
export interface WrittenBlock {
  readonly tag: string;
  readonly markup: string;
  readonly words: string;
  readonly moved: string | null;
}
export interface Sitting {
  readonly anchor: BlockVersion;
  readonly anchorTagAfter: string | null;
  readonly blocks: readonly RunBlock[];
  readonly placement: Placement;
}
export interface SittingStart {
  readonly before: BlockVersion;
  readonly anchorTag: string;
  readonly isContainer: boolean;
  readonly hadRunFields: boolean;
  readonly hasUnseenRun: boolean;
}
export type RecordShape = "run" | "plain" | "cleared";
export interface Verdict {
  readonly changed: boolean;
  readonly kind: Extract<Kind, "edit" | "format_only"> | null;
}

const LIST_TAGS: ReadonlySet<string> = new Set(["ul", "ol"]);

export function versionOfMarkup(markup: string): BlockVersion {
  const html = cleanMarkup(markup);
  return { text: blockText(html), html };
}

export function escaped(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function cleaned(tag: string, markup: string): RunBlock | null {
  const block = cleanBlock(tag, markup);
  return "html" in block ? { tag, html: block.html } : null;
}

function paragraphOf(words: string): RunBlock | null {
  const lines = words.split("\n").map((line) => line.trim());
  return cleaned("p", lines.filter((line) => line !== "").map(escaped).join("<br>"));
}

export function storedBlock(block: WrittenBlock): RunBlock | null {
  const stored = cleaned(block.tag, block.markup) ?? paragraphOf(block.words);
  if (!stored) return null;
  return isOnlyMovedWords(block.words.replaceAll("\n", ""), block.moved) ? { ...stored, from_anchor: true } : stored;
}

export function shapeOf(sitting: Sitting, start: SittingStart): RecordShape {
  const isRun = start.isContainer || sitting.blocks.length > 0 || sitting.anchorTagAfter !== null || LIST_TAGS.has(start.anchorTag);
  if (isRun || start.hasUnseenRun) return "run";
  return start.hadRunFields ? "cleared" : "plain";
}

export function compareVersions(before: BlockVersion, after: BlockVersion): Verdict {
  if (!equalsInMode(COMPARISON_MODE.TEXT, before.text ?? "", after.text ?? "")) return { changed: true, kind: KIND.EDIT };
  if (equalsInMode(COMPARISON_MODE.STRUCTURE, before.html ?? "", after.html ?? "")) return { changed: false, kind: null };
  return { changed: true, kind: KIND.FORMAT_ONLY };
}

export function verdictOf(sitting: Sitting, before: BlockVersion): Verdict {
  if (sitting.blocks.length > 0) return { changed: true, kind: KIND.EDIT };
  const verdict = compareVersions(before, sitting.anchor);
  return verdict.changed || sitting.anchorTagAfter === null ? verdict : { changed: true, kind: KIND.FORMAT_ONLY };
}

function isSameBlock(one: RunBlock, other: RunBlock | undefined): boolean {
  return one.tag === other?.tag && one.html === other.html && one.from_anchor === other.from_anchor;
}

export function isSameSitting(one: Sitting, other: Sitting): boolean {
  return (
    one.anchor.html === other.anchor.html &&
    one.anchorTagAfter === other.anchorTagAfter &&
    one.blocks.length === other.blocks.length &&
    one.blocks.every((block, index) => isSameBlock(block, other.blocks[index]))
  );
}

export function sittingIn(item: Item): Sitting {
  const isRun = hasRunFields(item);
  return {
    anchor: isRun ? versionOfMarkup(item.anchor_after_html ?? "") : { text: item.after, html: item.after_html },
    anchorTagAfter: item.anchor_tag_after ?? null,
    blocks: item.new_blocks ?? [],
    placement: item.placement ?? PLACEMENT.AFTER_ANCHOR
  };
}
