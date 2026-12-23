/*
 * read-when: A card keeps showing an old record, or is drawn at every refresh.
 */

import type { Item } from "../../../../contract/record.ts";

export interface RecordMemory {
  isDrawn(item: Item, card: HTMLElement | null, also: string): boolean;
  drew(item: Item, card: HTMLElement | null, also: string): void;
  forget(id: string): void;
  ids(): readonly string[];
  clear(): void;
}

interface Drawn {
  readonly item: Item;
  readonly card: HTMLElement | null;
  readonly also: string;
}

export function sameRecord(first: Item, second: Item): boolean {
  const a = Object.entries(first);
  const b = new Map<string, unknown>(Object.entries(second));
  return a.length === b.size && a.every(([field, value]) => b.has(field) && Object.is(b.get(field), value));
}

export function createRecordMemory(): RecordMemory {
  const drawn = new Map<string, Drawn>();
  return {
    isDrawn: (item, card, also) => {
      const last = drawn.get(item.id);
      return last !== undefined && last.card === card && last.also === also && sameRecord(last.item, item);
    },
    drew: (item, card, also) => {
      drawn.set(item.id, { item: { ...item }, card, also });
    },
    forget: (id) => {
      drawn.delete(id);
    },
    ids: () => [...drawn.keys()],
    clear: () => {
      drawn.clear();
    }
  };
}
