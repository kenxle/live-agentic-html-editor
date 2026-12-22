/*
 * read-when: Keep mine or Take the page's does the wrong thing.
 */

import { STATE, hasRunFields } from "../../../contract/record.ts";
import type { Item } from "../../../contract/record.ts";
import { acceptPageText } from "../../../domain/accepted-page-texts.ts";
import { runClashFor } from "../anchoring/blocks.ts";
import type { ConflictChoice } from "./conflict-card.ts";
import { conflictFor, dropConflict } from "./conflicts.ts";
import type { FlaggedConflict } from "./conflicts.ts";
import { clearLost } from "./lost-state.ts";
import { onPageWrite, replaceLeaf, writeRegion, writeRunAnchor } from "./page-write.ts";
import { placeRun } from "./place-run.ts";
import { forgetGuess } from "./probable-place.ts";
import { bindings, boundPlace, placeOf } from "./record-place.ts";
import type { CertainPlace } from "./record-place.ts";
import { counters, replaying } from "./replay-context.ts";
import type { Replaying } from "./replay-context.ts";
import { clashingBlocks, takePageAnchor, takePageBlock } from "./run-conflict.ts";
import { runAnchorView } from "./run-view.ts";
import { splitWritePlan } from "./split-region.ts";

export type ConflictAnswer =
  | { readonly resolved: true; readonly choice: ConflictChoice; readonly reason: null }
  | { readonly resolved: false; readonly choice: string; readonly reason: string };

export const KEEP_MINE_PARTIAL_MESSAGE: string =
  "Part of your version is still missing from the page. The page holds those paragraphs in its own blocks, " +
  "so nothing was written over them. Your agent has your full version.";

const NOT_ON_PAGE = "the region this record points at is not on the page";

function refused(choice: string, reason: string): ConflictAnswer {
  return { resolved: false, choice, reason };
}

function answered(id: string, choice: ConflictChoice, on: Replaying): ConflictAnswer {
  dropConflict(id, on);
  on.onResolved?.(id);
  return { resolved: true, choice, reason: null };
}

function accept(item: Item, theirs: string, on: Replaying): void {
  acceptPageText(item, theirs);
  on.persist?.(item);
}

function placeNow(item: Item, view: Item, on: Replaying): CertainPlace | null {
  const bound = boundPlace(item);
  if (bound) return bound;
  const found = placeOf(view, on);
  return found.kind === "certain" ? found : null;
}

function sendBack(item: Item, theirs: string, on: Replaying): ConflictAnswer {
  if (!on.reopen) return refused("keep_mine", "no way to send the card back to the agent");
  accept(item, theirs, on);
  on.reopen(item.id);
  return answered(item.id, "keep_mine", on);
}

function retire(id: string, on: Replaying): ConflictAnswer {
  if (!on.editing) return refused("take_theirs", "no editing surface to retire the record with");
  const retired = on.editing.retire(id);
  if (!retired?.retired) return refused("take_theirs", retired?.reason || "the record was not retired");
  dropConflict(id, on);
  on.cards?.removeCard?.(id);
  on.onResolved?.(id);
  return { resolved: true, choice: "take_theirs", reason: null };
}

function keepMine(item: Item, theirs: string, on: Replaying): ConflictAnswer {
  accept(item, theirs, on);
  const place = placeNow(item, item, on);
  if (!place) return refused("keep_mine", NOT_ON_PAGE);
  const plan = splitWritePlan(item, place.element);
  if (plan.kind === "first") counters.regionsWroteMissingPiece += 1;
  if (plan.kind !== "nothing") {
    writeRegion(place, item, plan, "replay.keep_mine");
    counters.regionsWritten += 1;
  }
  bindings.bind(item.id, place.element);
  if (plan.kind !== "whole" && !plan.restIsThere) {
    on.cards?.setCardNotice?.(item.id, KEEP_MINE_PARTIAL_MESSAGE);
    return refused("keep_mine", KEEP_MINE_PARTIAL_MESSAGE);
  }
  clearLost(item, on);
  on.persist?.(item);
  return answered(item.id, "keep_mine", on);
}

function answerRun(item: Item, choice: ConflictChoice, { theirs, blockClash }: FlaggedConflict, on: Replaying): ConflictAnswer {
  const view = runAnchorView(item);
  const place = placeNow(item, view, on);
  if (!place) return refused(choice, NOT_ON_PAGE);
  let target = item;
  let { element } = place;
  const clash = blockClash ? runClashFor<Node, Element>(item, element.ownerDocument, element) : null;
  if (choice === "keep_mine") {
    if (clash || !blockClash) accept(item, theirs, on);
    if (clash) replaceLeaf(clash.element, clashingBlocks(item, clash));
    else if (!blockClash) element = writeRunAnchor(place, view, item.anchor_tag_after ?? null, "replay.keep_mine");
  } else if (clash || !blockClash) {
    target = clash ? takePageBlock(item, clash) : takePageAnchor(item, element);
    on.persist?.(target);
  }
  counters.regionsWritten += 1;
  placeRun(target, element, on);
  clearLost(target, on);
  forgetGuess(target, element, on);
  bindings.bind(item.id, element);
  return answered(item.id, choice, on);
}

function answer(id: string, choice: ConflictChoice, on: Replaying): ConflictAnswer {
  const conflict = conflictFor(id);
  if (!conflict) return refused(choice, "no conflict is flagged on " + id);
  const item = on.itemWithId(id);
  if (choice === "keep_mine" && item?.state === STATE.NOT_HANDLED) return sendBack(item, conflict.theirs, on);
  if (item && conflict.run && hasRunFields(item)) return answerRun(item, choice, conflict, on);
  if (choice === "take_theirs") return retire(id, on);
  return item ? keepMine(item, conflict.theirs, on) : refused(choice, "no record " + id);
}

export function resolveConflict(id: string, choice: string): ConflictAnswer {
  if (choice !== "keep_mine" && choice !== "take_theirs") return refused(choice, "unknown choice " + choice);
  const on = replaying();
  const stop = onPageWrite(on.leaves.wrote);
  try {
    return answer(id, choice, on);
  } finally {
    stop();
  }
}
