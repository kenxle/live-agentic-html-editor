/*
 * read-when: An edit's state or revision is wrong after typing, typing back or leaving.
 */

import { STATE, hasRunFields } from "../../../contract/record.ts";
import type { Item } from "../../../contract/record.ts";
import { committedEdit, draftEdit, wasCommitted } from "./edit-record.ts";
import type { EditPost, EditRecords, Kept } from "./edit-records.ts";
import { isSameSitting, shapeOf } from "./run-fields.ts";
import type { RecordShape, Sitting, SittingStart } from "./run-fields.ts";

export type CommitOutcome =
  | { readonly kind: "committed"; readonly item: Item }
  | { readonly kind: "unchanged" }
  | { readonly kind: "refused" };
export interface EditSession {
  readonly id: string;
  readonly isNew: boolean;
  item: () => Item;
  key: (sitting: Sitting) => Kept;
  keyWhileComposing: (sitting: Sitting) => Kept;
  commit: (sitting: Sitting, options: { readonly isLeaving: boolean }) => CommitOutcome;
}

const UNCHANGED: CommitOutcome = { kind: "unchanged" };
const REFUSED: CommitOutcome = { kind: "refused" };

export function createEditSession(options: {
  readonly item: Item;
  readonly isNew: boolean;
  readonly start: SittingStart;
  readonly opened: Sitting;
  readonly records: Pick<EditRecords, "current" | "save" | "saveNow" | "keep" | "drop">;
}): EditSession {
  const { isNew, start, opened, records } = options;
  const { id } = options.item;
  const committedBefore = wasCommitted(options.item);
  const existing: EditPost = isNew ? {} : { existing: true };
  let held = options.item;
  let written = opened;
  let tookBack = false;

  const newest = (): Item => records.current(id) ?? held;
  const shapeFor = (sitting: Sitting, item: Item): RecordShape =>
    shapeOf(sitting, { ...start, hadRunFields: start.hadRunFields || hasRunFields(item) });
  const draftOf = (sitting: Sitting, item: Item): Item => draftEdit(item, sitting, shapeFor(sitting, item));

  const key = (sitting: Sitting): Kept => {
    const item = newest();
    const isChanged = !isSameSitting(sitting, opened);
    const takesBack = !isNew && isChanged && item.state === STATE.READY;
    const givesBack = tookBack && !isChanged && item.state === STATE.DRAFT;
    if (takesBack) tookBack = true;
    const state = takesBack ? STATE.DRAFT : givesBack ? STATE.READY : item.state;
    held = { ...draftOf(sitting, item), state };
    written = sitting;
    return records.save(held, "typed", takesBack ? { ...existing, withdrawnFromReady: true } : existing);
  };

  const backAtOpening = (sitting: Sitting, isLeaving: boolean): CommitOutcome => {
    if (isSameSitting(sitting, written) || key(sitting) === "saved" || isLeaving) return UNCHANGED;
    return REFUSED;
  };

  const backAtBefore = (sitting: Sitting): CommitOutcome => {
    const item = newest();
    if (isNew) {
      records.drop(item, "discarded");
      return UNCHANGED;
    }
    if (!committedBefore || (item.state !== STATE.READY && !(tookBack && item.state === STATE.DRAFT))) return UNCHANGED;
    held = { ...draftOf(sitting, item), state: STATE.READY };
    return records.save(held, "typed", existing) === "saved" ? UNCHANGED : REFUSED;
  };

  return {
    id,
    isNew,
    item: () => held,
    key,
    keyWhileComposing: (sitting) => {
      held = draftOf(sitting, newest());
      written = sitting;
      return records.keep(held);
    },
    commit: (sitting, { isLeaving }) => {
      if (!isNew && isSameSitting(sitting, opened)) return backAtOpening(sitting, isLeaving);
      const item = newest();
      const committed = committedEdit(item, sitting, shapeFor(sitting, item), committedBefore);
      if (!committed) return backAtBefore(sitting);
      const post: EditPost = isLeaving ? {} : { immediate: "ready" };
      const kept = isLeaving ? records.save(committed, "committed", post) : records.saveNow(committed, "committed", post);
      if (kept === "refused") {
        if (!isLeaving) key(sitting);
        return REFUSED;
      }
      held = committed;
      return { kind: "committed", item: committed };
    }
  };
}
