/*
 * read-when: The page holds one edit as several blocks and replay doubles it or calls it a conflict.
 */

import { isToolNode } from "../../../contract/markers.ts";
import type { Item } from "../../../contract/record.ts";
import { blockTextFromNode, textOf } from "../../../domain/block-text.ts";
import { normalizeText } from "../../../domain/text.ts";
import { blocksSpell, foldedWords, mayFold, pieceMarkup, piecesOf, samePiece, splitPieces } from "./split-pieces.ts";

export interface SplitRegion {
  readonly element: Element;
  readonly following: readonly string[];
}
export type SplitWritePlan =
  | { readonly kind: "whole" }
  | { readonly kind: "nothing"; readonly restIsThere: boolean }
  | { readonly kind: "first"; readonly text: string; readonly html: string | null; readonly restIsThere: boolean };

const ELEMENT_NODE = 1;
const TEXT_NODES: ReadonlySet<number> = new Set([3, 4]);

function isElement(node: Node): node is Element {
  return node.nodeType === ELEMENT_NODE;
}

function nextBlock(element: Element): Element | null {
  for (let node = element.nextSibling; node; node = node.nextSibling) {
    if (isElement(node)) {
      if (!isToolNode(node)) return node;
    } else if (TEXT_NODES.has(node.nodeType) && node.nodeValue?.trim()) {
      return null;
    }
  }
  return null;
}

export function followingTexts(element: Element, count: number): readonly string[] {
  const texts: string[] = [];
  for (let block = nextBlock(element); block && texts.length < count; block = nextBlock(block)) texts.push(blockTextFromNode(block));
  return texts;
}

function runAt(element: Element, text: string, pieces: readonly string[], fold: boolean): SplitRegion | null {
  const [first] = piecesOf(text);
  const [piece] = pieces;
  if (first === undefined || piece === undefined || !samePiece(first, piece, fold)) return null;
  const following = followingTexts(element, pieces.length - 1);
  return blocksSpell([text, ...following], pieces, fold) ? { element, following } : null;
}

function runsInside(parent: Element, pieces: readonly string[], fold: boolean): readonly SplitRegion[] {
  const [piece = ""] = pieces;
  const wanted = fold ? foldedWords(piece) : piece;
  const runs: SplitRegion[] = [];
  for (let child = parent.firstChild; child; child = child.nextSibling) {
    if (!isElement(child) || isToolNode(child)) continue;
    const text = blockTextFromNode(child);
    const words = normalizeText(textOf(text));
    if (!(fold ? foldedWords(words) : words).includes(wanted)) continue;
    const run = runAt(child, text, pieces, fold);
    if (run) runs.push(run);
    else runs.push(...runsInside(child, pieces, fold));
  }
  return runs;
}

export function splitRegion(item: Item, element: Element, searchInside: boolean = true): SplitRegion | null {
  const pieces = splitPieces(item);
  if (!pieces) return null;
  const find = (fold: boolean): SplitRegion | null => {
    const here = runAt(element, blockTextFromNode(element), pieces, fold);
    if (here || !searchInside) return here;
    const [only, second] = runsInside(element, pieces, fold);
    return only && !second ? only : null;
  };
  return find(false) ?? (mayFold(item) ? find(true) : null);
}

export function splitWritePlan(item: Item, element: Element): SplitWritePlan {
  const [first, ...rest] = splitPieces(item) ?? [];
  const [second] = rest;
  if (first === undefined || second === undefined) return { kind: "whole" };
  const below = followingTexts(element, rest.length);
  const [next] = piecesOf(below[0] ?? "");
  if (next === undefined || !samePiece(next, second, true)) return { kind: "whole" };
  const fold = mayFold(item);
  const restIsThere = blocksSpell(below, rest, false) || (fold && blocksSpell(below, rest, true));
  const [here, more] = piecesOf(blockTextFromNode(element));
  if (here !== undefined && more === undefined && samePiece(here, first, fold)) return { kind: "nothing", restIsThere };
  return { kind: "first", text: first, html: pieceMarkup(item, [first, ...rest], 0), restIsThere };
}
