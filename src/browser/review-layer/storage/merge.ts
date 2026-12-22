/*
 * read-when: Changing how browser storage and the server's store are reconciled for one item, or when a comment reverts after a reconnect.
 */

import { CLOSED_BY_REVIEWER } from "../../../contract/record.ts";
import type { Item } from "../../../contract/record.ts";
import { isClosedByReviewer } from "../../../domain/item-status.ts";

export const REASON = {
  ONLY_BROWSER: "only_browser",
  ONLY_STORE: "only_store",
  BROWSER_NEWER_REV: "browser_newer_rev",
  STORE_NEWER_REV: "store_newer_rev",
  SAME_REV_ACKED: "same_rev_acknowledged",
  SAME_REV_UNACKED: "same_rev_unacknowledged"
} as const;
export type MergeReason = (typeof REASON)[keyof typeof REASON];

export type ContentField =
  | "kind"
  | "note"
  | "change"
  | "before"
  | "after"
  | "before_html"
  | "after_html"
  | "after_history"
  | "region"
  | "context"
  | "page_origin"
  | "page_path"
  | "page_title"
  | "page_seq"
  | "source_hint"
  | "thread"
  | "updated_at"
  | "new_blocks"
  | "anchor_after_html"
  | "anchor_tag_after"
  | "placement"
  | "choice";

export const CONTENT_FIELDS: readonly ContentField[] = [
  "kind",
  "note",
  "change",
  "before",
  "after",
  "before_html",
  "after_html",
  "after_history",
  "region",
  "context",
  "page_origin",
  "page_path",
  "page_title",
  "page_seq",
  "source_hint",
  "thread",
  "updated_at",
  "new_blocks",
  "anchor_after_html",
  "anchor_tag_after",
  "placement",
  "choice"
];

export interface MergedItem {
  readonly item: Item;
  readonly reason: MergeReason;
}

export interface MergedList {
  readonly items: Item[];
  readonly reasons: Readonly<Record<string, MergeReason>>;
}

function copyField<K extends keyof Item>(onto: Pick<Item, K>, from: Readonly<Pick<Item, K>>, key: K): void {
  onto[key] = from[key];
}

export function mergeItem(browserItem: Item | null, storeItem: Item | null, acknowledged: boolean): MergedItem {
  if (!storeItem) {
    if (!browserItem) throw new TypeError("mergeItem: at least one side must be an item");
    return { item: browserItem, reason: REASON.ONLY_BROWSER };
  }
  if (!browserItem) return { item: storeItem, reason: REASON.ONLY_STORE };
  if (browserItem.id !== storeItem.id) {
    throw new Error("mergeItem: two different items (" + browserItem.id + " and " + storeItem.id + ")");
  }
  if (browserItem.rev > storeItem.rev) return { item: browserItem, reason: REASON.BROWSER_NEWER_REV };
  if (storeItem.rev > browserItem.rev) return { item: storeItem, reason: REASON.STORE_NEWER_REV };

  const merged: Item = { ...storeItem };
  if (isClosedByReviewer(browserItem) && !isClosedByReviewer(storeItem)) {
    copyField(merged, browserItem, "state");
    merged.closed_by = CLOSED_BY_REVIEWER;
    copyField(merged, browserItem, "closed_at");
    merged.handled_not_on_page = false;
  }
  if (acknowledged) return { item: merged, reason: REASON.SAME_REV_ACKED };
  for (const key of CONTENT_FIELDS) copyField(merged, browserItem, key);
  if (browserItem.new_blocks === undefined) delete merged.new_blocks;
  if (browserItem.anchor_after_html === undefined) delete merged.anchor_after_html;
  if (browserItem.anchor_tag_after === undefined) delete merged.anchor_tag_after;
  if (browserItem.placement === undefined) delete merged.placement;
  if (browserItem.choice === undefined) delete merged.choice;
  return { item: merged, reason: REASON.SAME_REV_UNACKED };
}

export function mergeLists(
  browserItems: readonly Item[],
  storeItems: readonly Item[],
  isAcknowledged: (item: Item) => boolean
): MergedList {
  const pairs = new Map<string, { browser: Item | null; store: Item | null }>();
  const order: string[] = [];
  for (const browser of browserItems) {
    pairs.set(browser.id, { browser, store: null });
    order.push(browser.id);
  }
  for (const store of storeItems) {
    const pair = pairs.get(store.id);
    if (pair) pair.store = store;
    else {
      pairs.set(store.id, { browser: null, store });
      order.push(store.id);
    }
  }
  const items: Item[] = [];
  const reasons: Record<string, MergeReason> = {};
  for (const id of order) {
    const { browser, store } = pairs.get(id) ?? { browser: null, store: null };
    const merged = mergeItem(browser, store, browser !== null && isAcknowledged(browser));
    items.push(merged.item);
    reasons[id] = merged.reason;
  }
  return { items, reasons };
}
