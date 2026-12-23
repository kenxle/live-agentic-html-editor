/*
 * read-when: Undoing an edit or a deletion does the wrong thing, here or for the agent.
 */

import { failure } from "../../../contract/failures.ts";
import { KIND, PLACEMENT, STATE, emptyRegion, hasRunFields } from "../../../contract/record.ts";
import type { Context, Item, Kind, Region } from "../../../contract/record.ts";
import { REPLY_STATUS } from "../../../contract/replies.ts";
import type { ReplyStatus } from "../../../contract/replies.ts";
import { cleanMarkup } from "../../../domain/clean-markup.ts";
import { ACTOR, canDelete, replyApplies, undoTakesBack } from "../../../domain/lifecycle.ts";
import { revertOf, takenBackIds } from "../../../domain/revert.ts";
import { swapTag, writeBlock } from "../anchoring/block-build.ts";
import { placeCaretAtStart } from "../anchoring/selection.ts";
import { forgetTaken, keepTaken, takenBlock } from "../review/taken-blocks.ts";
import type { TakenBlock } from "../review/taken-blocks.ts";
import type { UndoneEdits } from "../storage/undone-edits.ts";
import { deletedBlock, wasCommitted } from "./edit-record.ts";
import type { EditOrigin } from "./edit-record.ts";
import type { EditRecords } from "./edit-records.ts";
import type { RecordFinder } from "./record-finder.ts";
import { compareVersions, versionOfMarkup } from "./run-fields.ts";
import type { BlockVersion } from "./run-fields.ts";
import { write } from "./write-epoch.ts";

export interface UndoResult {
  readonly reverted: boolean;
  readonly kind: Kind | null;
  readonly reason: string | null;
  readonly revert?: string | null;
}
export interface RetireResult {
  readonly retired: boolean;
  readonly kind: Kind | null;
  readonly reason: string | null;
}
export interface TakeBack {
  deleteBlock: (block: Element, existing: Item | null) => Item | null;
  undo: (id: string) => UndoResult;
  retire: (id: string) => RetireResult;
  answeredAfterUndo: (id: string, rev: unknown, status: ReplyStatus | null | undefined) => string | null;
}

type Spot =
  | { readonly kind: "shown"; readonly element: Element; readonly added: readonly Element[] }
  | { readonly kind: "taken"; readonly taken: TakenBlock }
  | { readonly kind: "missing"; readonly reason: string };
type FoundSpot = Exclude<Spot, { readonly kind: "missing" }>;

export const UNDO_ALREADY_TAKEN_BACK = "You already took this change back. The agent has been asked to remove it from the source.";
const STORAGE_FULL = failure("STORAGE_QUOTA").message;

function beforeOf(item: Item): BlockVersion {
  return { text: item.before, html: item.before_html };
}

function fill(element: Element, { text, html }: BlockVersion): void {
  if (html === null) element.textContent = text ?? "";
  else element.innerHTML = cleanMarkup(html, { keepWhitespace: true });
}

function restoreAnchor(anchor: Element, item: Item): Element {
  const tag = item.region.ref?.fingerprint?.tag ?? anchor.tagName;
  const element = swapTag<Element, ChildNode>(anchor, tag) ?? anchor;
  const built = item.before_html === null ? null : writeBlock<Element, Text>(tag, item.before_html, anchor.ownerDocument);
  if (built) element.replaceChildren(...built.childNodes);
  else fill(element, beforeOf(item));
  return element;
}

function showBefore(block: Element, item: Item): void {
  const before = beforeOf(item);
  if (before.html !== null && compareVersions(before, versionOfMarkup(block.innerHTML)).changed) fill(block, before);
}

function restoreTaken({ block, parent, next }: TakenBlock, item: Item): Element {
  parent.insertBefore(block, next?.parentNode === parent ? next : null);
  showBefore(block, item);
  return block;
}

function restore(spot: FoundSpot, item: Item): Element {
  return write("editing.undo", () => {
    if (spot.kind === "taken") return restoreTaken(spot.taken, item);
    for (const block of spot.added) block.remove();
    if (item.placement === PLACEMENT.START_OF_CONTAINER) return spot.element;
    if (hasRunFields(item)) return restoreAnchor(spot.element, item);
    fill(spot.element, beforeOf(item));
    return spot.element;
  });
}

