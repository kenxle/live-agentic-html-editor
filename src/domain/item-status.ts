/*
 * read-when: A count, a list or a badge disagrees with another about which items are waiting.
 */

import { CLOSED_BY_REVIEWER, STATE } from "../contract/record.ts";
import type { Item } from "../contract/record.ts";
import { toolRoundOf } from "./tool-round.ts";
import type { StoredItem } from "./values.ts";

export function isDraft(item: Pick<Item, "state">): boolean {
  return item.state === STATE.DRAFT;
}

export function isReady(item: Pick<Item, "state">): boolean {
  return item.state === STATE.READY;
}

export function isOutstanding(item: Pick<Item, "state">): boolean {
  return item.state === STATE.READY || item.state === STATE.NOT_HANDLED;
}

type Answerable = { readonly state: Item["state"]; readonly reply?: unknown; readonly handled_not_on_page?: boolean | undefined };

export function isUnansweredReady(item: Answerable | null | undefined): boolean {
  if (!item || item.state !== STATE.READY) return false;
  if (item.handled_not_on_page) return true;
  return !item.reply;
}

export function isReplayable(item: Item | null | undefined): boolean {
  if (!item || item.state !== STATE.READY) return false;
  return toolRoundOf(item) === null;
}

export function isClosedByReviewer(item: Pick<StoredItem, "state" | "closed_by"> | null | undefined): boolean {
  return !!item && item.state === STATE.HANDLED && item.closed_by === CLOSED_BY_REVIEWER;
}
