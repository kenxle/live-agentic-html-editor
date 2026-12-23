/*
 * read-when: A held comment is not shown as held, or the count is wrong.
 */

import { STATE } from "../../../contract/record.ts";
import type { Item } from "../../../contract/record.ts";

export interface HeldPort {
  isHeld(reviewId: string): boolean;
  pendingEvents(reviewId: string): readonly { readonly [field: string]: unknown }[];
  readItem(reviewId: string, id: string): Item | null;
}
export interface HeldNow {
  readonly on: boolean;
  readonly items: ReadonlySet<string>;
  readonly count: number;
}

export const NOT_HELD: HeldNow = { on: false, items: new Set(), count: 0 };
const HELD_UNREADABLE: HeldNow = { on: true, items: new Set(), count: 0 };

export function heldNow(store: HeldPort | null, reviewId: string | null): HeldNow {
  if (!store || !reviewId || !store.isHeld(reviewId)) return NOT_HELD;
  try {
    const items = new Set<string>();
    for (const { item } of store.pendingEvents(reviewId)) if (typeof item === "string" && item !== "") items.add(item);
    let count = 0;
    for (const id of items) if (store.readItem(reviewId, id)?.state === STATE.READY) count += 1;
    return { on: true, items, count };
  } catch {
    return HELD_UNREADABLE;
  }
}
