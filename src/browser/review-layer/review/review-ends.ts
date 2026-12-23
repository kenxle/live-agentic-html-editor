/*
 * read-when: Review here instead, or ending a review, says or does the wrong thing.
 */

import { failure } from "../../../contract/failures.ts";
import type { Failure } from "../../../contract/failures.ts";
import type { Item } from "../../../contract/record.ts";
import { END_REVIEW, endReviewCounts } from "../rail/end-review-words.ts";
import { FILTER, TAB } from "../rail/rail-names.ts";
import type { EndAnswer, EndOutcome, Rail } from "../rail/rail-types.ts";
import type { EditsTab } from "../rail/tabs/edits.ts";
import type { Store } from "../storage/store.ts";
import type { Sync } from "./sync/sync-types.ts";
import type { TakeoverAnswer } from "./sync/window-hold.ts";

const STILL_OPEN = "The review is still open in another window.";

export async function takeReviewHere(options: {
  readonly reviewId: string;
  readonly store: Pick<Store, "claimWindow">;
  readonly sync: Pick<Sync, "takeover">;
  readonly rail: Pick<Rail, "markRefusalPending" | "showRefusal">;
  readonly isReadOnly: () => boolean;
  readonly onFailure: (failure: Failure) => void;
}): Promise<TakeoverAnswer> {
  const { reviewId, store, sync, rail, isReadOnly, onFailure } = options;
  rail.markRefusalPending();
  const lock = await store.claimWindow(reviewId).catch(() => null);
  const answer = await sync.takeover();
  if (answer.ok) return answer;
  const reason = answer.reason || (lock?.reason ?? STILL_OPEN);
  if (isReadOnly()) rail.showRefusal({ reason, tried: true });
  else if (answer.why !== "no_answer") onFailure(failure("SECOND_WINDOW_REFUSED", reason));
  return answer;
}

export function endReview(options: {
  readonly records: () => readonly Item[];
  readonly sync: Pick<Sync, "endReview">;
  readonly rail: Pick<Rail, "promptEndReview" | "selectTab" | "setActiveFilter">;
  readonly edits: () => Pick<EditsTab, "rowCount" | "exportList">;
}): Promise<EndAnswer> {
  const { records, sync, rail, edits } = options;

  async function listHandEdits(): Promise<string> {
    const tab = edits();
    const count = tab.rowCount();
    rail.selectTab(TAB.ACTIVE);
    if (count === 0) return END_REVIEW.ENDED_NO_EDITS;
    rail.setActiveFilter(FILTER.EDITS);
    const isSaved = await tab.exportList().then((list) => list.ok, () => false);
    return isSaved ? END_REVIEW.ENDED_WITH_LIST : END_REVIEW.ENDED;
  }

  async function run(): Promise<EndOutcome> {
    const ended = await sync.endReview();
    if (!ended.ok) return { ok: false, message: END_REVIEW.FAILED, detail: ended.reason };
    const listed = await listHandEdits();
    return { ok: true, message: ended.unsent ? listed + " " + END_REVIEW.UNSENT : listed };
  }

  return rail.promptEndReview({ ...endReviewCounts(records()), run });
}
