/*
 * read-when: An answer reads as new again, or is never marked read.
 */

import type { Item } from "../../../../contract/record.ts";
import { isUnreadReply, replyStamp, unseenReplyIds } from "../../../../domain/reply-unread.ts";
import type { ReadMarks } from "../../../../domain/reply-unread.ts";
import type { Store } from "../../storage/store.ts";
import { paneForItem } from "../card-place.ts";
import type { TabName } from "../rail-names.ts";

export type UnreadByTab = Readonly<Partial<Record<TabName, readonly string[]>>>;

export interface ReadMarkBook {
  marks(): ReadMarks;
  read(items: readonly Item[], covers: (item: Item) => boolean): void;
  adopt(item: Item | null, stamp: string): boolean;
  batch<T>(run: () => T): T;
}

function markOf(marks: ReadMarks, id: string): string | undefined {
  return Object.hasOwn(marks, id) ? marks[id] : undefined;
}

function saysTheSame(first: ReadMarks, second: ReadMarks): boolean {
  const ids = Object.keys(first);
  return ids.length === Object.keys(second).length && ids.every((id) => markOf(first, id) === markOf(second, id));
}

export function marksAfter(items: readonly Item[], prior: ReadMarks, read: (item: Item) => boolean): ReadMarks {
  const next: [string, string][] = [];
  for (const item of items) {
    const stamp = replyStamp(item);
    if (stamp === null) continue;
    const mark = read(item) ? stamp : markOf(prior, item.id);
    if (mark !== undefined) next.push([item.id, mark]);
  }
  return Object.fromEntries(next);
}

export function unreadByTab(items: readonly Item[], marks: ReadMarks): UnreadByTab {
  const unread = new Set(unseenReplyIds(items, marks));
  const tabs: Partial<Record<TabName, string[]>> = {};
  for (const item of items) if (unread.has(item.id)) (tabs[paneForItem(item)] ??= []).push(item.id);
  return tabs;
}

export function createReadMarks(
  store: Pick<Store, "readSeenReplies" | "writeSeenReplies">,
  reviewId: string,
  post: (item: Item) => unknown
): ReadMarkBook {
  let held: { readonly before: ReadMarks; now: ReadMarks; readonly read: Map<string, Item> } | null = null;

  function batch<T>(run: () => T): T {
    if (held !== null) return run();
    const before: ReadMarks = store.readSeenReplies(reviewId);
    const mine = { before, now: before, read: new Map<string, Item>() };
    held = mine;
    try {
      return run();
    } finally {
      held = null;
      if (!saysTheSame(before, mine.now)) store.writeSeenReplies(reviewId, Object.fromEntries(marksIn(mine.now)));
      for (const item of mine.read.values()) post(item);
    }
  }

  return {
    batch,
    marks: () => held?.now ?? store.readSeenReplies(reviewId),
    read: (items, covers) => {
      batch(() => {
        if (held === null) return;
        const before = held.now;
        held.now = marksAfter(items, before, covers);
        for (const item of items) {
          if (markOf(held.now, item.id) !== replyStamp(item)) continue;
          if (isUnreadReply(item, markOf(before, item.id))) held.read.set(item.id, item);
        }
      });
    },
    adopt: (item, stamp) =>
      batch(() => {
        if (held === null || item === null || replyStamp(item) !== stamp || markOf(held.now, item.id) === stamp) return false;
        held.now = { ...held.now, [item.id]: stamp };
        return true;
      })
  };
}

function marksIn(marks: ReadMarks): [string, string][] {
  return Object.entries(marks).flatMap(([id, mark]) => (mark === undefined ? [] : [[id, mark]]));
}
