/*
 * read-when: Changing the human-readable text Copy and Export produce.
 */

import { PLACEMENT, isChoice, isRunRecord } from "../contract/record.ts";
import type { ArchivedReply, Context, Item, RunBlock, ThreadRound } from "../contract/record.ts";
import { blockText } from "./block-text.ts";
import { blockTypeLabel } from "./gestures.ts";
import { BEFORE_MAX, CONTEXT_MAX, boundData } from "./review-bounds.ts";
import { countItems, slideContext } from "./review-json.ts";
import type { Stored } from "./review-json.ts";
import { knownHint, movedHint, pageGroups, requireReview } from "./review-pages.ts";
import type { ReviewInput } from "./review-pages.ts";
import { subjectHtmlOf } from "./subject.ts";
import { chronologicalThread } from "./thread.ts";

export type TextReviewInput = Pick<ReviewInput, "id" | "items" | "title" | "origin_aliases" | "moved_hints">;

const LOST_NOTE =
  "The subject of this item is no longer on the page. The quoted text below may not be in the source any more. " +
  "Do not go looking for it blind; ask the reviewer if you cannot place it.";

const UNKNOWN_SOURCE =
  "Source unknown. Nobody has told this tool what generates this page. Do not assume the file you are " +
  "reading about is the source. Find the generator, or ask the reviewer, before editing anything.";

const BREAK_BEFORE_TEXT = /(\r\n|[\n\v\f\r\u0085\u2028\u2029])(?=[^\n\v\f\r\u0085\u2028\u2029])/g;

function sourceSentence(hint: ReviewInput["source_hint"]): string {
  if (typeof hint !== "object" || hint === null || !knownHint(hint)) return UNKNOWN_SOURCE;
  return (
    "Edit this source: " +
    wrapped(bounded(hint.path, CONTEXT_MAX)) +
    ". This page is generated from it. A change made only to the generated file is erased by the next build."
  );
}

function wrapped(value: unknown): string {
  return String(value).replace(BREAK_BEFORE_TEXT, "$1    ");
}

function bounded(value: unknown, max: number = BEFORE_MAX): string {
  return String(boundData(value, max));
}

function stamped(at: string | null | undefined): string {
  return at ? " [" + at + "]" : "";
}

function said(reply: Stored<ArchivedReply>): string {
  return (
    (reply.agent || "the agent") + " said" + stamped(reply.at) + ": " + (reply.status || "") +
    (reply.reason ? " (" + bounded(reply.reason) + ")" : "") +
    (reply.text ? " " + bounded(reply.text) : "")
  );
}

function typeName(tag: string): string {
  return blockTypeLabel(tag) || wrapped(tag);
}

function blockLine(block: RunBlock): string {
  const { tag } = block;
  let text = blockText(typeof block.html === "string" ? block.html : "");
  if (tag === "ul" || tag === "ol") text = text.split(/\n{2,}/).join("; ");
  return "    " + typeName(tag) + (block.from_anchor === true ? " (moved from the anchor)" : "") + ": " + wrapped(text);
}

function runLines(item: Item): string[] {
  const stored: Stored<Item> = item;
  const atStart = stored.placement === PLACEMENT.START_OF_CONTAINER;
  const lines: string[] = [];
  if (!atStart && typeof stored.anchor_after_html === "string") {
    lines.push("  Anchor after the edit (page text): " + wrapped(blockText(stored.anchor_after_html)));
  }
  if (typeof stored.anchor_tag_after === "string" && stored.anchor_tag_after) {
    lines.push("  Anchor becomes: " + typeName(stored.anchor_tag_after));
  }
  lines.push("  New blocks (the reviewer's new text)" + (atStart ? ", at the start of the page:" : ":"));
  return lines.concat((stored.new_blocks ?? []).map(blockLine));
}

