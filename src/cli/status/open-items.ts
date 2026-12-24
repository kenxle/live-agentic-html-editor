/*
 * read-when: Changing which items lahe status, lahe monitor and lahe session list count as work.
 */

import { STATES } from "../../contract/record.ts";
import { isUnansweredReady } from "../../domain/item-status.ts";
import type { ProjectedItem, ReviewJson } from "../../domain/review-shape.ts";

export type PlacedItem = ProjectedItem & {
  readonly page: {
    readonly path: string | null;
    readonly origin: string | null;
    readonly title: string | null;
    readonly linked_file?: string;
  };
};

export interface Answerable {
  readonly projection: ReviewJson;
  readonly answeredWaiting: ReadonlySet<string>;
}

export function itemsOf(projection: ReviewJson): readonly PlacedItem[] {
  return projection.pages.flatMap((page) => {
    const linked = typeof page.linked_file === "string" && page.linked_file !== "" ? { linked_file: page.linked_file } : {};
    const where = { path: page.path, origin: page.origin, title: page.title, ...linked };
    return page.items.map((item) => ({ page: where, ...item }));
  });
}

export function openItems(read: Answerable): readonly PlacedItem[] {
  return itemsOf(read.projection).filter(
    (item) => isUnansweredReady(item) && !read.answeredWaiting.has(item.id + "/" + String(item.rev))
  );
}

export function countsOf(items: readonly PlacedItem[], open: readonly PlacedItem[]): Readonly<Record<string, number>> {
  const counts: Record<string, number> = { total: items.length, unanswered_ready: open.length };
  for (const state of STATES) counts[state] = items.filter((item) => item.state === state).length;
  return counts;
}

export function lastItemAt(items: readonly PlacedItem[]): string | null {
  let newest: string | null = null;
  for (const item of items) {
    for (const at of [item.reviewer_last_changed_at, item.card_first_created_at]) {
      if (typeof at === "string" && at !== "" && (newest === null || at > newest)) newest = at;
    }
  }
  return newest;
}
