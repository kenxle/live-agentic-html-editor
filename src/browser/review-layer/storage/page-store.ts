/*
 * read-when: A part of Lahe sees a record of another page, or misses one of this page.
 */

import type { Item } from "../../../contract/record.ts";
import type { Store } from "./store.ts";

export type PageStore = Store & { readonly isPageStore: true };

export function createPageStore(whole: Store, isHere: (item: Item) => boolean): PageStore {
  return {
    ...whole,
    isPageStore: true,
    read: (reviewId) => whole.read(reviewId).filter(isHere),
    readItem: (reviewId, id) => {
      const item = whole.readItem(reviewId, id);
      return item && isHere(item) ? item : null;
    }
  };
}
