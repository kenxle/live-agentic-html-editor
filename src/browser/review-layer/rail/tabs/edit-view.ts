/*
 * read-when: Changing what an edit's card says.
 */

import { KIND } from "../../../../contract/record.ts";
import type { Item, Kind } from "../../../../contract/record.ts";
import { blockText } from "../../../../domain/block-text.ts";
import { structureOf } from "../../../../domain/comparison.ts";
import { NOT_BOLD_TAG, NOT_ITALIC_TAG } from "../../../../domain/formatting.ts";
import { normalizeText } from "../../../../domain/text.ts";
import { runSummary } from "../run-summary.ts";
import type { RunSummary } from "../run-summary.ts";

export interface EditView {
  readonly kind: Kind;
  readonly said: string;
  readonly run: RunSummary | null;
  readonly pair: { readonly before: string; readonly after: string; readonly emptyAfter: boolean } | null;
  readonly structure: string;
}

export const DELETED_TEXT = "Deleted";

const FOCUS_KEEP_WORDS = 6;
const FOCUS_MIN_CUT = 40;

export function focusPair(before: string, after: string): { readonly before: string; readonly after: string } {
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start += 1;
  let end = 0;
  while (
    end < before.length - start &&
    end < after.length - start &&
    before[before.length - 1 - end] === after[after.length - 1 - end]
  ) {
    end += 1;
  }
  let cutFront = 0;
  if (start > FOCUS_MIN_CUT) {
    const kept = before.slice(0, start).split(/(\s+)/).slice(-FOCUS_KEEP_WORDS * 2).join("");
    cutFront = Math.max(0, start - kept.length);
  }
  let cutBack = 0;
  if (end > FOCUS_MIN_CUT) {
    const kept = before.slice(before.length - end).split(/(\s+)/).slice(0, FOCUS_KEEP_WORDS * 2).join("");
    cutBack = Math.max(0, end - kept.length);
  }
  const lead = cutFront > 0 ? "..." : "";
  const tail = cutBack > 0 ? "..." : "";
  return {
    before: lead + before.slice(cutFront, before.length - cutBack) + tail,
    after: lead + after.slice(cutFront, after.length - cutBack) + tail
  };
}

const RESET_PHRASES: ReadonlyMap<string, { readonly off: string; readonly back: string }> = new Map([
  [NOT_BOLD_TAG, { off: "took the bold off", back: "put the bold back" }],
  [NOT_ITALIC_TAG, { off: "took the italic off", back: "put the italic back" }]
]);

function tagCounts(html: string): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  for (const found of structureOf(html).matchAll(/<([a-z0-9-]+)>/g)) {
    const name = found[1];
    if (name !== undefined) counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return counts;
}

function times(count: number): string {
  return count > 1 ? " x" + String(count) : "";
}

export function structuralSummary(beforeHtml: string, afterHtml: string): string {
  const before = tagCounts(beforeHtml);
  const after = tagCounts(afterHtml);
  const names = [...new Set([...before.keys(), ...after.keys()])].sort();
  const added: string[] = [];
  const removed: string[] = [];
  const resets: string[] = [];
  for (const name of names) {
    const delta = (after.get(name) ?? 0) - (before.get(name) ?? 0);
    if (delta === 0) continue;
    const reset = RESET_PHRASES.get(name);
    if (reset) resets.push(delta > 0 ? reset.off : reset.back);
    else if (delta > 0) added.push("<" + name + ">" + times(delta));
    else removed.push("<" + name + ">" + times(-delta));
  }
  const parts: string[] = [];
  if (added.length) parts.push("added " + added.join(" "));
  if (removed.length) parts.push("removed " + removed.join(" "));
  parts.push(...resets);
  return parts.length ? parts.join(", ") : "the markup changed";
}

export function wholePair(item: Item): { readonly before: string; readonly after: string } {
  const before = item.before ?? "";
  if (item.kind === KIND.DELETE) return { before, after: DELETED_TEXT };
  if (item.kind !== KIND.FORMAT_ONLY) return { before, after: item.after ?? "" };
  const words = item.after ?? before;
  return { before: words, after: words };
}

function anchorPair(item: Item): EditView["pair"] {
  if (typeof item.anchor_after_html !== "string") return null;
  const before = blockText(item.before_html ?? "");
  const after = blockText(item.anchor_after_html);
  if (normalizeText(before) === normalizeText(after) && !item.anchor_tag_after) return null;
  return { before, after, emptyAfter: false };
}

function cutPair(item: Item): EditView["pair"] {
  const whole = wholePair(item);
  const emptyAfter = item.kind === KIND.DELETE || (item.kind !== KIND.FORMAT_ONLY && !item.after);
  return { ...focusPair(whole.before, whole.after), emptyAfter };
}

export function editView(item: Item): EditView {
  const run = runSummary(item);
  const structural = !run && item.kind === KIND.FORMAT_ONLY;
  return {
    kind: item.kind,
    said: run ? "" : (item.change ?? ""),
    run,
    pair: run ? anchorPair(item) : cutPair(item),
    structure: structural ? structuralSummary(item.before_html ?? "", item.after_html ?? "") : ""
  };
}