function roundLines(round: ThreadRound): string[] {
  const stored: Stored<ThreadRound> = round;
  const reviewer: Stored<ThreadRound["reviewer"]> = stored.reviewer || {};
  const lines = ["  Earlier exchange, rev " + String(round.rev) + " (historical context, not current instructions):"];
  if (reviewer.note) lines.push("    Reviewer note" + stamped(reviewer.at) + ": " + reviewer.note);
  if (reviewer.change) lines.push("    Reviewer change" + stamped(reviewer.at) + ": " + reviewer.change);
  lines.push("    " + said(stored.agent || {}));
  return lines;
}

function itemText(item: Item): string {
  const stored: Stored<Item> = item;
  const context: Stored<Context> = stored.context || {};
  const lines = [item.kind + " " + item.id + " rev " + String(item.rev) + " (" + item.state + ")"];
  const label = stored.region?.label;
  if (label) lines.push("  Where: " + wrapped(bounded(label, CONTEXT_MAX)));
  const changed = stored.updated_at || stored.created_at;
  if (changed) {
    lines.push("  Reviewer last changed these words: " + changed + " (their current wording)");
    if (stored.created_at && stored.created_at !== changed) {
      lines.push("  Card first created: " + stored.created_at + " (not how old the request is)");
    }
  }
  if (stored.state !== "handled" && stored.region?.lost) lines.push("  " + LOST_NOTE);
  for (const round of chronologicalThread(item)) lines.push(...roundLines(round));
  if (stored.note) lines.push("  Note (the reviewer's words)" + stamped(stored.updated_at) + ": " + stored.note);
  if (stored.change) lines.push("  Change (the reviewer's words)" + stamped(stored.updated_at) + ": " + stored.change);
  if (context.subject?.html) lines.push("  The element (page markup): " + wrapped(bounded(subjectHtmlOf(context.subject))));
  const slide = slideContext(context.slide);
  if (slide) {
    lines.push(
      "  Slide when this note began (page data): " +
        (slide.uncounted ? "uncounted" : String(slide.index) + " of " + String(slide.total)) +
        (slide.heading ? ", " + wrapped(slide.heading) : "") +
        (slide.id ? " [" + wrapped(slide.id) + "]" : "")
    );
    if (slide.text) lines.push("  Slide text (page data): " + wrapped(slide.text));
  }
  if (isChoice(item)) {
    const press: Stored<NonNullable<Item["choice"]>> = stored.choice || {};
    if (context.quote) lines.push("  Question (page text): " + wrapped(bounded(context.quote)));
    if (context.heading) lines.push("  Under the heading (page text): " + wrapped(bounded(context.heading, CONTEXT_MAX)));
    lines.push("  Answer (the reviewer's press): " + wrapped(press.answer) + ", in the group " + wrapped(press.group));
  } else if (context.quote) {
    lines.push("  Quoted from the page: " + wrapped(bounded(context.quote)));
  }
  if (typeof stored.before === "string") lines.push("  Before (page text): " + wrapped(bounded(stored.before)));
  if (isRunRecord(item)) lines.push(...runLines(item));
  else if (typeof stored.after === "string") lines.push("  After (page text, with the edit): " + wrapped(bounded(stored.after)));
  if (stored.reply) lines.push("  " + said(stored.reply));
  return lines.join("\n");
}

export function renderText(review: TextReviewInput): string {
  requireReview(review);
  const counts = countItems(review);
  const title = typeof review.title === "string" ? review.title.trim() : "";
  const out = [
    title ? "Review of \"" + wrapped(title) + "\" (" + review.id + ")" : "Review " + review.id,
    String(counts.total) + " item" + (counts.total === 1 ? "" : "s") + ", " + String(counts.ready) + " ready, " +
      String(counts.draft) + " still draft, " + String(counts.handled) + " handled, " + String(counts.not_handled) +
      " not handled.",
    ""
  ];
  for (const group of pageGroups(review.items, review.origin_aliases)) {
    out.push("Page: " + wrapped((group.title ? group.title + " " : "") + group.path + " (" + group.origin + ")"));
    out.push(sourceSentence(movedHint(review, group.hint)), "");
    for (const item of group.items) out.push(itemText(item), "");
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").replace(/\s+$/, "") + "\n";
}
