/*
 * read-when: An edit's record has the wrong kind, change text or fields after a commit or a crash.
 */

import { validateItem } from "../../../contract/item-check.ts";
import { KIND, STATE, hasRunFields, isRunRecord } from "../../../contract/record.ts";
import type { Item } from "../../../contract/record.ts";
import { editChangeText } from "../../../domain/change-text.ts";
import { isBlockTag, tokenizeMarkup } from "../../../domain/html-syntax.ts";
import { bumpRev, historyEntry, newItem } from "../../../domain/item-revisions.ts";
import type { ItemChanges, NewItemInput } from "../../../domain/item-revisions.ts";
import { isDraft } from "../../../domain/item-status.ts";
import { nowIso } from "../../../domain/mint.ts";
import { buildRunAfter, runChangeText } from "../../../domain/run-record.ts";
import { threadOf } from "../../../domain/thread.ts";
import { sittingIn, verdictOf } from "./run-fields.ts";
import type { BlockVersion, RecordShape, Sitting } from "./run-fields.ts";

export type EditOrigin = Pick<
  NewItemInput,
  "page_origin" | "page_path" | "page_title" | "page_seq" | "source_hint" | "region" | "context"
>;

type RunFields = Pick<Item, "new_blocks" | "anchor_after_html" | "anchor_tag_after" | "placement">;

function emptyRunFields(): RunFields {
  return { new_blocks: [], anchor_after_html: null, anchor_tag_after: null, placement: null };
}

function fieldsOf(sitting: Sitting, shape: RecordShape): Pick<Item, "after" | "after_html"> & RunFields {
  if (shape !== "run") {
    const plain = { after: sitting.anchor.text, after_html: sitting.anchor.html };
    return shape === "cleared" ? { ...plain, ...emptyRunFields() } : plain;
  }
  return {
    ...buildRunAfter(sitting.anchor.html, sitting.blocks),
    anchor_after_html: sitting.anchor.html,
    anchor_tag_after: sitting.anchorTagAfter,
    new_blocks: [...sitting.blocks],
    placement: sitting.placement
  };
}

function beforeOf(item: Item): BlockVersion {
  return { text: item.before, html: item.before_html };
}

function committed(item: Item, changes: ItemChanges, committedBefore: boolean): Item {
  const next = committedBefore ? bumpRev(item, changes) : { ...item, ...changes, updated_at: nowIso() };
  if (!committedBefore && next.after !== null) next.after_history = [...item.after_history, historyEntry(next, next.updated_at)];
  validateItem(next);
  return next;
}

export function openedEdit(before: BlockVersion, origin: EditOrigin): Item {
  return newItem({ ...origin, kind: KIND.EDIT, state: STATE.DRAFT, before: before.text, before_html: before.html });
}

export function draftEdit(item: Item, sitting: Sitting, shape: RecordShape): Item {
  return { ...item, ...fieldsOf(sitting, shape), updated_at: nowIso() };
}

function changeTextOf(item: Item, shape: RecordShape): string {
  if (shape === "run") return runChangeText(item);
  return editChangeText(item.kind, item.before, item.after, item.before_html, item.after_html);
}

export function committedEdit(item: Item, sitting: Sitting, shape: RecordShape, committedBefore: boolean): Item | null {
  const { kind } = verdictOf(sitting, beforeOf(item));
  if (kind === null) return null;
  const changes = { ...fieldsOf(sitting, shape), kind, state: STATE.READY };
  return committed(item, { ...changes, change: changeTextOf({ ...item, ...changes }, shape) }, committedBefore);
}

export function wasCommitted(item: Item): boolean {
  return !isDraft(item) || item.after_history.length > 0;
}

export function recoveredEdit(item: Item): Item | null {
  if (!isDraft(item) || (item.kind !== KIND.EDIT && item.kind !== KIND.FORMAT_ONLY) || item.after === null) return null;
  const committedBefore = wasCommitted(item);
  const { kind } = verdictOf(sittingIn(item), beforeOf(item));
  if (kind === null) return committedBefore ? committed(item, { state: STATE.READY }, true) : null;
  const changed = { ...item, kind };
  return committed(item, { kind, change: changeTextOf(changed, hasRunFields(item) ? "run" : "plain"), state: STATE.READY }, committedBefore);
}

export function deletedBlock(before: BlockVersion, origin: () => EditOrigin, existing: Item | null): Item {
  const change = editChangeText(KIND.DELETE, before.text, null);
  if (!existing) {
    const made = { ...origin(), kind: KIND.DELETE, state: STATE.READY, change, before: before.text, before_html: before.html };
    return committed(newItem(made), {}, false);
  }
  const gone = hasRunFields(existing) && !isRunRecord(existing) ? emptyRunFields() : {};
  const changes = { ...gone, kind: KIND.DELETE, change, after: null, after_html: null, state: STATE.READY };
  return committed(existing, changes, wasCommitted(existing));
}

function isPlaced(item: Item): boolean {
  if (item.handled_not_on_page) return false;
  if (item.state === STATE.HANDLED) return true;
  return isRunRecord(item) && (item.reply?.proofread === true || threadOf(item).some((round) => round.agent.proofread === true));
}

export function letsGoOfBlock(item: Item): boolean {
  return item.state === STATE.NOT_HANDLED || isPlaced(item);
}

export function isNestedShape(item: Item): boolean {
  if (hasRunFields(item)) return false;
  return tokenizeMarkup(item.after_html ?? "").some((token) => token.kind === "tag" && token.tag.kind === "start" && isBlockTag(token.tag.name));
}
