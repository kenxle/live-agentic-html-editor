/*
 * read-when: Replay writes an edit it should not, or calls a landed edit a conflict.
 */

import { KIND } from "../../../contract/record.ts";
import type { Item } from "../../../contract/record.ts";
import { acceptedPageTexts } from "../../../domain/accepted-page-texts.ts";
import { blockText, savedWords } from "../../../domain/block-text.ts";
import { COMPARISON_MODE, emphasisRuns, equalsInMode } from "../../../domain/comparison.ts";
import type { EmphasisRun } from "../../../domain/comparison.ts";
import { comparisonFields, comparisonMode, priorAfters } from "../../../domain/item-revisions.ts";
import { normalizeBlockText, normalizeText } from "../../../domain/text.ts";
import { linesOf, piecesOf, splitApplied } from "./split-pieces.ts";

export const BRANCH: {
  readonly ALREADY_APPLIED: "already_applied";
  readonly REAPPLY: "reapply";
  readonly EARLIER_REVISION: "earlier_revision";
  readonly CONTENT_CHANGED: "content_changed";
} = {
  ALREADY_APPLIED: "already_applied",
  REAPPLY: "reapply",
  EARLIER_REVISION: "earlier_revision",
  CONTENT_CHANGED: "content_changed"
};
export type Branch = (typeof BRANCH)[keyof typeof BRANCH];
export type Verdict =
  | { readonly branch: typeof BRANCH.ALREADY_APPLIED }
  | { readonly branch: typeof BRANCH.REAPPLY }
  | { readonly branch: typeof BRANCH.EARLIER_REVISION; readonly earlierAfter: string }
  | { readonly branch: typeof BRANCH.CONTENT_CHANGED };
export interface PageState {
  readonly text: string;
  readonly html?: string | null;
  readonly following?: readonly string[] | null;
}

const APPLIED: Verdict = { branch: BRANCH.ALREADY_APPLIED };
const REAPPLY: Verdict = { branch: BRANCH.REAPPLY };
const CHANGED: Verdict = { branch: BRANCH.CONTENT_CHANGED };

export function markupSaysAfter(item: Item): boolean {
  if (!item.after_html || typeof item.after !== "string") return false;
  return savedWords(blockText(item.after_html)) === savedWords(item.after);
}

function covers(have: readonly EmphasisRun[], tag: EmphasisRun["tag"], text: string): boolean {
  return have.some((run) => run.tag === tag && run.text.includes(text));
}

export function missingEmphasis(afterHtml: string, html: string): boolean {
  const wanted = emphasisRuns(afterHtml);
  if (wanted.length === 0) return false;
  const have = emphasisRuns(html);
  return wanted.some(({ tag, text }) => {
    if (tag === "not-bold") return covers(have, "strong", text);
    if (tag === "not-italic") return covers(have, "em", text);
    return !covers(have, tag, text);
  });
}

export function formattingLost(item: Item, html: string): boolean {
  if (item.kind !== KIND.EDIT || !item.after_html || !markupSaysAfter(item)) return false;
  return missingEmphasis(item.after_html, html);
}

function reflowed(item: Item, pageText: string): Verdict | null {
  if (item.kind !== KIND.EDIT) return null;
  const after = item.after === null ? null : normalizeText(savedWords(item.after));
  const before = item.before === null ? null : normalizeText(savedWords(item.before));
  const here = normalizeText(pageText);
  if (here === "" || after === before) return null;
  if (here === after) return APPLIED;
  if (item.before === null || here !== before) return null;
  return linesOf(pageText).length <= piecesOf(item.before).length ? REAPPLY : null;
}

export function compare(item: Item, page: PageState | null): Verdict {
  const isDelete = item.kind === KIND.DELETE;
  if (page === null) {
    if (isDelete) return APPLIED;
    throw new TypeError("replay.compare: only a delete can be compared with a block that is gone, not a " + item.kind + " record");
  }
  const mode = comparisonMode(item);
  const fields = comparisonFields(item);
  const isMarkup = mode === COMPARISON_MODE.STRUCTURE;
  const text = normalizeBlockText(page.text);
  const pageSays = (value: string | null): boolean =>
    typeof value === "string" && (isMarkup ? equalsInMode(mode, page.text, value) : text === savedWords(value));
  const isAccepted = (): boolean =>
    acceptedPageTexts(item).some((said) => (isMarkup ? pageSays(said) : text === normalizeBlockText(said)));

  if (isDelete) return pageSays(item[fields.before]) || isAccepted() ? REAPPLY : CHANGED;
  if (pageSays(item[fields.after])) {
    return typeof page.html === "string" && formattingLost(item, page.html) ? REAPPLY : APPLIED;
  }
  if (splitApplied(item, page.text, page.following ?? null)) return APPLIED;
  if (pageSays(item[fields.before])) return REAPPLY;
  const earlierAfter = priorAfters(item, fields.after).find(pageSays);
  if (earlierAfter !== undefined) return { branch: BRANCH.EARLIER_REVISION, earlierAfter };
  if (isAccepted()) return REAPPLY;
  return reflowed(item, page.text) ?? CHANGED;
}
