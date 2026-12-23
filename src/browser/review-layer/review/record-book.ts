/*
 * read-when: Replay, a card or the load reads a list of records that is behind the store.
 */

import type { Item } from "../../../contract/record.ts";
import type { PageStore } from "../storage/page-store.ts";

export interface RecordBook {
  all: () => readonly Item[];
  took: (id: string) => Item | null;
  reread: () => readonly Item[];
  isInReview: (id: string) => boolean;
}

export function createRecordBook(options: {
  readonly store: Pick<PageStore, "read" | "readItem">;
  readonly whole: Pick<PageStore, "readItem">;
  readonly reviewId: string;
}): RecordBook {
  const { store, whole, reviewId } = options;
  let items: readonly Item[] = [];
  const known = new Set<string>();

  function reread(): readonly Item[] {
    items = store.read(reviewId);
    known.clear();
    for (const item of items) known.add(item.id);
    return items;
  }

  function took(id: string): Item | null {
    const item = store.readItem(reviewId, id);
    const at = items.findIndex((held) => held.id === id);
    if (item === null) {
      if (at !== -1) items = items.toSpliced(at, 1);
      known.delete(id);
      return null;
    }
    items = at === -1 ? [...items, item] : items.with(at, item);
    known.add(id);
    return item;
  }

  function isInReview(id: string): boolean {
    if (known.has(id)) return true;
    if (whole.readItem(reviewId, id) === null) return false;
    known.add(id);
    return true;
  }

  reread();
  return { all: () => items, took, reread, isInReview };
}
