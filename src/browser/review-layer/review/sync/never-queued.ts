/*
 * read-when: A change is in the browser and never reached Lahe, though Lahe answers.
 */

import type { Item } from "../../../../contract/record.ts";
import { isUnansweredReady } from "../../../../domain/item-status.ts";
import type { QueuedEvent } from "../../storage/outbox.ts";
import type { Store } from "../../storage/store.ts";

export interface SecondTry {
  keep: (id: string) => void;
  now: () => void;
  atStart: () => void;
}

export function neverQueued(facts: {
  readonly items: readonly Item[];
  readonly queued: readonly QueuedEvent[];
  readonly acceptedRev: (id: string) => number | null;
}): readonly Item[] {
  const waiting = new Set(facts.queued.map((event) => event["item"]));
  return facts.items.filter(
    (item) => isUnansweredReady(item) && !waiting.has(item.id) && item.rev > (facts.acceptedRev(item.id) ?? 0)
  );
}

export function createSecondTry(options: {
  readonly review: string;
  readonly store: Pick<Store, "read" | "readItem" | "pendingEvents" | "acknowledgedRev">;
  readonly isReadOnly: () => boolean;
  readonly queue: (item: Item) => boolean;
}): SecondTry {
  const { review, store, isReadOnly, queue } = options;
  let kept = new Set<string>();
  let hasStarted = false;
  let isTrying = false;

  function tryAgain(items: readonly Item[]): void {
    if (isTrying || isReadOnly()) return;
    isTrying = true;
    try {
      const queued = store.pendingEvents(review);
      const due = neverQueued({ items, queued, acceptedRev: (id) => store.acknowledgedRev(review, id) });
      kept = new Set(due.map((item) => item.id));
      for (const item of due) {
        if (!queue(item)) return;
        kept.delete(item.id);
      }
    } finally {
      isTrying = false;
    }
  }

  return {
    keep: (id) => {
      kept.add(id);
    },
    now: () => {
      if (kept.size > 0) tryAgain([...kept].flatMap((id) => store.readItem(review, id) ?? []));
    },
    atStart: () => {
      if (hasStarted) return;
      hasStarted = true;
      tryAgain(store.read(review));
    }
  };
}