export function createTakeBack(options: {
  readonly reviewId: string;
  readonly records: EditRecords;
  readonly finder: RecordFinder;
  readonly undone: UndoneEdits;
  readonly originOf: (element: Element) => EditOrigin;
  readonly leaveSession: (id: string) => void;
  readonly replay: (reason: "commit" | "undo") => void;
}): TakeBack {
  const { reviewId, records, finder, undone, originOf, leaveSession, replay } = options;

  const spotOf = (item: Item): Spot => {
    if (item.kind === KIND.DELETE) {
      const taken = takenBlock(item.id);
      if (!taken) return { kind: "missing", reason: "nothing is remembered about where this block was" };
      if (taken.parent.isConnected) return { kind: "taken", taken };
      return { kind: "missing", reason: "the container this block lived in is gone from the page" };
    }
    const element = finder.placeOf(item);
    if (element) return { kind: "shown", element, added: finder.ownBlocks(item, element) };
    const what = hasRunFields(item) ? "anchor" : "region";
    return { kind: "missing", reason: "the " + what + " this record points at is not on the page" };
  };

  const placeFor = (item: Item, spot: FoundSpot): { readonly region: Region; readonly context: Context } => {
    const own = { region: { ...emptyRegion(), ref: item.region.ref, label: item.region.label }, context: item.context };
    if (spot.kind === "taken" || item.placement === PLACEMENT.START_OF_CONTAINER) return own;
    const now = originOf(spot.element);
    return { region: now.region ?? own.region, context: now.context ?? own.context };
  };

  const putBack = (item: Item, spot: FoundSpot): Element => {
    const element = restore(spot, item);
    forgetTaken(item.id);
    finder.remember(item.id, element);
    placeCaretAtStart(element);
    return element;
  };

  const askBack = (item: Item, spot: FoundSpot): string | null => {
    const back = revertOf(item, placeFor(item, spot));
    const kept = records.saveNow(back, "reverted", { immediate: "ready" }, () => {
      finder.remember(back.id, putBack(item, spot));
    });
    if (kept === "refused") return null;
    if (item.state !== STATE.HANDLED) records.drop(item, "undone");
    return back.id;
  };

  const dropEdit = (item: Item, spot: FoundSpot): boolean => {
    if (wasCommitted(item)) undone.keepUndone(reviewId, { item, ...placeFor(item, spot) });
    const kept = records.drop(item, "undone", () => {
      putBack(item, spot);
    });
    if (kept === "refused") undone.dropUndone(reviewId, item.id);
    return kept === "saved";
  };

  return {
    deleteBlock: (block, existing) => {
      const { parentNode: parent, nextSibling: next } = block;
      if (!parent) return null;
      const before = existing ? beforeOf(existing) : versionOfMarkup(block.innerHTML);
      const item = deletedBlock(before, () => originOf(block), existing);
      const kept = records.saveNow(item, "deleted", { immediate: "ready" }, () => {
        keepTaken(item.id, { block, parent, next });
        finder.forget(item.id);
        write("editing.delete", () => {
          showBefore(block, item);
          block.remove();
        });
        leaveSession(item.id);
      });
      if (kept === "refused") return null;
      replay("commit");
      return item;
    },

    undo: (id) => {
      const item = records.current(id);
      if (!item) return { reverted: false, kind: null, reason: "no record " + id };
      const { kind } = item;
      const drops = !undoTakesBack(item) && canDelete(item.state, ACTOR.REVIEWER);
      if (!drops && takenBackIds(records.all()).has(id)) {
        return { reverted: false, kind, reason: UNDO_ALREADY_TAKEN_BACK, revert: null };
      }
      leaveSession(id);
      const spot = spotOf(item);
      if (spot.kind === "missing") return { reverted: false, kind, reason: spot.reason };
      const revert = drops ? null : askBack(item, spot);
      if (drops ? !dropEdit(item, spot) : revert === null) return { reverted: false, kind, reason: STORAGE_FULL };
      replay("undo");
      return { reverted: true, kind, reason: null, revert };
    },

    retire: (id) => {
      const item = records.current(id);
      if (!item) return { retired: false, kind: null, reason: "no record " + id };
      leaveSession(id);
      if (records.drop(item, "undone") === "refused") return { retired: false, kind: item.kind, reason: STORAGE_FULL };
      finder.forget(id);
      forgetTaken(id);
      replay("undo");
      return { retired: true, kind: item.kind, reason: null };
    },

    answeredAfterUndo: (id, rev, status) => {
      const was = undone.undoneEdit(reviewId, id);
      if (!was || !replyApplies(was.item, rev)) return null;
      if (status === REPLY_STATUS.NOT_HANDLED || takenBackIds(records.all()).has(id)) {
        undone.dropUndone(reviewId, id);
        return null;
      }
      const back = revertOf(was.item, { region: was.region, context: was.context });
      const element = finder.placeOf(was.item) ?? finder.placeOf(back);
      if (element) finder.remember(back.id, element);
      if (records.save(back, "reverted", { immediate: "ready" }) === "saved") undone.dropUndone(reviewId, id);
      replay("undo");
      return back.id;
    }
  };
}
