/*
 * read-when: A card is in the wrong tab or in the wrong order.
 */

import { STATE } from "../../../contract/record.ts";
import type { Item } from "../../../contract/record.ts";
import { displayState } from "../../../domain/tool-round.ts";
import { TAB } from "./rail-names.ts";
import type { TabName } from "./rail-names.ts";

export interface Placed {
  readonly at: number;
  readonly sequence: number;
}

export function paneForItem(item: Item): TabName {
  return displayState(item) === STATE.HANDLED ? TAB.DONE : TAB.ACTIVE;
}

export function activityAt(item: Pick<Item, "updated_at" | "created_at" | "reply">): number {
  const at = Date.parse(item.reply?.at || item.updated_at || item.created_at || "");
  return Number.isFinite(at) ? at : -Infinity;
}

export function standsBefore(first: Placed, second: Placed): boolean {
  return first.at > second.at || (first.at === second.at && first.sequence > second.sequence);
}

export function placeIn(order: readonly Placed[], card: Placed): number {
  let low = 0;
  let high = order.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    const other = order[middle];
    if (other !== undefined && standsBefore(card, other)) high = middle;
    else low = middle + 1;
  }
  return low;
}
