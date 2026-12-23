/*
 * read-when: Changing what ending a review says or counts.
 */

import { STATE } from "../../../contract/record.ts";
import type { Item } from "../../../contract/record.ts";
import { isUnansweredReady } from "../../../domain/item-status.ts";

export interface EndCounts {
  readonly unanswered: number;
  readonly drafts: number;
}

export const END_REVIEW: {
  readonly LABEL: string;
  readonly TITLE: string;
  readonly ENDED_TITLE: string;
  readonly NOTHING_PENDING: string;
  readonly KEPT: string;
  readonly CONFIRM: string;
  readonly CANCEL: string;
  readonly CLOSE: string;
  readonly WORKING: string;
  readonly ENDED: string;
  readonly ENDED_WITH_LIST: string;
  readonly ENDED_NO_EDITS: string;
  readonly UNSENT: string;
  readonly FAILED: string;
} = {
  LABEL: "End this review, close it and show your hand edits",
  TITLE: "End this review?",
  ENDED_TITLE: "Review ended",
  NOTHING_PENDING: "Nothing is waiting on an agent.",
  KEPT: "Your work is kept either way. Ending closes the review and shows your hand edits.",
  CONFIRM: "End review",
  CANCEL: "Keep reviewing",
  CLOSE: "Close",
  WORKING: "Ending…",
  ENDED: "Your work is saved.",
  ENDED_WITH_LIST: "Your hand edits are listed under Active, and saved to a file.",
  ENDED_NO_EDITS: "You made no hand edits this session.",
  UNSENT: "Some of your typing had not reached the helper yet. It is kept in this browser and goes out on the next load.",
  FAILED: "The review was not ended. Your work is kept in this browser. Try again in a moment."
};

export function endReviewCounts(items: readonly Item[] | null | undefined): EndCounts {
  let unanswered = 0;
  let drafts = 0;
  for (const item of items ?? []) {
    if (item.state === STATE.DRAFT) drafts += 1;
    else if (isUnansweredReady(item)) unanswered += 1;
  }
  return { unanswered, drafts };
}

function plural(count: number, one: string, many: string): string {
  return count === 1 ? one : many;
}

export function unfinishedSentence(counts: Partial<EndCounts> | null | undefined): string {
  const unanswered = counts?.unanswered ?? 0;
  const drafts = counts?.drafts ?? 0;
  const waiting = String(unanswered) + " " + plural(unanswered, "thread is", "threads are") + " still waiting on an agent";
  const unsent =
    String(drafts) +
    " " +
    plural(drafts, "draft has", "drafts have") +
    " not been marked ready, so no agent has seen " +
    plural(drafts, "it", "them");
  if (unanswered && drafts) return waiting + ", and " + unsent + ".";
  if (unanswered) return waiting + ".";
  if (drafts) return unsent + ".";
  return END_REVIEW.NOTHING_PENDING;
}
