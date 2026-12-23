/*
 * read-when: Changing the two answers to a proofreading question.
 */

import { STATE, isRunRecord } from "../../../../contract/record.ts";
import type { Item } from "../../../../contract/record.ts";
import { REPLY_STATUS } from "../../../../contract/replies.ts";
import type { Suggestion } from "../../../../contract/replies.ts";
import { blockText } from "../../../../domain/block-text.ts";
import { applySuggestions } from "../../../../domain/proofread.ts";
import { REPLY_TEXT_MAX, boundData } from "../../../../domain/review-bounds.ts";
import { continueOnto, threadOf } from "../../../../domain/thread.ts";
import { listOf } from "../../../../domain/values.ts";

export const PROOFREAD: {
  readonly USE_LABEL: "Use the fixes";
  readonly USE_TEXT: "Use the fixes you listed. Change nothing else.";
  readonly KEEP_LABEL: "Keep mine";
  readonly KEEP_TEXT: "Keep mine as written. No changes.";
  readonly WAITING: "Waiting on the agent";
} = {
  USE_LABEL: "Use the fixes",
  USE_TEXT: "Use the fixes you listed. Change nothing else.",
  KEEP_LABEL: "Keep mine",
  KEEP_TEXT: "Keep mine as written. No changes.",
  WAITING: "Waiting on the agent"
};

export interface FixView { readonly where: string; readonly from: string; readonly to: string }
export interface ProofreadOffer { readonly useFixes: Item | null; readonly fixes: readonly FixView[] }

const HTML_READ_MAX = 2000;
const START_MAX = 40;

function startOf(html: string): string {
  const text = blockText(html.slice(0, HTML_READ_MAX)).replace(/\s+/g, " ").trim();
  return text.length > START_MAX ? text.slice(0, START_MAX) + "..." : text;
}

function fixView(item: Item, fix: Suggestion): FixView {
  const block = listOf(item.new_blocks)[fix.block];
  const start = block === undefined ? "" : startOf(block.html);
  return {
    where: "Block " + String(fix.block + 1) + (start === "" ? "" : ": " + start),
    from: boundData(fix.from, REPLY_TEXT_MAX) ?? "",
    to: boundData(fix.to, REPLY_TEXT_MAX) ?? ""
  };
}

function withFixes(item: Item, fixes: readonly Suggestion[]): Item | null {
  if (fixes.length === 0) return null;
  const fixed = applySuggestions(item, fixes);
  return "code" in fixed ? null : continueOnto(item, fixed, { note: PROOFREAD.USE_TEXT });
}

export function proofreadOffer(item: Item): ProofreadOffer | null {
  const reply = item.reply;
  if (reply?.status !== REPLY_STATUS.QUESTION || reply.proofread !== true || !isRunRecord(item)) return null;
  const fixes = listOf(reply.suggestions);
  return { useFixes: withFixes(item, fixes), fixes: fixes.map((fix) => fixView(item, fix)) };
}

export function keepMineRecord(item: Item): Item {
  return continueOnto(item, item, { note: PROOFREAD.KEEP_TEXT });
}

export function answeredProofread(item: Item): boolean {
  if (item.reply || item.state !== STATE.READY) return false;
  if (threadOf(item).at(-1)?.agent.proofread !== true) return false;
  return item.note === PROOFREAD.USE_TEXT || item.note === PROOFREAD.KEEP_TEXT;
}
