/*
 * read-when: An answer or a follow-up is lost when the browser's storage is full.
 */

import { tolerateStorageQuota } from "../../../../contract/failures.ts";
import type { Failure } from "../../../../contract/failures.ts";
import type { Item } from "../../../../contract/record.ts";
import type { Store } from "../../storage/store.ts";

export interface RecordKeeper {
  items(): readonly Item[];
  item(id: string): Item | null;
  keep(item: Item): "stored" | "kept";
  retry(): readonly Item[];
}

interface Kept {
  readonly base: Item | null;
  readonly next: Item;
}

function answerOf(item: Item): string {
  return JSON.stringify([item.state, item.reply, item.handled_not_on_page, item.region]);
}

function isOver(stored: Item, { base, next }: Kept): boolean {
  if (stored.rev > (base?.rev ?? 0) && stored.rev >= next.rev) return true;
  return stored.rev === next.rev && answerOf(stored) === answerOf(next);
}

function laidOver(stored: Item | null, kept: Kept): Item | null {
  const { base, next } = kept;
  if (stored === null) return base === null ? next : null;
  if (base === null || isOver(stored, kept)) return stored;
  if (stored.rev !== base.rev || stored.state !== base.state) return stored;
  if (next.rev !== base.rev) return next;
  return {
    ...stored,
    state: next.state,
    reply: next.reply,
    handled_not_on_page: next.handled_not_on_page,
    region: next.region === base.region ? stored.region : next.region
  };
}

export function createRecordKeeper(
  store: Pick<Store, "read" | "readItem" | "write">,
  reviewId: string,
  onFailure: (failure: Failure) => void
): RecordKeeper {
  const waiting = new Map<string, Kept>();

  const write = (item: Item, report: ((failure: Failure) => void) | null): boolean =>
    tolerateStorageQuota(() => {
      store.write(reviewId, item);
    }, report) === null;

  const item = (id: string): Item | null => {
    const stored = store.readItem(reviewId, id);
    const kept = waiting.get(id);
    return kept === undefined ? stored : laidOver(stored, kept);
  };

  return {
    item,
    items: () => {
      const stored = store.read(reviewId);
      if (waiting.size === 0) return stored;
      const held = new Set(stored.map((one) => one.id));
      const unlisted = [...waiting].filter(([id, kept]) => kept.base === null && !held.has(id)).map(([, kept]) => kept.next);
      return [
        ...stored.map((one) => {
          const kept = waiting.get(one.id);
          return kept === undefined ? one : (laidOver(one, kept) ?? one);
        }),
        ...unlisted
      ];
    },
    keep: (next) => {
      const base = store.readItem(reviewId, next.id);
      if (write(next, onFailure)) {
        waiting.delete(next.id);
        return "stored";
      }
      waiting.set(next.id, { base, next });
      return "kept";
    },
    retry: () => {
      const landed: Item[] = [];
      for (const [id, kept] of [...waiting]) {
        const stored = store.readItem(reviewId, id);
        if (stored !== null && isOver(stored, kept)) {
          waiting.delete(id);
          continue;
        }
        const next = laidOver(stored, kept);
        if (next === null || next === stored) continue;
        waiting.delete(id);
        if (!write(next, null)) {
          waiting.set(id, kept);
          break;
        }
        landed.push(next);
      }
      return landed;
    }
  };
}
