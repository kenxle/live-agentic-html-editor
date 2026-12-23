/*
 * read-when: Changing what happens to one record in a pass, or in what order.
 */

import { KIND, STATE, hasRunFields, isChoice, isHandEdit } from "../../../contract/record.ts";
import type { Item } from "../../../contract/record.ts";
import { blockText, blockTextFromNode } from "../../../domain/block-text.ts";
import { isOutstanding, isReplayable } from "../../../domain/item-status.ts";
import { EARLIER_REVISION_MESSAGE, applyRun, isReviewerIn, protectedOutcome } from "./apply-run.ts";
import { clearConflict, conflictFor, dropConflict, endDisplaced, flagConflict } from "./conflicts.ts";
import { clearLost, markLost } from "./lost-state.ts";
import { writeRegion } from "./page-write.ts";
import { forgetGuess, paintCertain } from "./probable-place.ts";
import { BRANCH, compare } from "./record-compare.ts";
import { bindings, boundPlace, committedPlace, groupOf, movedTo, placeOf, stampedPlace } from "./record-place.ts";
import type { CertainPlace } from "./record-place.ts";
import { counters } from "./replay-context.ts";
import type { Outcome, PageWatch, Replaying, SkipReason } from "./replay-context.ts";
import { splitPieces } from "./split-pieces.ts";
import { followingTexts, splitRegion, splitWritePlan } from "./split-region.ts";
import type { SplitRegion } from "./split-region.ts";

export { EARLIER_REVISION_MESSAGE };

function skipped(why: SkipReason, element: Element | null = null): Outcome {
  return { kind: "skipped", why, element };
}

function releaseRefused(item: Item, on: Replaying): void {
  if (conflictFor(item.id)) {
    dropConflict(item.id, on);
    on.onResolved?.(item.id);
  }
  if (item.region.lost) clearLost(item, on);
}

function applyChoice(item: Item, on: Replaying, page: PageWatch): Outcome {
  const group = groupOf(item, on);
  if (group.kind === "no reference") return skipped("no reference");
  if (group.kind === "refused") return markLost(item, group.refusal, on, page);
  bindings.bind(item.id, group.element);
  clearLost(item, on);
  return skipped("nothing to write", group.element);
}

export function applyItem(item: Item, on: Replaying, page: PageWatch): Outcome {
  if (!isOutstanding(item)) return skipped("not outstanding");
  if (!isReplayable(item)) {
    if (item.state === STATE.NOT_HANDLED) releaseRefused(item, on);
    return skipped("not replayed");
  }
  if (isChoice(item)) return applyChoice(item, on, page);
  if (hasRunFields(item)) return applyRun(item, on, page);

  const committed = committedPlace(item, on);
  if (committed) return applyAt(item, committed, on);
  if (isReviewerIn(item, on)) return protectedOutcome(bindings.of(item.id));
  const found = placeOf(item, on);
  if (found.kind === "no reference") return skipped("no reference");
  if (found.kind === "certain") return applyAt(item, found, on);
  const { refusal } = found;
  if (item.kind === KIND.DELETE && refusal.reason === "no_text_match") {
    counters.regionsSkippedEqual += 1;
    clearLost(item, on);
    clearConflict(item.id, on);
    return { kind: "applied", element: null };
  }
  const bound = boundPlace(item);
  if (bound) return applyAt(item, bound, on);
  const stamped = stampedPlace(item, refusal, on);
  if (!stamped) return markLost(item, refusal, on, page);
  forgetGuess(item, stamped.element, on);
  paintCertain(item, stamped.element, on);
  return applyAt(item, stamped, on);
}

function valueOf(item: Item, element: Element): string {
  return item.kind === KIND.FORMAT_ONLY ? element.innerHTML : blockTextFromNode(element);
}

function splitAt(item: Item, element: Element): SplitRegion | null {
  if (!splitPieces(item)) return null;
  const holdsNoVersion = compare(item, { text: valueOf(item, element) }).branch === BRANCH.CONTENT_CHANGED;
  return splitRegion(item, element, holdsNoVersion);
}

function applyAt(item: Item, found: CertainPlace, on: Replaying): Outcome {
  const { id } = item;
  const split = splitAt(item, found.element);
  const place = split ? movedTo(found, split.element) : found;
  const { element } = place;
  bindings.bind(id, element);
  forgetGuess(item, element, on);
  if (on.protect.isProtected(element)) return protectedOutcome(element);
  clearLost(item, on);
  if (!isHandEdit(item)) return skipped("nothing to write", element);

  if (on.commit?.item === id) {
    endDisplaced(id);
    const theirs = on.commit.pageSaid ? blockText(on.commit.pageSaid.html) : null;
    if (theirs !== null) {
      const following = followingTexts(element, (splitPieces(item)?.length ?? 1) - 1);
      if (compare(item, { text: theirs, following }).branch === BRANCH.CONTENT_CHANGED) {
        return flagConflict(item, element, { theirs, displaced: true }, on);
      }
    }
  }

  const theirs = valueOf(item, element);
  const { branch } = compare(item, { text: theirs, html: element.innerHTML, following: split?.following ?? null });
  if (branch === BRANCH.ALREADY_APPLIED) {
    counters.regionsSkippedEqual += 1;
    clearConflict(id, on);
    return { kind: "applied", element };
  }
  if (branch === BRANCH.CONTENT_CHANGED) return flagConflict(item, element, { theirs, displaced: false }, on);

  const plan = splitWritePlan(item, element);
  if (plan.kind === "nothing") {
    counters.regionsRefusedDuplicate += 1;
    return flagConflict(item, element, { theirs, displaced: false }, on);
  }
  if (plan.kind === "first") counters.regionsWroteMissingPiece += 1;
  writeRegion(place, item, plan);
  counters.regionsWritten += 1;
  clearConflict(id, on);
  const earlierRevision = branch === BRANCH.EARLIER_REVISION;
  if (earlierRevision) {
    counters.regionsEarlierRevision += 1;
    on.cards?.setCardNotice?.(id, EARLIER_REVISION_MESSAGE);
  }
  return { kind: "written", element, earlierRevision };
}
