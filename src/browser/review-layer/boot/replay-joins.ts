/*
 * read-when: Changing what replay reads, asks or tells, or when a changed page gets a pass.
 */

import { EVENT } from "../../../contract/events.ts";
import type { Item } from "../../../contract/record.ts";
import { isProtected, protectedItemId } from "../protection/protect.ts";
import { sessionOf } from "../rail/rail-options.ts";
import type { ConflictToastOptions } from "../rail/conflict-toast.ts";
import { conflictIds } from "../review/conflicts.ts";
import type { ReplayContext } from "../review/replay-context.ts";
import { noteMutations } from "../review/replay.ts";
import type { Parts } from "./parts.ts";

const YOURS_IS_BACK = "Your version is back in front of the agent.";

export function clashMessage({ win, reviewId, store, rail, access }: Parts): ConflictToastOptions<Item> {
  return {
    rail,
    reviewId,
    storage: sessionOf(win),
    conflictIds,
    itemById: (id) => store.readItem(reviewId, id),
    isHidden: () => rail.isPresenting() || access.isReadOnly()
  };
}

export function replayPorts(parts: Parts): Partial<ReplayContext> {
  const { doc, reviewId, store, book, rail, loading, cardsByName, editing, done, conflictToasts, after } = parts;
  return {
    root: doc,
    document: doc,
    items: () => loading.forPass(book.all()),
    cards: { ...rail, ...cardsByName, cardBadges: (id) => rail.getCard(id)?.badges ?? [] },
    protect: { isProtected, protectedItemId },
    editing,
    reopen: (id) => done.reopen(id, { notice: YOURS_IS_BACK }),
    onPass: () => {
      conflictToasts.sync();
      parts.choices.arm();
    },
    onResolved: (id) => {
      conflictToasts.resolved(id);
    },
    isKept: ({ id, rev }) =>
      store
        .pendingEvents(reviewId)
        .some((event) => event["item"] === id && event["event"] === EVENT.ITEM_READY && event["rev"] === rev),
    hasItem: book.isInReview,
    persist: after.placed
  };
}

export function watchPage({ doc, win }: Parts): () => void {
  const observer = new win.MutationObserver((changes) => {
    noteMutations(changes);
  });
  observer.observe(doc, { childList: true, characterData: true, subtree: true });
  return () => {
    observer.disconnect();
  };
}
