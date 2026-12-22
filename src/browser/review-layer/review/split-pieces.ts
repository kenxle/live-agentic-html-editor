/*
 * read-when: Changing how an edit of several paragraphs is compared.
 */

import { KIND } from "../../../contract/record.ts";
import type { Item } from "../../../contract/record.ts";
import { textOf, topLevelBlocks } from "../../../domain/block-text.ts";
import { isBlockTag } from "../../../domain/html-syntax.ts";
import { foldTypography, normalizeText } from "../../../domain/text.ts";

export const FOLD_MEMO_MAX = 500;

const TAG_NAME = /<\/?([a-z][a-z0-9-]*)/g;
const foldMemo = new Map<string, string>();

export function piecesOf(value: string): readonly string[] {
  return textOf(value)
    .split("\n")
    .map(normalizeText)
    .filter((line) => line !== "");
}

export function foldedWords(text: string): string {
  const known = foldMemo.get(text);
  if (known !== undefined) return known;
  if (foldMemo.size >= FOLD_MEMO_MAX) foldMemo.clear();
  const words = foldTypography(text);
  foldMemo.set(text, words);
  return words;
}

export function samePiece(a: string, b: string, fold: boolean): boolean {
  return a === b || (fold && foldedWords(a) === foldedWords(b));
}

export function mayFold(item: Item): boolean {
  if (typeof item.before !== "string" || typeof item.after !== "string") return true;
  return foldedWords(item.before) !== foldedWords(item.after);
}

export function splitPieces(item: Item): readonly string[] | null {
  if (item.kind !== KIND.EDIT || !item.after?.includes("\n")) return null;
  const pieces = piecesOf(item.after);
  return pieces.length > 1 ? pieces : null;
}

export function blocksSpell(blocks: readonly string[], pieces: readonly string[], fold: boolean): boolean {
  let at = 0;
  for (const block of blocks) {
    if (at === pieces.length) return true;
    const own = piecesOf(block);
    if (own.length === 0) return false;
    for (const line of own) {
      const piece = pieces[at];
      if (piece === undefined || !samePiece(line, piece, fold)) return false;
      at += 1;
    }
  }
  return at === pieces.length;
}

export function splitApplied(item: Item, domText: string, following: readonly string[] | null): boolean {
  const pieces = splitPieces(item);
  if (!pieces) return false;
  const blocks = [domText, ...(following ?? [])];
  return blocksSpell(blocks, pieces, false) || (mayFold(item) && blocksSpell(blocks, pieces, true));
}

function decodeBasicEntities(markup: string): string {
  return markup
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function isInline(markup: string): boolean {
  return [...markup.matchAll(TAG_NAME)].every(([, name = ""]) => name !== "br" && !isBlockTag(name));
}

export function pieceMarkup(item: Item, pieces: readonly string[], index: number): string | null {
  const blocks = item.after_html ? topLevelBlocks(item.after_html) : null;
  if (blocks?.length !== pieces.length) return null;
  const spellsThePieces = blocks.every((block, i) => {
    const [only, second] = piecesOf(decodeBasicEntities(block));
    return second === undefined && only === pieces[i];
  });
  const piece = blocks[index];
  return spellsThePieces && piece !== undefined && isInline(piece) ? piece : null;
}
