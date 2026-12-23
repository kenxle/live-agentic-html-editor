/*
 * read-when: The block above a reviewer's new blocks is not put back, or is held.
 */

import { PLACEMENT, isRevert } from "../../../contract/record.ts";
import type { Item } from "../../../contract/record.ts";
import { blockText, blockTextFromNode } from "../../../domain/block-text.ts";
import { runClashFor } from "../anchoring/blocks.ts";
import { clearConflict, endDisplaced } from "./conflicts.ts";
import { clearLost, markLost } from "./lost-state.ts";
import { replaceLeaf, writeRunAnchor } from "./page-write.ts";
import { placeRun, wroteAny } from "./place-run.ts";
import { forgetGuess, guessedRunAnchor, isGuessedRunAnchor } from "./probable-place.ts";
import { BRANCH, compare } from "./record-compare.ts";
import type { Verdict } from "./record-compare.ts";
import { bindings, boundPlace, committedPlace, containerPlace, movedTo, placeOf } from "./record-place.ts";
import type { CertainPlace, Refusal } from "./record-place.ts";
import { counters } from "./replay-context.ts";
import type { Outcome, PageWatch, Replaying } from "./replay-context.ts";
import { clashAccepted, clashingBlocks, holdBlockClash, holdRun } from "./run-conflict.ts";
import { anchorUntouched, runAnchorView, runBlocksWritable, runTagHint } from "./run-view.ts";
import { blockHolding } from "./swappable-block.ts";

type FoundAnchor =
  | { readonly kind: "found"; readonly place: CertainPlace }
  | { readonly kind: "guessed"; readonly element: Element }
  | { readonly kind: "refused"; readonly refusal: Refusal }
  | { readonly kind: "no reference" };

export const EARLIER_REVISION_MESSAGE = "An earlier version of this edit had already landed. Your current version was re-applied.";

const NO_CONTAINER: Refusal = {
  bound: false,
  element: null,
  via: "words",
  reason: "no_text_match",
  failureCode: "ANCHOR_NO_TEXT_MATCH",
  considered: 0,
  survivors: 0
};

function isAtContainerStart(item: Item): boolean {
  return item.placement === PLACEMENT.START_OF_CONTAINER;
}

function anchorOf(item: Item, view: Item, on: Replaying, page: PageWatch): FoundAnchor {
  const committed = committedPlace(item, on);
  if (committed) return { kind: "found", place: committed };
  const isContainer = isAtContainerStart(item);
  let refusal = NO_CONTAINER;
  if (isContainer) {
    const container = containerPlace(item, on);
    if (container) return { kind: "found", place: container };
  } else {
    const undone = isRevert(item) && item.reverts !== null ? on.itemWithId(item.reverts) : null;
    const place = placeOf(view, on, { tagAfter: runTagHint(item, undone), placement: item.placement ?? null });
    if (place.kind === "no reference") return place;
    if (place.kind === "certain") return { kind: "found", place };
    refusal = place.refusal;
  }
  const bound = boundPlace(item);
  if (bound) return isGuessedRunAnchor(item.id, bound.element) ? { kind: "guessed", element: bound.element } : { kind: "found", place: bound };
  const mayGuess = !isContainer && !anchorUntouched(item, view) && refusal.reason !== "ambiguous";
  const guess = mayGuess ? guessedRunAnchor(item, on, page.changes()) : null;
  return guess ? { kind: "guessed", element: guess } : { kind: "refused", refusal };
}

function compareAnchor(view: Item, element: Element): { readonly verdict: Verdict; readonly theirs: string } {
  const theirs = view.kind === "format_only" ? element.innerHTML : blockTextFromNode(element);
  return { verdict: compare(view, { text: theirs, html: element.innerHTML }), theirs };
}

export function applyRun(item: Item, on: Replaying, page: PageWatch): Outcome {
  const { id } = item;
  if (on.isTakenBack(id)) return { kind: "skipped", why: "taken back", element: null };
  const view = runAnchorView(item);
  if (!on.element && on.commit?.item !== id && isReviewerIn(item, on)) return protectedOutcome(bindings.of(id));
  const anchor = anchorOf(item, view, on, page);
  if (anchor.kind === "no reference") return { kind: "skipped", why: "no reference", element: null };
  if (anchor.kind === "refused") return markLost(item, anchor.refusal, on, page);

  const isContainer = isAtContainerStart(item);
  const found = anchor.kind === "found" ? anchor.place.element : anchor.element;
  const holder = isContainer || !item.anchor_tag_after ? null : blockHolding(found);
  const element = holder ?? found;
  bindings.bind(id, element);
  if (anchor.kind === "found") forgetGuess(item, element, on);
  if (on.protect.isProtected(element)) return protectedOutcome(element);
  clearLost(item, on);
  if (!runBlocksWritable(item)) return { kind: "skipped", why: "not writable", element };

  const isCompared = !isContainer && !anchorUntouched(item, view);
  if (isCompared && on.commit?.item === id) {
    endDisplaced(id);
    const said = on.commit.pageSaid;
    const theirs = said ? blockText(said.html) : null;
    if (theirs !== null && compare(view, { text: theirs }).branch === BRANCH.CONTENT_CHANGED) {
      return holdRun(item, view, { element, theirs, displaced: true }, on);
    }
  }
  const { verdict, theirs } = isCompared ? compareAnchor(view, element) : { verdict: null, theirs: "" };
  if (verdict?.branch === BRANCH.CONTENT_CHANGED || (verdict && anchor.kind === "guessed")) {
    return holdRun(item, view, { element, theirs, displaced: false }, on);
  }
  if (anchor.kind === "guessed") return markLost(item, NO_CONTAINER, on, page);
  return writeRun(item, view, movedTo(anchor.place, element), verdict, holder ? item.anchor_tag_after ?? null : null, on);
}

function writeRun(item: Item, view: Item, place: CertainPlace, verdict: Verdict | null, tagAfter: string | null, on: Replaying): Outcome {
  const { id } = item;
  const later = on.laterRun(item);
  const clash = runClashFor<Node, Element>(later.item, place.element.ownerDocument, place.element);
  let wrote = false;
  if (clash && !later.handed[clash.index]) {
    if (!clashAccepted(item, clash)) return holdBlockClash(item, place.element, clash, on);
    wrote = replaceLeaf(clash.element, clashingBlocks(item, clash));
  }
  let { element } = place;
  const isTagWrong = tagAfter !== null && element.tagName.toLowerCase() !== tagAfter;
  if (verdict && (verdict.branch !== BRANCH.ALREADY_APPLIED || isTagWrong)) {
    element = writeRunAnchor(place, view, tagAfter);
    wrote = true;
    if (verdict.branch === BRANCH.EARLIER_REVISION) {
      counters.regionsEarlierRevision += 1;
      on.cards?.setCardNotice?.(id, EARLIER_REVISION_MESSAGE);
    }
  }
  clearConflict(id, on);
  if (wroteAny(placeRun(item, element, on))) wrote = true;
  bindings.bind(id, element);
  if (wrote) counters.regionsWritten += 1;
  else counters.regionsSkippedEqual += 1;
  const branch = verdict?.branch ?? (isAtContainerStart(item) ? null : BRANCH.ALREADY_APPLIED);
  return { kind: "run placed", element, branch, wrote };
}

export function isReviewerIn(item: Item, on: Replaying): boolean {
  const open = on.protect.protectedItemId?.();
  return open ? open === item.id : on.protect.isProtected(bindings.of(item.id));
}

export function protectedOutcome(element: Element | null): Outcome {
  counters.regionsSkippedProtected += 1;
  return { kind: "protected", element };
}
