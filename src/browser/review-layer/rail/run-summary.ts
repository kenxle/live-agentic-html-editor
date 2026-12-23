/*
 * read-when: Changing how a card sums up free writing.
 */

import { PLACEMENT } from "../../../contract/record.ts";
import type { RunBlock } from "../../../contract/record.ts";
import { blockText, textOf } from "../../../domain/block-text.ts";
import { OTHER_BLOCK_LABEL, blockTypeLabel } from "../../../domain/gestures.ts";
import { firstWords, normalizeText } from "../../../domain/text.ts";
import type { StoredItem } from "../../../domain/values.ts";

export interface RunSummaryBlock {
  readonly label: string;
  readonly moved: boolean;
  readonly text: string;
}

export interface RunSummary {
  readonly first: string;
  readonly second: string;
  readonly blocks: readonly RunSummaryBlock[];
}

const FIRST_WORDS = 6;
const HEADING_WORDS = 8;
const HEADING_TAGS: readonly string[] = ["h1", "h2", "h3", "h4"];

function wordsOfHtml(html: unknown): string {
  return normalizeText(textOf(typeof html === "string" ? html : ""));
}

function quoteOf(words: string, max: number): string {
  return "'" + firstWords(words, max, "...") + "'";
}

function blockLabel(tag: string): string {
  return blockTypeLabel(tag) ?? OTHER_BLOCK_LABEL;
}

function listItemCount(html: string): number {
  return html.match(/<li[\s>]/gi)?.length ?? 0;
}

function shapePhrase(block: RunBlock): string {
  const tag = block.tag;
  if (HEADING_TAGS.includes(tag)) {
    const name = blockLabel(tag === "h1" ? "h2" : tag).toLowerCase();
    return "a " + name + ", " + quoteOf(wordsOfHtml(block.html), HEADING_WORDS);
  }
  if (tag === "ul" || tag === "ol") {
    return "a " + String(listItemCount(block.html)) + "-item " + (tag === "ol" ? "numbered list" : "list");
  }
  return "a block";
}

function shapeParts(blocks: readonly RunBlock[]): string[] {
  const parts: string[] = [];
  let paragraphs = 0;
  const closeParagraphs = (): void => {
    if (paragraphs > 0) parts.push(paragraphs === 1 ? "a paragraph" : String(paragraphs) + " paragraphs");
    paragraphs = 0;
  };
  for (const block of blocks) {
    if (block.from_anchor === true) {
      closeParagraphs();
      parts.push("a " + blockLabel(block.tag).toLowerCase() + " moved out of it");
    } else if (block.tag === "p") {
      paragraphs += 1;
    } else {
      closeParagraphs();
      parts.push(shapePhrase(block));
    }
  }
  closeParagraphs();
  return parts;
}

function shapeLine(blocks: readonly RunBlock[]): string {
  const [first, ...rest] = shapeParts(blocks);
  if (first === undefined) return "";
  const head = first.charAt(0).toUpperCase() + first.slice(1);
  const last = rest.pop();
  if (last === undefined) return head + ".";
  return head + ", then " + (rest.length === 0 ? last : rest.join(", ") + " and " + last) + ".";
}

function whereItWent(item: StoredItem, added: number): string {
  if (item.placement === PLACEMENT.START_OF_CONTAINER) return "New text at the start of the page";
  const before = typeof item.before_html === "string" ? item.before_html : item.before || "";
  const after = typeof item.anchor_after_html === "string" ? item.anchor_after_html : before;
  const tag = item.anchor_tag_after;
  const changed = wordsOfHtml(after) !== wordsOfHtml(before) || (typeof tag === "string" && tag !== "");
  const quoted = quoteOf(wordsOfHtml(before), FIRST_WORDS);
  if (!changed) return "New text after " + quoted;
  return "Edit of " + quoted + (added > 0 ? " plus new text" : "");
}

export function runSummary(item: StoredItem | null | undefined): RunSummary | null {
  const blocks = item?.new_blocks;
  if (!item || !blocks || blocks.length === 0) return null;
  const added = blocks.filter((block) => block.from_anchor !== true).length;
  return {
    first: whereItWent(item, added),
    second: shapeLine(blocks),
    blocks: blocks.map((block) => ({
      label: blockLabel(block.tag),
      moved: block.from_anchor === true,
      text: blockText("<" + block.tag + ">" + block.html + "</" + block.tag + ">").replace(/\n{2,}/g, "\n")
    }))
  };
}
