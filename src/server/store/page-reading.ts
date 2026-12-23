/*
 * read-when: Changing how a built page is read into words for the handled check, or when two readings of one sentence differ.
 */

import { textOf } from "../../domain/block-text.ts";
import { leafBlocks } from "../../domain/run-match.ts";
import type { LeafBlock } from "../../domain/run-match.ts";
import { PARAGRAPH_BREAK, foldTypography } from "../../domain/text.ts";
import { decodeEntities } from "../rendering/entities.ts";

export interface PageReading {
  blocks(): readonly string[] | null;
  leaves(): readonly LeafBlock[] | null;
}

const HEAD = /<head\b[^>]*>[\s\S]*?<\/head\s*>/i;

export function comparable(html: string): string | null {
  try {
    return foldTypography(decodeEntities(textOf(html)));
  } catch {
    return null;
  }
}

export function blocksOf(html: string): readonly string[] | null {
  try {
    return decodeEntities(textOf(html.replace(HEAD, "")))
      .split(PARAGRAPH_BREAK)
      .map((block) => foldTypography(block))
      .filter((block) => block.length > 0);
  } catch {
    return null;
  }
}

function leavesIn(html: string): readonly LeafBlock[] | null {
  try {
    return leafBlocks(html);
  } catch {
    return null;
  }
}

function once<Value>(read: () => Value): () => Value {
  let held: { readonly value: Value } | null = null;
  return () => (held ??= { value: read() }).value;
}

export function readPage(html: string): PageReading {
  return { blocks: once(() => blocksOf(html)), leaves: once(() => leavesIn(html)) };
}
