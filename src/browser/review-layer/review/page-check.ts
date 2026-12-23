/*
 * read-when: A handled edit is asked for its id again, or never.
 */

import { STAMP_ATTR } from "../../../contract/markers.ts";
import { STATE, isHandEdit } from "../../../contract/record.ts";
import type { Item } from "../../../contract/record.ts";
import { blockTextFromNode, savedWords } from "../../../domain/block-text.ts";
import type { TextSourceNode } from "../../../domain/block-text.ts";
import { PAGE_CHECK_STAMP_NOTE } from "../../../domain/page-check.ts";
import { takenBackIds } from "../../../domain/revert.ts";
import { normalizeText } from "../../../domain/text.ts";
import { answeredPageCheckReopen, pageCheckReopen } from "../../../domain/tool-round.ts";
import { listOf } from "../../../domain/values.ts";
import { exactWords } from "./run-view.ts";

export const STAMP_LOST_NOTE: string = PAGE_CHECK_STAMP_NOTE;
export const CHECK_REOPEN_COOLDOWN_MS = 60000;
export const PAGE_CHECK_REASON: { readonly STAMP: "stamp" } = { STAMP: "stamp" };

export interface PageCheckOptions {
  readonly stamps: ReadonlySet<string> | null;
  readonly stampCarriable: boolean | null;
  readonly now: number;
}
export interface StampedPage {
  querySelectorAll(selector: string): Iterable<{ getAttribute(name: string): string | null }>;
}

function wordsLanded(item: Item, pageWords: string): boolean {
  const blocks = listOf(item.new_blocks);
  if (blocks.length > 0) return blocks.every((block) => pageWords.includes(exactWords(block.html)));
  const after = normalizeText(savedWords(item.after ?? ""));
  return after !== "" && pageWords.includes(after);
}

function stampIsMissing(item: Item, { stamps, stampCarriable }: PageCheckOptions): boolean {
  const stamp = item.region.ref?.stamp;
  if (!stamps || stampCarriable !== true || !stamp) return false;
  return !stamps.has(stamp);
}

function askedLately(item: Item, now: number): boolean {
  const asked = pageCheckReopen(item);
  return asked !== null && now - Date.parse(asked.at) < CHECK_REOPEN_COOLDOWN_MS;
}

function reasonFor(item: Item, pageWords: string, options: PageCheckOptions): "stamp" | null {
  if (!isHandEdit(item) || item.state !== STATE.HANDLED) return null;
  if (answeredPageCheckReopen(item) || !stampIsMissing(item, options) || askedLately(item, options.now)) return null;
  return pageWords !== "" && wordsLanded(item, pageWords) ? PAGE_CHECK_REASON.STAMP : null;
}

export function pageCheckReasonFor(item: Item, pageText: string, options: PageCheckOptions): "stamp" | null {
  return reasonFor(item, normalizeText(pageText), options);
}

export function pageCheckIds(items: readonly Item[], pageText: string, options: PageCheckOptions): readonly string[] {
  const takenBack = takenBackIds(items);
  const pageWords = normalizeText(pageText);
  return items.filter((item) => !takenBack.has(item.id) && reasonFor(item, pageWords, options) !== null).map((item) => item.id);
}

export function pageTextOf(root: TextSourceNode | null): string {
  return root ? blockTextFromNode(root) : "";
}

export function pageCheckOptions(
  root: StampedPage | null,
  given: { readonly stampCarriable?: boolean | null; readonly now?: number } = {}
): PageCheckOptions {
  const carriers = root ? [...root.querySelectorAll("[" + STAMP_ATTR + "]")] : null;
  const stamps = carriers?.flatMap((carrier) => carrier.getAttribute(STAMP_ATTR) || []);
  return {
    stamps: stamps ? new Set(stamps) : null,
    stampCarriable: given.stampCarriable ?? null,
    now: given.now ?? Date.now()
  };
}
