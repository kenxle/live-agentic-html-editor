/*
 * read-when: Comparing with a tab, a filter, a status or a card mark of the rail from another file.
 */

export const TAB: { readonly ACTIVE: "active"; readonly DONE: "done" } = { ACTIVE: "active", DONE: "done" };
export type TabName = (typeof TAB)[keyof typeof TAB];
export const TABS: readonly [typeof TAB.ACTIVE, typeof TAB.DONE] = [TAB.ACTIVE, TAB.DONE];

export function isTabName(value: unknown): value is TabName {
  return TABS.some((tab) => tab === value);
}

export const FILTER: { readonly ALL: "all"; readonly COMMENTS: "comments"; readonly EDITS: "edits" } = {
  ALL: "all",
  COMMENTS: "comments",
  EDITS: "edits"
};

export const STATUS: {
  readonly KEPT_LOCALLY: "kept_locally";
  readonly KEPT_UNCONFIRMED: "kept_unconfirmed";
  readonly STORED: "stored";
  readonly PAGE_RELOADING: "page_reloading";
} = {
  KEPT_LOCALLY: "kept_locally",
  KEPT_UNCONFIRMED: "kept_unconfirmed",
  STORED: "stored",
  PAGE_RELOADING: "page_reloading"
};
export type StorageStatus = (typeof STATUS)[keyof typeof STATUS];

export const CARD_COLLAPSED_ATTR = "data-lahe-collapsed";
export const CARD_UNSEEN_ATTR = "data-lahe-unseen";
export const CARD_UNREAD_ATTR = "data-lahe-unread";
export const CARD_ASKING_ATTR = "data-lahe-asking";
export const CARD_LATE_ATTR = "data-lahe-late";
export const HAND_EDIT_ATTR = "data-lahe-hand-edit";

export const TOAST_MAX = 3;
export const TOAST_GONE: { readonly USER: "user"; readonly TIMEOUT: "timeout"; readonly REPLACED: "replaced" } = {
  USER: "user",
  TIMEOUT: "timeout",
  REPLACED: "replaced"
};
export type ToastGoneReason = (typeof TOAST_GONE)[keyof typeof TOAST_GONE];
