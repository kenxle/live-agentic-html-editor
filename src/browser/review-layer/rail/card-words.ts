/*
 * read-when: Changing the line of a folded card, or a card shows for a draft that changed nothing.
 */

import { KIND, PLACEMENT, STATE } from "../../../contract/record.ts";
import { emphasisRuns } from "../../../domain/comparison.ts";
import { textOf } from "../../../domain/block-text.ts";
import { reviewerNote } from "../../../domain/page-check.ts";
import { normalizeText } from "../../../domain/text.ts";
import { stringOrNull } from "../../../domain/values.ts";
import type { StoredItem } from "../../../domain/values.ts";
import { choiceAnswerText } from "./choice-answer.ts";
import type { ChoicePage } from "./choice-answer.ts";
import { runSummary } from "./run-summary.ts";

export const COLLAPSED_LINE_MAX = 60;

function oneLine(value: string | null | undefined): string {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

export function clipAtWord(text: string | null | undefined, max: number = COLLAPSED_LINE_MAX): string {
  const value = oneLine(text);
  const limit = max > 0 ? max : COLLAPSED_LINE_MAX;
  if (value.length <= limit) return value;
  const space = value.slice(0, limit + 1).lastIndexOf(" ");
  const kept = value.slice(0, space > 0 ? space : limit);
  return kept.replace(/[\s,.;:!?-]+$/, "") + "…";
}

export function collapsedLineText(item: StoredItem | null | undefined, max?: number, page?: ChoicePage | null): string {
  if (!item) return "";
  const run = runSummary(item);
  if (run) return clipAtWord(run.first, max);
  const quote = oneLine(item.context?.quote);
  const change = oneLine(item.change);
  const note = oneLine(reviewerNote({ note: stringOrNull(item.note) }));
  switch (item.kind) {
    case KIND.CHOICE:
      return clipAtWord(oneLine(choiceAnswerText(item, page)) || quote, max);
    case KIND.NOTE:
      return clipAtWord(note || quote || change, max);
    case KIND.EDIT:
    case KIND.FORMAT_ONLY:
    case KIND.DELETE:
      return clipAtWord(change || quote || note, max);
    case KIND.COMMENT:
      return clipAtWord(quote || note || change, max);
  }
}

function wordsOfHtml(html: unknown): string {
  return normalizeText(textOf(typeof html === "string" ? html : ""));
}

function hasNewWords(item: StoredItem): boolean {
  return (item.new_blocks ?? []).some((block) => wordsOfHtml(block.html) !== "");
}

export function isBlankStartDraft(item: StoredItem | null | undefined): boolean {
  if (!item || item.state !== STATE.DRAFT || item.placement !== PLACEMENT.START_OF_CONTAINER) return false;
  return !hasNewWords(item) && normalizeText(item.after || "") === "";
}

export function isUnchangedDraft(item: StoredItem | null | undefined): boolean {
  if (!item || item.state !== STATE.DRAFT) return false;
  if (item.kind !== KIND.EDIT && item.kind !== KIND.FORMAT_ONLY) return false;
  if (item.anchor_tag_after || hasNewWords(item) || (item.remove_blocks ?? []).length > 0) return false;
  const noAfter = item.after === null || item.after === undefined;
  const noAfterHtml = item.after_html === null || item.after_html === undefined;
  if (noAfter && noAfterHtml && typeof item.anchor_after_html !== "string") return true;
  if (normalizeText(item.before || "") !== normalizeText(item.after || "")) return false;
  const before = stringOrNull(item.before_html);
  const after = stringOrNull(item.anchor_after_html) ?? stringOrNull(item.after_html);
  if (before === null || after === null) return before === after;
  return JSON.stringify(emphasisRuns(before)) === JSON.stringify(emphasisRuns(after));
}

export function isQuietDraft(item: StoredItem | null | undefined): boolean {
  return isBlankStartDraft(item) || isUnchangedDraft(item);
}

export function emptyPageLines(fileName: string | null | undefined): readonly string[] {
  const name = fileName?.trim() ?? "";
  return [
    "Nothing written yet",
    name ? "Start typing. Your notes go to " + name + "." : "Start typing.",
    "Each time you stop writing, everything you wrote in that sitting becomes one thread here, and the agent places it in the file.",
    "The agent only places your words. It organizes the notes when you ask it to."
  ];
}
